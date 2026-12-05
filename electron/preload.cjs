// The only bridge between the page and the app. The page gets these functions, nothing else.
const { contextBridge, ipcRenderer } = require('electron');

let nextId = 1;

contextBridge.exposeInMainWorld('monk', {
  getDay: (dayStart, demo) => ipcRenderer.invoke('day:get', dayStart, Boolean(demo)),
  seedDemoDay: (dayStart) => ipcRenderer.invoke('day:seedDemo', dayStart),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSetting: (key, value) => ipcRenderer.invoke('settings:set', key, value),
  pauseTracking: (paused) => ipcRenderer.invoke('tracking:pause', paused),
  getStatus: () => ipcRenderer.invoke('status:get'),

  // Lock screen: requests go to the Monk guard, which checks them with the lock server.
  lock: (op, args) => ipcRenderer.invoke('lock:request', op, args),

  getSessions: (dayStart, demo) => ipcRenderer.invoke('sessions:get', dayStart, Boolean(demo)),
  startSession: (args) => ipcRenderer.invoke('session:start', args),
  endSession: (id) => ipcRenderer.invoke('session:end', id),
  extendSession: (id, minutes) => ipcRenderer.invoke('session:extend', id, minutes),
  logSession: (args) => ipcRenderer.invoke('session:log', args),
  updateSession: (id, patch) => ipcRenderer.invoke('session:update', id, patch),
  deleteSession: (id) => ipcRenderer.invoke('session:delete', id),
  onSessions(cb) {
    const h = () => cb();
    ipcRenderer.on('sessions:changed', h);
    return () => ipcRenderer.removeListener('sessions:changed', h);
  },

  // The "is this a distraction?" pop-up.
  onNudge(cb) {
    const h = (_e, info) => cb(info);
    ipcRenderer.on('nudge:show', h);
    return () => ipcRenderer.removeListener('nudge:show', h);
  },
  answerNudge: (answer) => ipcRenderer.invoke('nudge:answer', answer),
  previewNudge: () => ipcRenderer.invoke('nudge:preview'),

  // Preferences: your own distraction / work list, guard and report settings, the floating bar.
  getPrefs: () => ipcRenderer.invoke('prefs:get'),
  setPref: (key, value) => ipcRenderer.invoke('prefs:set', key, value),
  addRule: (input, category) => ipcRenderer.invoke('rules:add', input, category),
  removeRule: (id) => ipcRenderer.invoke('rules:remove', id),
  onPrefs(cb) {
    const h = () => cb();
    ipcRenderer.on('prefs:changed', h);
    return () => ipcRenderer.removeListener('prefs:changed', h);
  },

  // Your own AI key (stored encrypted on this PC)
  keyStatus: () => ipcRenderer.invoke('keys:status'),
  saveKey: (which, key) => ipcRenderer.invoke('keys:save', which, key),
  removeKey: (which) => ipcRenderer.invoke('keys:remove', which),

  // Daily reports
  getReport: (dayStart, demo) => ipcRenderer.invoke('report:get', dayStart, Boolean(demo)),
  listReports: (demo) => ipcRenderer.invoke('report:list', Boolean(demo)),
  makeReport: (dayStart, demo) => ipcRenderer.invoke('report:make', dayStart, Boolean(demo)),
  onReports(cb) {
    const h = () => cb();
    ipcRenderer.on('reports:changed', h);
    return () => ipcRenderer.removeListener('reports:changed', h);
  },
  onOpenReport(cb) {
    const h = (_e, x) => cb(x);
    ipcRenderer.on('report:open', h);
    return () => ipcRenderer.removeListener('report:open', h);
  },

  // Overview stats
  getStats: (lastDay, count, demo) => ipcRenderer.invoke('stats:days', lastDay, count, Boolean(demo)),

  // The floating bar
  setWidgetWidth: (w) => ipcRenderer.invoke('widget:width', w),
  openMain: () => ipcRenderer.invoke('widget:open'),
  hideWidget: () => ipcRenderer.invoke('widget:hide'),

  onEvents(cb) {
    const h = () => cb();
    ipcRenderer.on('events:changed', h);
    return () => ipcRenderer.removeListener('events:changed', h);
  },
  onStatus(cb) {
    const h = (_e, s) => cb(s);
    ipcRenderer.on('status', h);
    return () => ipcRenderer.removeListener('status', h);
  },

  // Streams the answer: onText gets the full text so far.
  async summarize(args, onText) {
    const requestId = nextId++;
    const h = (_e, msg) => { if (msg.requestId === requestId) onText(msg.text); };
    ipcRenderer.on('summary:delta', h);
    try {
      return await ipcRenderer.invoke('summary:run', { ...args, requestId });
    } finally {
      ipcRenderer.removeListener('summary:delta', h);
    }
  },
});
