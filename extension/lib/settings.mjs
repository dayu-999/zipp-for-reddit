export const PROVIDERS = Object.freeze({
  claude: { label: 'Claude', base: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-20250514' },
  openai: { label: 'GPT', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  gemini: { label: 'Gemini', base: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash' },
  deepseek: { label: 'DeepSeek', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  custom: { label: '自定义 / Ollama', base: 'http://localhost:11434/v1', model: '' }
});

export const DEFAULTS = Object.freeze({
  enabled: true, readOn: true, replyOn: true, blockOn: true, stripTlOn: true,
  replyLang: 'follow', exemptSubs: Object.freeze([]), exemptAuthors: Object.freeze([]),
  provider: 'deepseek', claudeModel: PROVIDERS.claude.model, claudeKey: '',
  openaiModel: PROVIDERS.openai.model, openaiKey: '',
  geminiModel: PROVIDERS.gemini.model, geminiKey: '',
  deepseekModel: PROVIDERS.deepseek.model, deepseekKey: '',
  customBase: PROVIDERS.custom.base, customModel: '', customKey: ''
});

function name(value, prefix, pattern) {
  if (typeof value !== 'string') return '';
  const clean = value.trim().replace(prefix, '').toLowerCase();
  return pattern.test(clean) ? clean : '';
}
export const normalizeSubreddit = value => name(value, /^\/?r\//i, /^[a-z0-9_]{1,21}$/);
export const normalizeAuthor = value => name(value, /^\/?(?:u|user)\//i, /^[a-z0-9_-]{1,20}$/);

export function customEndpoint(input) {
  const url = new URL(input);
  const loopback = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback))) {
    throw new Error('请使用 HTTPS 地址，本机 Ollama 可使用 HTTP。');
  }
  return url;
}

export function sanitizeSettings(input = {}) {
  const result = {};
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const value = input?.[key];
    if (key === 'exemptSubs' || key === 'exemptAuthors') {
      const normalize = key === 'exemptSubs' ? normalizeSubreddit : normalizeAuthor;
      result[key] = [...new Set((Array.isArray(value) ? value : []).map(normalize).filter(Boolean))];
    } else if (key === 'provider') {
      result[key] = typeof value === 'string' && Object.hasOwn(PROVIDERS, value) ? value : fallback;
    } else if (key === 'replyLang') {
      result[key] = value === 'english' ? value : fallback;
    } else if (typeof fallback === 'boolean') {
      result[key] = typeof value === 'boolean' ? value : fallback;
    } else {
      result[key] = typeof value === 'string' ? value.trim() : fallback;
    }
  }
  return result;
}

export function isExempt(settings, subreddit, author) {
  if (subreddit && typeof subreddit === 'object') ({ subreddit, author } = subreddit);
  const s = sanitizeSettings(settings);
  return s.exemptSubs.includes(normalizeSubreddit(subreddit)) ||
    s.exemptAuthors.includes(normalizeAuthor(author));
}

export function engineConfigured(settings) {
  const s = sanitizeSettings(settings);
  if (!s[s.provider + 'Model']) return false;
  if (s.provider !== 'custom') return Boolean(s[s.provider + 'Key']);
  try { customEndpoint(s.customBase); return true; } catch { return false; }
}
