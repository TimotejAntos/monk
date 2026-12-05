// The page Monk shows instead of a blocked site.
const q = new URLSearchParams(location.search);
const why = q.get('why') || 'porn';
const detail = q.get('d') || '';
const $ = (id) => document.getElementById(id);

function left(ms) {
  const m = Math.max(0, Math.ceil(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min left` : `${m} min left`;
}

async function paint() {
  if (why === 'focus') {
    $('kicker').textContent = 'Monk · focus lock';
    $('head').textContent = 'Not now.';
    const res = await chrome.runtime.sendMessage({ type: 'getState' }).catch(() => null);
    const lock = res?.lock;
    $('line').textContent = lock ? `You locked ${detail || 'this'} for "${lock.title}".` : `You locked ${detail || 'this'} for your focus session.`;
    if (lock && res.now < lock.endsAt) {
      $('time').hidden = false;
      const tick = () => { $('time').textContent = left(lock.endsAt - (Date.now() + (res.now - res.localNow))); };
      tick();
      setInterval(tick, 15000);
    }
  } else {
    $('kicker').textContent = 'Monk · porn shield';
    $('head').textContent = 'Blocked. Always.';
    $('line').textContent = 'This page is behind the porn shield. Close it and do the next small thing.';
    if (detail) $('ask').hidden = false;
  }
}

$('back').addEventListener('click', async () => { const t = await chrome.tabs.getCurrent(); chrome.tabs.update(t.id, { url: 'chrome://newtab/' }); });
$('ask').addEventListener('click', async () => {
  $('ask').disabled = true;
  const res = await chrome.runtime.sendMessage({ type: 'askAllow', domain: detail }).catch(() => null);
  $('note').textContent = res?.ok ? 'Sent. Your partner gets an email and decides.' : 'Monk could not send it now. Try again later.';
});
paint();
