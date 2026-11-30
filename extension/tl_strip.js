// Run at document_start: strip Reddit's forced ?tl=... query parameter when enabled.
(() => {
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has('tl')) return;
    chrome.storage.local.get({ stripTlOn: true }, (cfg) => {
      if (!cfg.stripTlOn) return;
      const clean = new URL(location.href);
      if (!clean.searchParams.has('tl')) return;
      clean.searchParams.delete('tl');
      location.replace(clean.toString());
    });
  } catch {
    // Ignore malformed URLs or restricted frames.
  }
})();
