// Demo day seed. 100% synthetic. Used for filming and for tests.
// It builds a believable workday of notes with the same shape the tracker writes.
// Every note has deviceId "demo" so it can be removed again.

const MAX_NOTE_MS = 180 * 1000;

// Small seeded random, so the same day comes out every time.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Windows you might see. [appName, title, url, category, weight]
const W = {
  vscode: (file) => ['Code', `${file} — monk — Visual Studio Code`, null, 'code'],
  terminal: ['Windows Terminal', 'npm run dev — monk', null, 'code'],
  gh: (path, title) => ['Chrome', `${title} · GitHub`, `https://github.com/${path}`, 'code'],
  claude: (title) => ['Claude', title, null, 'ai'],
  docs: (title, url) => ['Chrome', title, url, 'ai'],
  yt: (title) => ['Chrome', `${title} - YouTube`, 'https://www.youtube.com/watch?v=demo', 'entertainment'],
  x: ['Chrome', 'Home / X', 'https://x.com/home', 'entertainment'],
  reddit: ['Chrome', 'r/electronjs - Reddit', 'https://www.reddit.com/r/electronjs/', 'entertainment'],
  slack: (ch) => ['Slack', `${ch} - Demo Studio - Slack`, null, 'communication'],
  gmail: ['Chrome', 'Inbox (3) - Gmail', 'https://mail.google.com/mail/u/0/#inbox', 'communication'],
  zoom: ['Zoom', 'Zoom Meeting', null, 'meetings'],
  figma: (t) => ['Figma', `${t} – Figma`, null, 'design'],
  resolve: (t) => ['DaVinci Resolve', `DaVinci Resolve - ${t}`, null, 'design'],
  studio: ['Chrome', 'Channel content - YouTube Studio', 'https://studio.youtube.com/channel/demo/videos', 'design'],
  notion: (t) => ['Notion', t, null, 'admin'],
  sheets: ['Chrome', 'Invoices 2026 - Google Sheets', 'https://docs.google.com/spreadsheets/d/demo', 'admin'],
  explorer: ['File Explorer', 'Downloads', null, 'miscellaneous'],
};

// The shape of the day: [start "HH:MM", end "HH:MM", windows with weights]. null = idle.
const PLAN = [
  ['08:52', '09:18', [[W.gmail, 3], [W.slack('#clients'), 3], [W.notion('Today — plan'), 2]]],
  ['09:18', '10:41', [[W.vscode('tracker.js'), 6], [W.vscode('db.js'), 4], [W.terminal, 2], [W.gh('sindresorhus/get-windows', 'get-windows'), 2], [W.slack('#general'), 0.3]]],
  ['10:41', '11:02', [[W.claude('Electron idle detection with powerMonitor'), 4], [W.docs('powerMonitor | Electron', 'https://www.electronjs.org/docs/latest/api/power-monitor'), 2]]],
  ['11:02', '11:16', [[W.yt('I built my own time tracker in 24 hours'), 3], [W.x, 2], [W.reddit, 1]]],
  ['11:16', '11:48', [[W.zoom, 1]]],
  ['11:48', '12:41', [[W.vscode('blocks.js'), 6], [W.vscode('categorize.js'), 3], [W.claude('Merge notes into timeline blocks'), 2], [W.terminal, 1.5], [W.slack('#clients'), 0.3]]],
  ['12:41', '13:24', null],
  ['13:24', '13:51', [[W.figma('Monk — timeline'), 6], [W.figma('Monk — AI panel'), 3], [W.claude('Calm dark UI palette ideas'), 0.6]]],
  ['13:51', '13:54', [[W.yt('Why every productivity app looks the same'), 1]]], // caught by the focus guard
  ['13:54', '14:22', [[W.figma('Monk — timeline'), 6], [W.figma('Monk — AI panel'), 3]]],
  ['14:22', '14:37', [[W.yt('Top 10 Electron mistakes'), 3], [W.reddit, 2], [W.x, 1]]],
  ['14:37', '16:05', [[W.resolve('monk-ep1'), 8], [W.studio, 1.5], [W.explorer, 0.5]]],
  ['16:05', '16:38', [[W.slack('#clients'), 4], [W.gmail, 3], [W.sheets, 2]]],
  ['16:38', '17:34', [[W.vscode('Timeline.jsx'), 6], [W.vscode('InsightPanel.jsx'), 4], [W.claude('Stream a Claude answer into React'), 2], [W.terminal, 1]]],
];

function at(day, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

function pick(list, r) {
  const total = list.reduce((s, [, w]) => s + w, 0);
  let x = r() * total;
  for (const [win, w] of list) {
    x -= w;
    if (x <= 0) return win;
  }
  return list[list.length - 1][0];
}

export function makeDemoDay(day = new Date(), seed = 17) {
  const r = rng(seed);
  const events = [];
  for (const [from, to, windows] of PLAN) {
    const start = at(day, from);
    const end = at(day, to);
    if (!windows) {
      events.push({ appName: 'Idle', title: null, url: null, category: 'miscellaneous', startedAt: start, endedAt: end, idle: 1, deviceId: 'demo' });
      continue;
    }
    let t = start;
    let prev = null;
    while (t < end) {
      let win = pick(windows, r);
      // Stay on the same window most of the time, like a real person.
      if (prev && r() < 0.55) win = prev;
      const stay = (prev === win ? 60 : 25) + r() * (win[3] === 'entertainment' || win[3] === 'communication' ? 140 : 420);
      let left = Math.min(stay * 1000, end - t);
      while (left > 0) {
        const len = Math.min(left, MAX_NOTE_MS);
        events.push({
          appName: win[0], title: win[1], url: win[2], category: win[3],
          startedAt: t, endedAt: t + len, idle: 0, deviceId: 'demo',
        });
        t += len;
        left -= len;
      }
      prev = win;
    }
  }
  return events.map((e, i) => ({ id: i + 1, ...e, startedAt: Math.round(e.startedAt), endedAt: Math.round(e.endedAt) }));
}

// The sessions that go with the demo day: two focus sessions (one caught a distraction),
// lunch as a break, and a block logged by hand before the PC was on.
export function makeDemoSessions(day = new Date()) {
  return [
    { kind: 'focus', title: 'Tracker + SQLite storage layer', startedAt: at(day, '09:18'), endedAt: at(day, '10:41'), plannedEnd: at(day, '10:48') },
    { kind: 'break', title: 'Lunch', startedAt: at(day, '12:41'), endedAt: at(day, '13:24'), plannedEnd: at(day, '13:26') },
    {
      kind: 'focus', title: 'Timeline design in Figma', startedAt: at(day, '13:24'), endedAt: at(day, '14:22'), plannedEnd: at(day, '14:24'),
      distractions: [{ key: 'domain:youtube.com', appName: 'Chrome', at: at(day, '13:54') - 5e3, closed: true }],
    },
    { kind: 'manual', title: 'Sketched the episode 2 storyboard on paper', category: 'design', startedAt: at(day, '07:55'), endedAt: at(day, '08:40') },
  ].map((x, i) => ({ id: -(i + 1), allowed: [], distractions: [], deviceId: 'demo', ...x }));
}
