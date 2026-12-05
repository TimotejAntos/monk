// Synthetic Monk lock state for the Lock screen while the guard and the lock server are not built yet.
// Nothing here is real: no real sites visited, no real partner, no real codes.

export const WALLS = [
  { id: 'dns', name: 'DNS filter', what: 'Porn blocked for every app and browser', status: 'on' },
  { id: 'ext', name: 'Chrome extension', what: 'Blocks your sites and topics in Chrome', status: 'on' },
  { id: 'policy', name: 'Browser rules', what: 'No Incognito, no Guest, Monk can’t be removed', status: 'on' },
  { id: 'guard', name: 'Guard', what: 'Checks every wall every 5 seconds', status: 'on' },
  { id: 'server', name: 'Lock server', what: 'Keeps the time; codes go to your partner', status: 'on' },
  { id: 'account', name: 'Normal account', what: 'You are still admin on this PC', status: 'pending' },
];

export const SITE_PRESETS = ['youtube.com', 'x.com', 'reddit.com', 'instagram.com', 'twitch.tv', 'netflix.com'];

export function demoLock(now = Date.now()) {
  const min = 60e3;
  const startedAt = now - 52 * min - 48e3;
  return {
    session: {
      title: 'Edit the Monk video',
      startedAt,
      plannedMin: 90,
      addedMin: 15, // "Make it longer" was used once
      endsAt: startedAt + (90 + 15) * min,
      sites: ['youtube.com', 'x.com', 'reddit.com', 'instagram.com'],
      topics: ['football', 'crypto prices', 'iphone leaks'],
      apps: ['Steam', 'Discord'],
    },
    log: [
      { at: now - 9 * min, kind: 'grow', text: 'Made it 15 min longer' },
      { at: now - 24 * min, kind: 'tamper', text: 'Firefox opened, closed by the guard', told: true },
      { at: now - 52 * min, kind: 'start', text: 'Focus started, 90 min' },
      { at: now - 20 * 3600e3, kind: 'soft', text: 'Ended early (soft end)', told: true },
      { at: now - 21 * 3600e3, kind: 'tamper', text: 'Chrome rule changed, put back', told: true },
    ],
  };
}
