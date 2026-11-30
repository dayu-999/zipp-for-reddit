import { DEFAULTS, PROVIDERS, customEndpoint, engineConfigured, normalizeAuthor,
  normalizeSubreddit, sanitizeSettings } from './lib/settings.mjs';

const $ = id => document.getElementById(id);
let settings = sanitizeSettings(), subreddit = '', testing = false;
const local = chrome.storage.local;

function notice(message = '') {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}
function pressed(id, value) { $(id).setAttribute('aria-pressed', String(value)); }

function show() {
  pressed('enabled', settings.enabled);
  $('enabled').textContent = settings.enabled ? '● 全站翻中文 ON' : '○ 全站翻中文 OFF';
  for (const [id, onLabel] of [['readOn', '就地替换'], ['replyOn', '已开启'], ['blockOn', '已屏蔽']]) {
    pressed(id, settings[id]);
    const label = id === 'blockOn' && settings.stripTlOn ? '去?tl=' : onLabel;
    $(id).querySelector('small').textContent = settings[id] ? label + ' ✓' : '已关闭';
    $(id).disabled = !settings.enabled;
  }
  for (const mode of ['english', 'follow']) pressed(mode, mode === settings.replyLang);
  $('strategyHint').textContent = settings.replyLang === 'follow' ? '对方写中文时原样发中文' : '中文草稿一律翻成英文';
  pressed('stripTlOn', settings.stripTlOn);
  $('stripTlOn').textContent = '仅屏蔽 ?tl= 机翻' + (settings.stripTlOn ? ' ✓' : '');
  const exempt = settings.exemptSubs.includes(normalizeSubreddit(subreddit));
  pressed('currentSub', exempt);
  $('currentSub').disabled = !subreddit;
  $('currentSub').textContent = exempt ? '此板块看原文 ✓' : '此板块看原文';
  $('subTag').textContent = subreddit ? '当前 r/' + subreddit : '无当前板块';
  const chips = [];
  for (const [key, prefix] of [['exemptSubs', 'r/'], ['exemptAuthors', 'u/']]) {
    for (const item of settings[key]) {
      const button = document.createElement('button');
      button.textContent = prefix + item + ' ×';
      button.setAttribute('aria-label', '移除 ' + prefix + item);
      button.onclick = () => savePatch({ [key]: settings[key].filter(x => x !== item) });
      chips.push(button);
    }
  }
  $('entries').replaceChildren(...chips);
  $('engine').textContent = $('engineForm').hidden
    ? '引擎：' + (engineConfigured(settings) ? PROVIDERS[settings.provider].label : 'Google 免费翻译')
    : '翻译引擎与 API Key';
}

async function savePatch(patch) {
  try {
    await local.set(patch);
    Object.assign(settings, patch);
    show();
    return true;
  } catch {
    notice('设置保存失败，请重试。');
    return false;
  }
}

function editEngine(provider) {
  $('provider').value = provider;
  $('model').value = settings[provider + 'Model'];
  $('base').readOnly = provider !== 'custom';
  $('base').value = provider === 'custom' ? settings.customBase : PROVIDERS[provider].base;
  $('key').value = settings[provider + 'Key'];
  $('pingStatus').textContent = '';
}

