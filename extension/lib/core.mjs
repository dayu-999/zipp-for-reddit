// Zero-dependency translation core for Zipp for Reddit.
// Supports Claude, OpenAI-compatible endpoints (OpenAI / DeepSeek / Ollama / custom),
// Google Gemini, and free Google Translate fallback.

export const READ_SYSTEM = `You translate Reddit posts and comments for a Chinese reader browsing English Reddit without a language barrier.
Input contains one or more items. Each begins with a header line "@@<id> into Simplified Chinese" or "@@<id> into English", followed by the text.

Rules:
1. Sound natural and idiomatic:
   - Simplified Chinese output: natural conversational Chinese used by tech/AI/internet communities. Keep common tech terms in English when natural (API, SaaS, MRR, PMF, prompt, repo, GPU, Docker, macOS, Reddit, etc.). Translate Reddit slang/abbreviations smoothly into plain Chinese (e.g. TL;DR -> 省流/总结, IMO -> 个人觉得, YMMV -> 因人而异, NTA -> 你没错, ELI5 -> 通俗解释, OP -> 楼主). Do NOT add brackets/notes or extra commentary.
   - English output: natural conversational Reddit English, matching the author's tone.
2. Preserve all placeholder tokens like [[L0]], [[L1]] verbatim in their natural position. Never drop, translate, or alter tokens, code snippets, commands, URLs, product names, or numbers.
3. Keep paragraph breaks and lists intact.
4. Translate faithfully without softening or summarizing.
5. Abuse check: mark BLOCK ONLY when the text contains plain personal attacks, slurs, harassment, or death/violence wishes aimed at a person or group. Mark OK for strong disagreement, sarcasm, swearing for emphasis, or edgy jokes.

Output format for every item in input order:
@@<id> OK|BLOCK
<translated text>
No markdown code fences, no extra notes.`;

export const REPLY_SYSTEM = `You turn a user's Chinese Reddit draft into natural, idiomatic Reddit English (no translationese, no stiff textbook phrasing).
Context may specify the subreddit and parent post/comment so your tone fits the thread naturally.
Rules:
- Keep all URLs, @/u/ handles, r/subreddits, code blocks, markdown formatting, and numbers intact.
- Sound like a real Reddit user in that community: concise, grounded, natural.
- Output ONLY the final English text to post—no quotes, no explanations, no prefaces.`;

const HAN_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/g;
const WORD_RE = /[A-Za-z]{2,}/g;

export function countScripts(text) {
  const clean = String(text || '')
    .replace(/\[\[L\d+\]\]/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/(?:^|\s)[ru]\/[A-Za-z0-9_]+/g, ' ');
  return {
    han: (clean.match(HAN_RE) || []).length,
    words: (clean.match(WORD_RE) || []).length,
  };
}

export function wrongLang(item, translated) {
  const out = String(translated || '').trim();
  if (!out) return true;
  const c = countScripts(out);
  if (item.to === 'zh') {
    const src = countScripts(item.text);
    // Reject if source had substantial English words yet output has 0 Chinese characters.
    return src.words >= 3 && c.han === 0;
  }
  if (item.to === 'en') {
    return c.words === 0 && c.han >= 2;
  }
  return false;
}

export function formatBatchPrompt(items) {
  return items
    .map((it) => {
      const lang = it.to === 'en' ? 'English' : 'Simplified Chinese';
      return `@@${it.id} into ${lang}\n${it.text}`;
    })
    .join('\n\n');
}

export function createStreamParser(onItem, onPartial) {
  let buf = '';
  let curId = null;
  let curAbusive = false;
  let curLines = [];

  const flush = () => {
    if (curId === null) return;
    const text = curLines.join('\n').trim();
    onItem(curId, { text, abusive: curAbusive });
    curId = null;
    curAbusive = false;
    curLines = [];
  };

  const processLine = (line) => {
    const m = line.match(/^@@([^\s]+)\s+(OK|BLOCK)\s*$/i);
    if (m) {
      flush();
      curId = m[1];
      curAbusive = m[2].toUpperCase() === 'BLOCK';
      curLines = [];
      return;
    }
    if (curId !== null) {
      curLines.push(line);
      if (onPartial) {
        const partialText = curLines.join('\n').trim();
        if (partialText) onPartial(curId, { text: partialText, abusive: curAbusive });
      }
    }
  };

  return {
    push(chunk) {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).replace(/\r$/, '');
        buf = buf.slice(idx + 1);
        processLine(line);
      }
    },
    end() {
      if (buf.length > 0) {
        processLine(buf.replace(/\r$/, ''));
        buf = '';
      }
      flush();
    },
  };
}

function normalizeBase(base) {
  return String(base || '').trim().replace(/\/+$/, '');
}

async function readSSE(resp, extractDelta, onDelta) {
  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    throw new Error(`HTTP ${resp.status}: ${errBody.slice(0, 180) || resp.statusText}`);
  }
  const reader = resp.body?.getReader();
  if (!reader) throw new Error('Empty response stream');
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const json = JSON.parse(payload);
        const delta = extractDelta(json);
        if (delta) onDelta(delta);
      } catch {
        // Ignore partial keepalive events.
      }
    }
  }
}

