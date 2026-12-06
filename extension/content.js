// Monk shield page check. Sends the page words to the background worker, which decides.
// It never sends anything off the PC.
(() => {
  let last = '';
  const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.content || '';
  // On YouTube, youtube-main.js leaves a note with the playing video's title, category, tags and description.
  const youtube = () => {
    try { return JSON.parse(document.documentElement.dataset.monkYt || 'null'); } catch { return null; }
  };
  function collect() {
    return {
      url: location.href,
      title: document.title || '',
      description: [meta('description'), meta('keywords'), meta('rating'), meta('RATING')].join(' '),
      text: (document.body?.innerText || '').slice(0, 6000),
      youtube: youtube(),
    };
  }
  function check(force) {
    const key = location.href + '|' + document.title + '|' + (document.documentElement.dataset.monkYt || '').length;
    if (!force && key === last) return;
    last = key;
    chrome.runtime.sendMessage({ type: 'page', page: collect() }).catch(() => {});
  }
  check(true);
  // Single-page sites (YouTube and others) change the page without a reload.
  let timer;
  const soon = () => { clearTimeout(timer); timer = setTimeout(() => check(false), 600); };
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true });
  new MutationObserver(soon).observe(document.documentElement, { attributes: true, attributeFilter: ['data-monk-yt'] });
  setTimeout(() => check(true), 2500); // late text
  chrome.runtime.onMessage.addListener((m) => { if (m?.type === 'recheck') check(true); });
})();
