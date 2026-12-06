// Monk shield, YouTube helper. Runs in the page's own world (manifest "world": "MAIN"),
// because only there can it ask YouTube's player which video plays and what its category is.
// It does not send anything anywhere. It only writes a small note on <html data-monk-yt="...">,
// and content.js (the normal shield script) reads that note.
(() => {
  const currentId = () => {
    const u = new URL(location.href);
    if (u.pathname === '/watch') return u.searchParams.get('v') || '';
    const m = u.pathname.match(/^\/(shorts|live)\/([\w-]{6,})/);
    return m ? m[2] : '';
  };

  let lastNote = '';
  function read() {
    const id = currentId();
    let note = '';
    if (id) {
      for (const p of document.querySelectorAll('#movie_player, #shorts-player, .html5-video-player')) {
        let r = null;
        try { r = p.getPlayerResponse?.(); } catch { r = null; }
        const d = r?.videoDetails;
        if (!d || d.videoId !== id) continue; // the player still shows the old video
        note = JSON.stringify({
          id,
          title: String(d.title || '').slice(0, 300),
          channel: String(d.author || '').slice(0, 120),
          keywords: (d.keywords || []).slice(0, 40).map((k) => String(k).slice(0, 60)),
          category: String(r.microformat?.playerMicroformatRenderer?.category || '').slice(0, 60),
          description: String(d.shortDescription || '').slice(0, 3000),
        });
        break;
      }
    }
    if (note === lastNote) return;
    lastNote = note;
    if (note) document.documentElement.dataset.monkYt = note;
    else delete document.documentElement.dataset.monkYt;
  }

  // YouTube changes videos without a page load: check on its own navigation event and every second.
  document.addEventListener('yt-navigate-finish', () => setTimeout(read, 300));
  setInterval(read, 1000);
  read();
})();