async function testEngine(event) {
  event.preventDefault();
  if (testing) return;
  const provider = $('provider').value;
  const patch = { provider, [provider + 'Model']: $('model').value.trim(), [provider + 'Key']: $('key').value.trim() };
  if (!patch[provider + 'Model']) {
    $('pingStatus').textContent = '请填写模型名。';
    return;
  }
  const noEngine = !engineConfigured({ ...settings, ...patch, customBase: $('base').value });
  testing = true;
  $('save').disabled = true;
  try {
    if (provider === 'custom') {
      const url = customEndpoint($('base').value.trim());
      // Request during the submit gesture, before storage or network awaits.
      if (!await chrome.permissions.request({ origins: [url.origin + '/*'] })) {
        $('pingStatus').textContent = '未获接口地址权限，配置未保存。';
        return;
      }
      patch.customBase = url.href.replace(/\/$/, '');
    }
    if (!await savePatch(patch)) return;
    $('pingStatus').textContent = '测试连接中…';
    const start = performance.now();
    const result = await chrome.runtime.sendMessage({ type: 'ping' });
    if (!result?.ok || result.error) throw new Error(result?.error || '引擎未返回成功回执');
    const engine = result.engine || result.provider || (noEngine ? 'Google' : '未报告引擎');
    const millis = Math.round(performance.now() - start);
    $('pingStatus').textContent = (noEngine ? '无 Key，使用 Google 免费兜底' : '连接成功') + ' · ' + engine + ' · ' + millis + ' ms';
  } catch (err) {
    // Provider error payloads can echo credentials. Never render a saved key.
    let detail = String(err?.message || err);
    for (const key of Object.keys(PROVIDERS).map(p => settings[p + 'Key']).concat(patch[provider + 'Key'])) {
      if (key) detail = detail.replaceAll(key, '•••');
    }
    $('pingStatus').textContent = (noEngine ? 'Google 免费兜底 · ' : '') + '测试失败：' + detail.slice(0, 180);
  } finally {
    testing = false;
    $('save').disabled = false;
  }
}

async function init() {
  settings = sanitizeSettings(await local.get(Object.keys(DEFAULTS)));
  for (const [value, provider] of Object.entries(PROVIDERS)) {
    $('provider').add(new Option(provider.label, value));
  }
  for (const id of ['enabled', 'readOn', 'replyOn', 'blockOn', 'stripTlOn']) {
    $(id).onclick = () => savePatch({ [id]: !settings[id] });
  }
  for (const mode of ['follow', 'english']) $(mode).onclick = () => savePatch({ replyLang: mode });
  $('currentSub').onclick = () => {
    const sub = normalizeSubreddit(subreddit);
    if (!sub) return;
    const list = settings.exemptSubs;
    savePatch({ exemptSubs: list.includes(sub) ? list.filter(x => x !== sub) : [...list, sub] });
  };
  $('add').onclick = () => {
    $('addForm').hidden = !$('addForm').hidden;
    $('add').setAttribute('aria-expanded', String(!$('addForm').hidden));
    if (!$('addForm').hidden) $('entry').focus();
  };
  $('addForm').onsubmit = async event => {
    event.preventDefault();
    const raw = $('entry').value.trim();
    const author = /^\/?(?:u|user)\//i.test(raw);
    const item = author ? normalizeAuthor(raw) : normalizeSubreddit(raw);
    if (!item) return notice('请输入有效的 r/板块 或 u/账号。');
    const key = author ? 'exemptAuthors' : 'exemptSubs';
    if (!await savePatch({ [key]: [...new Set([...settings[key], item])] })) return;
    notice();
    $('entry').value = '';
    $('addForm').hidden = true;
    $('add').setAttribute('aria-expanded', 'false');
    $('add').focus();
  };
  $('drawer').onclick = () => {
    const open = $('engineForm').hidden;
    $('engineForm').hidden = !open;
    $('workspace').hidden = open;
    $('drawer').setAttribute('aria-expanded', String(open));
    $('direction').textContent = open ? '收起 ▴' : '展开设置 ▾';
    if (open) editEngine(settings.provider);
    show();
  };
  $('provider').onchange = () => editEngine($('provider').value);
  $('engineForm').onsubmit = testEngine;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, change] of Object.entries(changes)) {
      if (Object.hasOwn(DEFAULTS, key)) settings[key] = change.newValue;
    }
    settings = sanitizeSettings(settings);
    show();
  });
  show();
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const page = await chrome.tabs.sendMessage(tab.id, { type: 'getPageContext' });
    subreddit = page?.isReddit && normalizeSubreddit(page.subreddit) ? page.subreddit.replace(/^\/?r\//i, '') : '';
    $('context').textContent = subreddit ? '当前 r/' + subreddit : page?.isReddit ? 'Reddit 首页' : '非 Reddit 页面';
  } catch {
    $('context').textContent = '当前页面未连接';
  }
  show();
}

init().catch(() => notice('设置读取失败，请重新打开弹窗。'));