export async function oaiStreamBatch(cfg, items, onItem, opts = {}) {
  const url = `${normalizeBase(cfg.base)}/chat/completions`;
  const parser = createStreamParser(onItem, opts.onPartial);
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      stream: true,
      temperature: 0.3,
      messages: [
        { role: 'system', content: READ_SYSTEM },
        { role: 'user', content: formatBatchPrompt(items) },
      ],
    }),
  });
  await readSSE(resp, (j) => j?.choices?.[0]?.delta?.content || '', (d) => parser.push(d));
  parser.end();
}

export async function oaiReply(cfg, text, context = {}) {
  const url = `${normalizeBase(cfg.base)}/chat/completions`;
  const ctxLines = [];
  if (context.subreddit) ctxLines.push(`Subreddit: r/${context.subreddit}`);
  if (context.postTitle) ctxLines.push(`Post title: ${context.postTitle}`);
  if (context.parentText) ctxLines.push(`Replying to: ${context.parentText}`);
  const userContent = (ctxLines.length ? `${ctxLines.join('\n')}\n\n` : '') + `Chinese draft:\n${text}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0.4,
      messages: [
        { role: 'system', content: REPLY_SYSTEM },
        { role: 'user', content: userContent },
      ],
    }),
  });
  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    throw new Error(`HTTP ${resp.status}: ${errBody.slice(0, 180) || resp.statusText}`);
  }
  const data = await resp.json();
  const out = data?.choices?.[0]?.message?.content?.trim();
  if (!out) throw new Error('模型未返回译文');
  return out;
}

export async function claudeStreamBatch(cfg, items, onItem, opts = {}) {
  const url = `${normalizeBase(cfg.base || 'https://api.anthropic.com/v1')}/messages`;
  const parser = createStreamParser(onItem, opts.onPartial);
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: 4096,
      stream: true,
      system: READ_SYSTEM,
      messages: [{ role: 'user', content: formatBatchPrompt(items) }],
    }),
  });
  await readSSE(
    resp,
    (j) => (j?.type === 'content_block_delta' ? j?.delta?.text || '' : ''),
    (d) => parser.push(d),
  );
  parser.end();
}

export async function claudeReply(cfg, text, context = {}) {
  const url = `${normalizeBase(cfg.base || 'https://api.anthropic.com/v1')}/messages`;
  const ctxLines = [];
  if (context.subreddit) ctxLines.push(`Subreddit: r/${context.subreddit}`);
  if (context.postTitle) ctxLines.push(`Post title: ${context.postTitle}`);
  if (context.parentText) ctxLines.push(`Replying to: ${context.parentText}`);
  const userContent = (ctxLines.length ? `${ctxLines.join('\n')}\n\n` : '') + `Chinese draft:\n${text}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': cfg.apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: 2048,
      system: REPLY_SYSTEM,
      messages: [{ role: 'user', content: userContent }],
    }),
  });
  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    throw new Error(`HTTP ${resp.status}: ${errBody.slice(0, 180) || resp.statusText}`);
  }
  const data = await resp.json();
  const out = data?.content?.map((b) => b?.text || '').join('').trim();
  if (!out) throw new Error('Claude 未返回译文');
  return out;
}

export async function geminiStreamBatch(cfg, items, onItem, opts = {}) {
  const base = normalizeBase(cfg.base || 'https://generativelanguage.googleapis.com/v1beta');
  const url = `${base}/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(cfg.apiKey)}`;
  const parser = createStreamParser(onItem, opts.onPartial);
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: READ_SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: formatBatchPrompt(items) }] }],
      generationConfig: { temperature: 0.3 },
    }),
  });
  await readSSE(
    resp,
    (j) => j?.candidates?.[0]?.content?.parts?.map((p) => p?.text || '').join('') || '',
    (d) => parser.push(d),
  );
  parser.end();
}

export async function geminiReply(cfg, text, context = {}) {
  const base = normalizeBase(cfg.base || 'https://generativelanguage.googleapis.com/v1beta');
  const url = `${base}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
  const ctxLines = [];
  if (context.subreddit) ctxLines.push(`Subreddit: r/${context.subreddit}`);
  if (context.postTitle) ctxLines.push(`Post title: ${context.postTitle}`);
  if (context.parentText) ctxLines.push(`Replying to: ${context.parentText}`);
  const userContent = (ctxLines.length ? `${ctxLines.join('\n')}\n\n` : '') + `Chinese draft:\n${text}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: REPLY_SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: userContent }] }],
      generationConfig: { temperature: 0.4 },
    }),
  });
  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    throw new Error(`HTTP ${resp.status}: ${errBody.slice(0, 180) || resp.statusText}`);
  }
  const data = await resp.json();
  const out = data?.candidates?.[0]?.content?.parts?.map((p) => p?.text || '').join('').trim();
  if (!out) throw new Error('Gemini 未返回译文');
  return out;
}

export async function googleTranslate(text, to = 'zh') {
  const src = String(text || '');
  if (!src.trim()) return '';
  const tl = to === 'en' ? 'en' : 'zh-CN';
  const tokens = [];
  const safe = src.replace(/\[\[L\d+\]\]/g, (tok) => {
    const idx = tokens.length;
    tokens.push(tok);
    return `__ZFRTOK${idx}__`;
  });
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&dt=t&q=${encodeURIComponent(safe)}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Google Translate HTTP ${resp.status}`);
  const data = await resp.json();
  const joined = Array.isArray(data?.[0]) ? data[0].map((seg) => seg?.[0] || '').join('') : '';
  return joined.replace(/__ZFRTOK(\d+)__/g, (_, i) => tokens[Number(i)] || '');
}
