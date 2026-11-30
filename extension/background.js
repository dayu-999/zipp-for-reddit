import {
  DEFAULTS,
  PROVIDERS,
  engineConfigured,
  sanitizeSettings,
} from './lib/settings.mjs';
import {
  claudeReply,
  claudeStreamBatch,
  geminiReply,
  geminiStreamBatch,
  googleTranslate,
  oaiReply,
  oaiStreamBatch,
  wrongLang,
} from './lib/core.mjs';

async function getSettings() {
  const raw = await chrome.storage.local.get(Object.keys(DEFAULTS));
  return sanitizeSettings(raw);
}

function getEngine(s) {
  if (!engineConfigured(s)) return null;
  const p = s.provider;
  const def = PROVIDERS[p];
  return {
    p,
    name: def.label,
    cfg: {
      provider: p,
      model: s[p + 'Model'],
      apiKey: s[p + 'Key'],
      base: p === 'custom' ? s.customBase : def.base,
    },
  };
}

function redactSecrets(err, s) {
  let msg = String(err?.message || err || '未知错误');
  for (const p of Object.keys(PROVIDERS)) {
    const key = s?.[p + 'Key'];
    if (key) msg = msg.replaceAll(key, '•••');
  }
  return msg.slice(0, 220);
}

async function runReadBatch(e, items, onItem, opts) {
  if (e.p === 'claude') return claudeStreamBatch(e.cfg, items, onItem, opts);
  if (e.p === 'gemini') return geminiStreamBatch(e.cfg, items, onItem, opts);
  return oaiStreamBatch(e.cfg, items, onItem, opts);
}

async function runReply(e, text, context) {
  if (e.p === 'claude') return claudeReply(e.cfg, text, context);
  if (e.p === 'gemini') return geminiReply(e.cfg, text, context);
  return oaiReply(e.cfg, text, context);
}

async function handleMessage(msg) {
  const s = await getSettings();
  const e = getEngine(s);

  if (msg?.type === 'ping') {
    if (!e) {
      try {
        const sample = await googleTranslate("we're so back", 'zh');
        return { ok: Boolean(sample), engine: 'Google', sample };
      } catch (err) {
        return { ok: false, engine: 'Google', error: redactSecrets(err, s) };
      }
    }
    try {
      let sample = '';
      await runReadBatch(e, [{ id: '0', to: 'zh', text: "we're so back" }], (_id, res) => {
        if (res?.text) sample = res.text;
      });
      return { ok: Boolean(sample), engine: e.name, sample, error: sample ? undefined : '模型未返回译文' };
    } catch (err) {
      return { ok: false, engine: e.name, error: redactSecrets(err, s) };
    }
  }

  if (msg?.type === 'reply') {
    if (e) {
      try {
        const text = await runReply(e, msg.text, msg.context || {});
        return { text, engine: e.name };
      } catch (err) {
        try {
          const text = await googleTranslate(msg.text, 'en');
          return { text, engine: 'Google', fallbackFrom: e.name, error: redactSecrets(err, s) };
        } catch (gErr) {
          throw new Error(`${e.name} 失败(${redactSecrets(err, s)})；Google 兜底失败(${redactSecrets(gErr, s)})`);
        }
      }
    }
    const text = await googleTranslate(msg.text, 'en');
    return { text, engine: 'Google' };
  }

  return null;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handleMessage(msg)
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true;
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'zipp-reddit') return;

  port.onMessage.addListener(async (msg) => {
    if (msg?.type !== 'batch' || !Array.isArray(msg.items) || !msg.items.length) return;
    const s = await getSettings();
    const e = getEngine(s);
    const byId = new Map(msg.items.map((it) => [String(it.id), it]));
    const sent = new Set();
    const retryIds = new Set();
    const flagged = new Set();

    const safePost = (payload) => {
      try {
        port.postMessage(payload);
      } catch {
        // Port closed during navigation.
      }
    };

    const emitItem = (rawId, res) => {
      const id = String(rawId);
      if (sent.has(id)) return;
      const item = byId.get(id);
      if (!item) return;
      const abusive = Boolean(res?.abusive || flagged.has(id));
      if (res?.abusive) flagged.add(id);
      const text = String(res?.text || '').trim();
      if (!text || wrongLang(item, text)) {
        retryIds.add(id);
        return;
      }
      sent.add(id);
      safePost({ type: 'item', req: msg.req, id, text, abusive });
    };

    const emitPartial = (rawId, res) => {
      const id = String(rawId);
      if (sent.has(id)) return;
      const item = byId.get(id);
      const text = String(res?.text || '').trim();
      if (!item || !text || wrongLang(item, text)) return;
      safePost({ type: 'partial', req: msg.req, id, text });
    };

    let error;
    if (e) {
      try {
        await runReadBatch(e, msg.items, emitItem, { onPartial: emitPartial });
      } catch (err) {
        error = `${e.name}：${redactSecrets(err, s)}`;
      }
      const retryItems = msg.items.filter((it) => retryIds.has(String(it.id)) && !sent.has(String(it.id)));
      if (retryItems.length) {
        try {
          await runReadBatch(e, retryItems, emitItem, { onPartial: emitPartial });
        } catch {
          // Fall through to Google fallback for remaining items.
        }
      }
    }

    const missing = msg.items.filter((it) => !sent.has(String(it.id)));
    if (missing.length) {
      await Promise.all(
        missing.map(async (it) => {
          try {
            const text = await googleTranslate(it.text, it.to);
            emitItem(it.id, { text, abusive: flagged.has(String(it.id)) });
          } catch (gErr) {
            if (!error) error = redactSecrets(gErr, s);
          }
        }),
      );
    }

    // If an item was marked abusive by the model but fallback failed, still hide it cleanly.
    for (const id of flagged) {
      if (!sent.has(id)) {
        const it = byId.get(id);
        sent.add(id);
        safePost({ type: 'item', req: msg.req, id, text: it.text, abusive: true });
      }
    }

    safePost({ type: 'done', req: msg.req, error });
  });
});
