// Lock length: read what the person types, and show a length in words.
// Every length is kept to the second. Limits match the lock server (1 min to 12 h).

export const MIN_MINUTES = 1;
export const MAX_MINUTES = 12 * 60;

// "55" / "55,7" / "55.7"  -> minutes
// "1:30"                  -> hours:minutes
// "1h 30m", "1 h 30 min", "45m", "2h", "90s", "10m 30s" -> units
// Returns minutes (a number, to the second) or null when it is not a length or out of range.
export function parseMinutes(input) {
  const s = String(input ?? '').trim().toLowerCase().replace(/,/g, '.');
  if (!s) return null;
  let min = null;
  if (/^\d+(\.\d+)?$/.test(s)) min = Number(s);
  else if (/^\d+:\d{1,2}$/.test(s)) {
    const [h, m] = s.split(':').map(Number);
    if (m < 60) min = h * 60 + m;
  } else {
    const re = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)(?![a-z])/g;
    let rest = s, total = 0, any = false, mt;
    while ((mt = re.exec(s))) {
      const n = Number(mt[1]);
      total += mt[2].startsWith('h') ? n * 60 : mt[2].startsWith('s') ? n / 60 : n;
      any = true;
      rest = rest.replace(mt[0], '');
    }
    if (any && !rest.trim()) min = total;
  }
  if (min === null || !Number.isFinite(min)) return null;
  min = Math.round(min * 60) / 60; // to the second
  return min >= MIN_MINUTES && min <= MAX_MINUTES ? min : null;
}

// 50 -> "50 min", 90 -> "1 h 30 min", 120 -> "2 h", 55.7 -> "55 min 42 s"
export function fmtMinutes(min) {
  const t = Math.round(Number(min) * 60);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return [h && `${h} h`, m && `${m} min`, s && `${s} s`].filter(Boolean).join(' ') || '0 min';
}
