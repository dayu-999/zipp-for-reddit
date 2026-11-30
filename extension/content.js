// Content script for Zipp for Reddit:
// - In-place translation for New Reddit (shreddit-*) & Classic Reddit (old.reddit.com)
// - Whisper ⇄ / ⇄ 译 toggle chip, abuse collapse, ?tl= scrubbing
// - Silent CN -> EN translation right before comment/post submission + "文 · 保持中文" pill

(async () => {
  if (window.__zfrLoaded) return;
  window.__zfrLoaded = true;

  const {
    DEFAULTS,
    isExempt,
    normalizeAuthor,
    normalizeSubreddit,
    sanitizeSettings,
  } = await import(chrome.runtime.getURL('lib/settings.mjs'));

  let S = sanitizeSettings();
  let port = null;
  let reqSeq = 0;
  let idSeq = 0;
  const activeJobs = new Map(); // id -> { el, links, origNodes, srcText, to, showOrig }
  const pendingEls = new Set();
  let flushTimer = null;
  let scanTimer = null;
  let toastRoot = null;

  const HAN_RE = /[\u3400-\u9FFF\uF900-\uFAFF]/g;
  const KANA_RE = /[\u3040-\u30FF]/g;
  const WORD_RE = /[A-Za-z]{2,}/g;

  function countScripts(text) {
    const t = String(text || '')
      .replace(/\[\[L\d+\]\]/g, ' ')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/(?:^|\s)[ru]\/[A-Za-z0-9_]+/g, ' ');
    return {
      h: (t.match(HAN_RE) || []).length,
      k: (t.match(KANA_RE) || []).length,
      w: (t.match(WORD_RE) || []).length,
    };
  }

  function isJapanese(c) {
    return c.k >= 2 && c.k >= c.h * 0.15;
  }

  function detectDirection(text) {
    const c = countScripts(text);
    if (isJapanese(c)) return null;
    if (c.w >= 2 && c.h < 4) return 'zh';
    if (c.h >= 2 && c.h >= c.w) return 'en';
    if (c.w >= 2) return 'zh';
    return null;
  }

  function needsReplyTranslation(text) {
    const c = countScripts(text);
    return c.h >= 1 && !isJapanese(c);
  }

  function toast(text, ms = 2400) {
    if (!toastRoot) {
      toastRoot = document.createElement('div');
      toastRoot.className = 'zfr-toasts';
      document.documentElement.appendChild(toastRoot);
    }
    const item = document.createElement('div');
    item.className = 'zfr-toast';
    item.textContent = text;
    toastRoot.appendChild(item);
    setTimeout(() => item.remove(), ms);
  }

  function currentSubredditFromPage() {
    const m = location.pathname.match(/^\/r\/([A-Za-z0-9_]{1,21})(?:\/|$)/i);
    if (m) return normalizeSubreddit(m[1]);
    const appSub = document.querySelector('shreddit-app')?.getAttribute('subreddit-name');
    if (appSub) return normalizeSubreddit(appSub);
    const postSub = document.querySelector('shreddit-post')?.getAttribute('subreddit-prefixed-name');
    if (postSub) return normalizeSubreddit(postSub);
    return '';
  }

  function postContextMeta(el) {
    const post = el.closest('shreddit-post, .thing');
    const cmt = el.closest('shreddit-comment');
    const searchCard = el.closest(
      'div[data-testid="search-post-unit"], div[data-testid="search-post-with-content-preview"], div[data-testid="search-sdui-comment-unit"], div[data-testid="search-community"], search-telemetry-tracker',
    );
    const searchSubHref = searchCard?.querySelector?.('a[href^="/r/"]')?.getAttribute('href') || '';
    const searchSubMatch = searchSubHref.match(/^\/r\/([^/]+)/i);
    const subreddit = normalizeSubreddit(
      post?.getAttribute?.('subreddit-prefixed-name') ||
        post?.dataset?.subreddit ||
        searchSubMatch?.[1] ||
        currentSubredditFromPage(),
    );
    const searchUserHref = searchCard?.querySelector?.('a[href^="/user/"], a[href^="/u/"]')?.getAttribute('href') || '';
    const searchUserMatch = searchUserHref.match(/^\/(?:user|u)\/([^/]+)/i);
    const author = normalizeAuthor(
      cmt?.getAttribute?.('author') ||
        post?.getAttribute?.('author') ||
        searchUserMatch?.[1] ||
        el.closest('.entry')?.querySelector('.author')?.textContent ||
        '',
    );
    return { subreddit, author };
  }

  function syncHtmlClasses() {
    const root = document.documentElement;
    const active = S.enabled && S.readOn;
    root.classList.toggle('zfr-off', !active);
    root.classList.toggle('zfr-noblock', !S.enabled || !S.blockOn);
  }

  function isHiddenOrOverlay(el) {
    if (!el || !el.isConnected) return true;
    if (el.closest('faceplate-screen-reader-content, [aria-hidden="true"], .sr-only')) return true;
    if (el.matches('faceplate-screen-reader-content, [slot="full-post-link"]')) return true;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return true;
    // Never replace Reddit's full-card stretched overlay links (class="absolute inset-0").
    if (cs.position === 'absolute' || cs.position === 'fixed') return true;
    if (el.classList?.contains('absolute') || el.classList?.contains('inset-0')) return true;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 2 || rect.height <= 2) return true;
    return false;
  }

  function extractContent(el) {
    const links = [];
    let s = '';
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          s += child.nodeValue;
        } else if (child.nodeType === 1) {
          if (child.dataset?.zfr) continue;
          if (
            child.tagName === 'FACEPLATE-SCREEN-READER-CONTENT' ||
            child.classList?.contains('sr-only') ||
            child.getAttribute?.('aria-hidden') === 'true'
          ) {
            continue;
          }
          if (child.tagName === 'A') {
            const aTxt = (child.textContent || '').trim();
            const href = child.getAttribute('href') || '';
            const isInlineRef =
              /^https?:\/\//i.test(aTxt) ||
              /^[ru]\/[A-Za-z0-9_-]+$/i.test(aTxt) ||
              (aTxt.length < 35 && !href.includes('/comments/'));
            if (isInlineRef) {
              s += `[[L${links.length}]]`;
              links.push(child.cloneNode(true));
            } else {
              // Post-preview wrappers use <a> around full paragraphs; walk inside instead of hiding text in [[L0]].
              if (s && !s.endsWith('\n')) s += '\n';
              walk(child);
              if (s && !s.endsWith('\n')) s += '\n';
            }
          } else if (child.tagName === 'CODE' || child.tagName === 'PRE') {
            s += `[[L${links.length}]]`;
            links.push(child.cloneNode(true));
          } else if (child.tagName === 'BR') {
            s += '\n';
          } else {
            const isBlock = /^(P|DIV|LI|BLOCKQUOTE|H[1-6])$/.test(child.tagName);
            if (isBlock && s && !s.endsWith('\n')) s += '\n';
            walk(child);
            if (isBlock && s && !s.endsWith('\n')) s += '\n';
          }
        }
      }
    };
    walk(el);
    return { text: s.replace(/\n{3,}/g, '\n\n').trim(), links };
  }

  function buildTranslatedNodes(translatedText, links) {
    const frag = document.createDocumentFragment();
    const parts = translatedText.split(/(\[\[L\d+\]\])/g);
    for (const part of parts) {
      const m = part.match(/^\[\[L(\d+)\]\]$/);
      if (m) {
        const clone = links[Number(m[1])];
        if (clone) {
          frag.appendChild(clone.cloneNode(true));
          continue;
        }
      }
      frag.appendChild(document.createTextNode(part));
    }
    return frag;
  }

  function makeToggleChip(job) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'zfr-chip';
    btn.dataset.zfr = 'chip';
    const updateLabel = () => {
      if (job.showOrig) {
        btn.dataset.orig = '1';
        btn.textContent = '⇄ 译';
        btn.title = '切回中文';
      } else {
        delete btn.dataset.orig;
        btn.textContent = '⇄';
        btn.title = '查看原文';
      }
    };
    updateLabel();
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      job.showOrig = !job.showOrig;
      if (job.showOrig) {
        restoreOriginal(job, false);
      } else {
        applyTranslation(job, job.translatedText, false);
      }
      updateLabel();
    });
    return btn;
  }

  function attachChip(job) {
    if (job.chip) {
      job.chip.remove();
      job.chip = null;
    }
    const chip = makeToggleChip(job);
    job.chip = chip;
    // Keep chip inline inside job.el so Flex/Grid parent cards never shift columns.
    job.el.appendChild(chip);
  }

  function restoreOriginal(job, removeCompletely = false) {
    const { el, origNodes } = job;
    if (job.chip) {
      job.chip.remove();
      job.chip = null;
    }
    if (!el || !el.isConnected) return;
    el.innerHTML = '';
    for (const n of origNodes) el.appendChild(n.cloneNode(true));
    if (!removeCompletely) {
      attachChip(job);
    } else {
      delete el.dataset.zfrState;
      el.classList.remove('zfr-blocked-content');
      const blk = el.parentElement?.querySelector?.('[data-zfr="blocked"]');
      if (blk) blk.remove();
    }
  }

  function applyTranslation(job, text, isPartial) {
    const { el, links } = job;
    if (!el || !el.isConnected) return;
    job.translatedText = text;
    if (!job.showOrig) {
      el.innerHTML = '';
      el.appendChild(buildTranslatedNodes(text, links));
      if (!isPartial) {
        attachChip(job);
      }
    }
  }

  function applyAbuseBlock(job) {
    const { el } = job;
    if (!el || !el.isConnected) return;
    el.classList.add('zfr-blocked-content');
    const parent = el.parentElement;
    if (!parent || parent.querySelector('[data-zfr="blocked"]')) return;
    const bar = document.createElement('button');
    bar.type = 'button';
    bar.className = 'zfr-blocked';
    bar.dataset.zfr = 'blocked';
    bar.textContent = '🛡️ 已折叠一条引战/辱骂回复 · 点此查看';
    bar.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('zfr-blocked-content');
      bar.remove();
    });
    parent.insertBefore(bar, el);
  }

  function resetAllTranslations() {
    pendingEls.clear();
    for (const job of activeJobs.values()) {
      restoreOriginal(job, true);
    }
    activeJobs.clear();
  }

  function ensurePort() {
    if (port) return port;
    port = chrome.runtime.connect({ name: 'zipp-reddit' });
    port.onDisconnect.addListener(() => {
      port = null;
    });
    port.onMessage.addListener((msg) => {
      const job = activeJobs.get(String(msg.id));
      if (!job) return;
      if (msg.type === 'partial') {
        applyTranslation(job, msg.text, true);
      } else if (msg.type === 'item') {
        job.el.dataset.zfrState = 'done';
        applyTranslation(job, msg.text, false);
        if (msg.abusive && S.blockOn) applyAbuseBlock(job);
      } else if (msg.type === 'done' && msg.error) {
        // Silent in normal cases; surface concise error toast once per issue if needed.
      }
    });
    return port;
  }

  function flushQueue() {
    flushTimer = null;
    if (!S.enabled || !S.readOn) {
      pendingEls.clear();
      return;
    }
    const items = [];
    let chars = 0;
    const batch = [];
    for (const el of pendingEls) {
      batch.push(el);
      pendingEls.delete(el);
      if (batch.length >= 8 || chars >= 3200) break;
      const txtLen = el.textContent?.length || 0;
      chars += txtLen;
    }
    if (pendingEls.size > 0) {
      flushTimer = setTimeout(flushQueue, 120);
    }
    for (const el of batch) {
      if (!el.isConnected || el.dataset.zfrState) continue;
      if (isHiddenOrOverlay(el)) continue;
      const meta = postContextMeta(el);
      if (isExempt(S, meta)) continue;
      const extracted = extractContent(el);
      if (!extracted.text) continue;
      const to = detectDirection(extracted.text);
      if (!to) continue;
      const id = String(++idSeq);
      const origNodes = [...el.childNodes].map((n) => n.cloneNode(true));
      el.dataset.zfrState = 'pending';
      el.dataset.zfrId = id;
      activeJobs.set(id, {
        id,
        el,
        links: extracted.links,
        origNodes,
        srcText: extracted.text,
        to,
        showOrig: false,
        translatedText: '',
      });
      items.push({ id, to, text: extracted.text });
    }
    if (!items.length) return;
    try {
      ensurePort().postMessage({ type: 'batch', req: ++reqSeq, subreddit: currentSubredditFromPage(), items });
    } catch {
      for (const it of items) {
        const job = activeJobs.get(it.id);
        if (job) {
          delete job.el.dataset.zfrState;
          activeJobs.delete(it.id);
        }
      }
    }
  }

  const intersectionObserver = new IntersectionObserver(
    (entries) => {
      if (!S.enabled || !S.readOn) return;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        intersectionObserver.unobserve(entry.target);
        if (!entry.target.dataset.zfrState) {
          pendingEls.add(entry.target);
        }
      }
      if (pendingEls.size && !flushTimer) {
        flushTimer = setTimeout(flushQueue, 80);
      }
    },
    { rootMargin: '280px 0px' },
  );

  const META_ONLY_RE = /^\s*(?:[ru]\/[A-Za-z0-9_-]+|[\d.,]+[KMkmb]?\s*(?:votes?|upvotes?|comments?|members?)\b|\d+\s*(?:sec|min|hr|h|d|w|mo|y)s?\s*ago\b)/i;

  function collectTargets(root = document) {
    if (!S.enabled || !S.readOn) return [];
    const targets = [];
    // New Reddit (shreddit-post, shreddit-comment, and feed/search post & comment units)
    const newSel = [
      'shreddit-post [slot="title"]',
      'shreddit-post [slot="text-body"] a[href*="/comments/"]',
      'shreddit-post shreddit-post-text-body a[href*="/comments/"]',
      'shreddit-post [data-post-click-location="text-body"] a[href*="/comments/"]',
      'shreddit-post [slot="text-body"]:not(:has(a[href*="/comments/"]))',
      'shreddit-post [data-post-click-location="text-body"]:not(:has(a[href*="/comments/"]))',
      'shreddit-post [id$="-post-rtjson-content"]:not(:has(a[href*="/comments/"]))',
      'shreddit-post .feed-card-text-preview:not(:has(a[href*="/comments/"]))',
      'shreddit-comment [slot="comment"]',
      '[data-testid="post-title-text"]',
      '[data-testid="post-title"]:not([slot="full-post-link"])',
      'a[id^="post-title-"]:not([slot="full-post-link"])',
      'div[data-testid="search-post-unit"] .feed-card-text-preview',
      'div[data-testid="search-post-with-content-preview"] .feed-card-text-preview',
      'div[data-testid="search-post-unit"] [slot="text-body"]',
      'div[data-testid="search-post-with-content-preview"] [slot="text-body"]',
      '[data-testid="search-post-snippet"]',
      'div[data-testid="search-post-unit"] h2:not(:has(a)):not(:has([data-testid="post-title-text"]))',
      'div[data-testid="search-post-with-content-preview"] h2:not(:has(a)):not(:has([data-testid="post-title-text"]))',
      'div[data-testid="search-post-unit"] p:not(:has(a))',
      'div[data-testid="search-post-with-content-preview"] p:not(:has(a))',
      '[data-testid="search-comment-content"] shreddit-stop-propagation',
      '.i18n-search-comment-content',
      '[data-testid="search-comment-content"]:not(:has(shreddit-stop-propagation))',
      '[data-testid="search-comment-snippet"]',
      'div[data-testid="search-community"] [data-testid="search-community-description"]',
      'search-telemetry-tracker h2 a[href*="/comments/"]',
      'search-telemetry-tracker h3 a[href*="/comments/"]',
    ].join(',');
    // Classic Reddit (old.reddit.com posts, comments & search)
    const oldSel = [
      '.thing a.title',
      '.expando .usertext-body .md',
      '.comment .entry .usertext-body .md',
      '.search-result-header a.search-title',
      '.search-result-body .md',
    ].join(',');

    for (const el of root.querySelectorAll(`${newSel},${oldSel}`)) {
      if (el.dataset.zfrState || el.dataset.zfrObserved) continue;
      if (el.closest('[data-zfr-state], [data-zfr-observed], shreddit-composer, .usertext-edit, [contenteditable="true"]')) continue;
      if (el.querySelector('[data-zfr-state], [data-zfr-observed]')) continue;
      if (isHiddenOrOverlay(el)) continue;
      const previewTxt = (el.textContent || '').trim();
      if (!previewTxt || META_ONLY_RE.test(previewTxt)) continue;
      el.dataset.zfrObserved = '1';
      targets.push(el);
    }
    return targets;
  }

  // ---------------- Reply / Post Composer Interception ----------------

  const composerKeepOrig = new WeakMap(); // composerHostOrEl -> boolean
  const attachedComposers = new WeakSet();

  function getComposerRoot(target) {
    if (!target) return null;
    if (target.closest) {
      const host = target.closest('shreddit-composer, faceplate-textarea-input, .usertext-edit, form');
      if (host) return host;
    }
    return target;
  }

  function findEditorInComposer(root) {
    if (!root) return null;
    const direct = root.querySelector?.('[contenteditable="true"][role="textbox"], [contenteditable="true"], textarea');
    if (direct) return direct;
    if (root.shadowRoot) {
      const shadowEd = root.shadowRoot.querySelector('[contenteditable="true"][role="textbox"], [contenteditable="true"], textarea');
      if (shadowEd) return shadowEd;
    }
    return null;
  }

  function readEditorText(ed) {
    if (!ed) return '';
    return ed.tagName === 'TEXTAREA' || ed.tagName === 'INPUT' ? ed.value : ed.innerText;
  }

  function writeEditorText(ed, text) {
    if (!ed) return false;
    ed.focus();
    if (ed.tagName === 'TEXTAREA' || ed.tagName === 'INPUT') {
      const proto = ed.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(ed, text);
      else ed.value = text;
      ed.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      ed.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      return true;
    }
    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(ed);
      sel.removeAllRanges();
      sel.addRange(range);
      const ok = document.execCommand('insertText', false, text);
      if (!ok) ed.textContent = text;
    } catch {
      ed.textContent = text;
    }
    ed.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }));
    return true;
  }

  function originalTextOf(el) {
    if (!el) return '';
    const job = el.dataset?.zfrId ? activeJobs.get(el.dataset.zfrId) : null;
    return (job ? job.srcText : el.textContent || '').trim();
  }

  function findReplyContext(root) {
    const subreddit = currentSubredditFromPage();
    const titleEl = document.querySelector('shreddit-post [slot="title"], h1, .thing a.title');
    const postTitle = originalTextOf(titleEl).slice(0, 200);
    const parentCmt = root?.closest?.('shreddit-comment, .comment')?.parentElement?.closest?.('shreddit-comment, .comment');
    const parentEl = parentCmt?.querySelector?.('[slot="comment"], .usertext-body .md');
    const parentText = originalTextOf(parentEl).slice(0, 300);
    return { subreddit, postTitle, parentText };
  }

  function attachComposerPill(root) {
    if (!root || attachedComposers.has(root)) return;
    attachedComposers.add(root);
    const toolbar =
      root.querySelector?.('[slot="action-bar"], .usertext-buttons, footer') ||
      root.shadowRoot?.querySelector?.('[slot="action-bar"], footer');
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'zfr-wen';
    pill.dataset.zfr = 'wen';
    pill.setAttribute('aria-pressed', 'false');
    pill.textContent = '文 · 保持中文';
    pill.title = '点亮后直接发送中文，不自动翻成英文';
    pill.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = !composerKeepOrig.get(root);
      composerKeepOrig.set(root, next);
      pill.setAttribute('aria-pressed', String(next));
      pill.textContent = next ? '文 · 已保持中文' : '文 · 保持中文';
    });
    if (toolbar) {
      toolbar.prepend(pill);
    } else if (root.parentElement) {
      root.parentElement.insertBefore(pill, root.nextSibling);
    }
  }

  function scanPage() {
    scanTimer = null;
    const targets = collectTargets(document);
    for (const el of targets) intersectionObserver.observe(el);
    for (const comp of document.querySelectorAll('shreddit-composer, .usertext-edit')) {
      attachComposerPill(comp);
    }
  }

  function scheduleScan(delay = 250) {
    if (scanTimer) return;
    scanTimer = setTimeout(scanPage, delay);
  }

  let translatingSubmit = false;
  let bypassNextSubmit = false;

  async function maybeInterceptSubmit(event, submitBtn, explicitComposer) {
    if (bypassNextSubmit) {
      bypassNextSubmit = false;
      return;
    }
    if (!S.enabled || !S.replyOn || translatingSubmit) return;
    const root = explicitComposer || getComposerRoot(submitBtn || event.target);
    const editor = findEditorInComposer(root);
    if (!editor) return;
    if (composerKeepOrig.get(root)) return;

    const draft = readEditorText(editor).trim();
    if (!needsReplyTranslation(draft)) return;

    const context = findReplyContext(root);
    if (S.replyLang === 'follow') {
      const origParent = context.parentText || context.postTitle;
      if (origParent && detectDirection(origParent) === 'en') {
        return; // Parent is Chinese -> follow them and post Chinese directly.
      }
    }

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation?.();

    translatingSubmit = true;
    toast('✨ 正在翻成地道英文并发送…', 3500);
    try {
      const res = await chrome.runtime.sendMessage({ type: 'reply', text: draft, context });
      if (!res?.text) throw new Error(res?.error || '未返回英文译文');
      writeEditorText(editor, res.text);
      toast(`✓ 已用 ${res.engine || 'Zipp'} 翻成英文发出`, 2200);
      bypassNextSubmit = true;
      setTimeout(() => {
        if (submitBtn && submitBtn.isConnected) {
          submitBtn.click();
        } else {
          const fallbackBtn = root?.querySelector?.('button[type="submit"], button.save') ||
            root?.shadowRoot?.querySelector?.('button[type="submit"]');
          if (fallbackBtn) fallbackBtn.click();
        }
        setTimeout(() => {
          bypassNextSubmit = false;
        }, 300);
      }, 40);
    } catch (err) {
      toast(`⚠️ 翻译发送失败，已保留原中文：${String(err?.message || err).slice(0, 80)}`, 4000);
    } finally {
      translatingSubmit = false;
    }
  }

  document.addEventListener(
    'click',
    (e) => {
      const path = e.composedPath ? e.composedPath() : [e.target];
      const submitBtn = path.find(
        (n) =>
          n?.tagName === 'BUTTON' &&
          (n.type === 'submit' ||
            n.getAttribute?.('slot') === 'submit-button' ||
            n.classList?.contains('save') ||
            /^(Comment|Reply|Post|Save)$/i.test(n.textContent?.trim() || '')),
      );
      if (!submitBtn) return;
      const composer = path.find((n) => n?.matches?.('shreddit-composer, .usertext-edit, form'));
      if (!composer) return;
      void maybeInterceptSubmit(e, submitBtn, composer);
    },
    true,
  );

  document.addEventListener(
    'keydown',
    (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyR') {
        e.preventDefault();
        const next = !S.enabled;
        chrome.storage.local.set({ enabled: next });
        toast(next ? '● Zipp Reddit 翻译已开启' : '○ Zipp Reddit 翻译已暂停', 1800);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        const path = e.composedPath ? e.composedPath() : [e.target];
        const composer = path.find((n) => n?.matches?.('shreddit-composer, .usertext-edit, form'));
        if (!composer) return;
        const submitBtn =
          composer.querySelector?.('button[type="submit"], button.save') ||
          composer.shadowRoot?.querySelector?.('button[type="submit"]');
        void maybeInterceptSubmit(e, submitBtn, composer);
      }
    },
    true,
  );

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'getPageContext') {
      sendResponse({ isReddit: true, subreddit: currentSubredditFromPage() });
      return false;
    }
    return false;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const prevRead = S.enabled && S.readOn;
    const prevSubs = JSON.stringify(S.exemptSubs);
    const prevAuthors = JSON.stringify(S.exemptAuthors);
    const patch = { ...S };
    for (const [k, c] of Object.entries(changes)) {
      if (Object.hasOwn(DEFAULTS, k)) patch[k] = c.newValue;
    }
    S = sanitizeSettings(patch);
    syncHtmlClasses();
    const nowRead = S.enabled && S.readOn;
    if (prevRead !== nowRead || prevSubs !== JSON.stringify(S.exemptSubs) || prevAuthors !== JSON.stringify(S.exemptAuthors)) {
      resetAllTranslations();
      document.querySelectorAll('[data-zfr-observed]').forEach((el) => delete el.dataset.zfrObserved);
      if (nowRead) scheduleScan(50);
    }
  });

  S = sanitizeSettings(await chrome.storage.local.get(Object.keys(DEFAULTS)));
  syncHtmlClasses();

  const domObserver = new MutationObserver(() => {
    if (S.enabled && S.readOn) scheduleScan(200);
  });
  domObserver.observe(document.body || document.documentElement, { childList: true, subtree: true });

  // Handle Reddit SPA navigation cleanly.
  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      resetAllTranslations();
      document.querySelectorAll('[data-zfr-observed]').forEach((el) => delete el.dataset.zfrObserved);
      scheduleScan(300);
    }
  }, 500);

  if (S.enabled && S.readOn) scanPage();
})();
