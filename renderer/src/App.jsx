import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildBlocks, buildGaps, eventsInRange } from '../../core/blocks.js';
import { composeDay, activeSession, sessionEnd } from '../../core/sessions.js';
import {
  getDay, getSettings, getStatus, onEvents, onStatus, seedDemoDay, setSetting, summarize, isElectron, pauseTracking,
  getSessions, onSessions, startSession, endSession, extendSession, logSession, updateSession, deleteSession, onOpenReport,
  getStats, getReport, onReports,
} from './api.js';
import { dayStats } from '../../core/stats.js';
import Overview from './components/Overview.jsx';
import TopBar from './components/TopBar.jsx';
import DayHeader from './components/DayHeader.jsx';
import Timeline, { ZOOM_LEVELS } from './components/Timeline.jsx';
import PrefsPage from './components/PrefsPage.jsx';
import ReportsPage from './components/ReportsPage.jsx';
import InsightPanel from './components/InsightPanel.jsx';
import LockPage from './components/LockPage.jsx';

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export default function App() {
  const [day, setDay] = useState(() => startOfDay(new Date()));
  // Demo mode shows only the synthetic demo day, and the live chip shows a demo window,
  // so you can film without any private window on screen. The browser preview is always demo.
  const [demo, setDemo] = useState(!isElectron);
  const [events, setEvents] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [realStatus, setRealStatus] = useState({ tracking: false });
  const [selection, setSelection] = useState(null); // { kind: 'block'|'range'|'session', from, to, block?, sessionId? }
  const [settings, setSettings] = useState({ sendTitles: true, hasKey: false, models: [], paused: false });
  const [answers, setAnswers] = useState({}); // key -> { text, done, cached, costUsd, error }
  const [demoClock] = useState(() => Date.now() - (4 * 60 + 12) * 1000);
  const [tick, setTick] = useState(Date.now()); // running sessions grow with this
  const timelineRef = useRef(null);
  const [view, setView] = useState('lock'); // 'lock' | 'overview' | 'day' | 'reports' | 'prefs'
  const [menu, setMenu] = useState(null); // the Focus / Break start menu in the top bar
  const [history, setHistory] = useState(null); // a year of per-day stats for the Overview
  const [todayReport, setTodayReport] = useState(null);
  const [reportDay, setReportDay] = useState(null); // open the reports page on this day
  const [hourPx, setHourPx] = useState(() => {
    try { const v = Number(localStorage.getItem('hs.zoom')); return ZOOM_LEVELS.includes(v) ? v : 108; } catch { return 108; }
  });
  const zoom = useCallback((dir) => {
    setHourPx((px) => {
      const i = ZOOM_LEVELS.indexOf(px);
      const next = dir === 0 ? 108 : ZOOM_LEVELS[Math.max(0, Math.min(ZOOM_LEVELS.length - 1, i + dir))];
      try { localStorage.setItem('hs.zoom', String(next)); } catch { /* private mode */ }
      return next;
    });
  }, []);

  // The daily report pops up on its own at the time set in Preferences.
  useEffect(() => onOpenReport(({ day: d }) => { setReportDay(d); setView('reports'); }), []);

  useEffect(() => { getSettings().then(setSettings); }, []);
  useEffect(() => {
    getStatus().then((s) => s && setRealStatus(s));
    return onStatus(setRealStatus);
  }, []);
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);

  // Load the day, reload when a note is saved, and every 15 s so the open note grows.
  useEffect(() => {
    let alive = true;
    const load = () => getDay(day, demo).then((ev) => alive && setEvents(ev));
    load();
    const off = onEvents(load);
    const t = demo ? null : setInterval(load, 15000);
    return () => { alive = false; off?.(); if (t) clearInterval(t); };
  }, [day, demo]);

  const loadSessions = useCallback(() => getSessions(day, demo).then(setSessions), [day, demo]);
  useEffect(() => {
    loadSessions();
    return onSessions(loadSessions);
  }, [loadSessions]);

  const paused = Boolean(settings.paused);
  const status = useMemo(() => {
    if (paused) return { tracking: false, paused: true, state: 'paused' };
    if (!demo) return realStatus;
    const last = [...events].reverse().find((e) => !e.idle);
    return last
      ? { tracking: true, preview: true, current: { appName: last.appName, title: last.title, category: last.category, startedAt: demoClock } }
      : { tracking: false };
  }, [demo, realStatus, events, demoClock, paused]);

  // What the timeline shows: tracked notes, with focus sessions, breaks and logged blocks laid on top.
  const composed = useMemo(() => composeDay(events, sessions, tick), [events, sessions, tick]);
  const blocks = useMemo(() => buildBlocks(composed), [composed]);

  // Overview: a year of day stats, refreshed while it is open. Today always comes fresh.
  const isTodayView = day.getTime() === startOfDay(new Date()).getTime();
  const previewToday = useMemo(() => (isTodayView ? dayStats(composed, sessions, day.getTime(), tick) : null), [isTodayView, composed, sessions, day, tick]);
  useEffect(() => {
    if (view !== 'overview') return;
    let alive = true;
    const load = () => getStats(startOfDay(new Date()), 365, demo, previewToday).then((h) => alive && setHistory(h));
    load();
    const t = setInterval(load, 30000);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, demo, events, sessions]);
  useEffect(() => {
    const load = () => getReport(startOfDay(new Date()), demo).then(setTodayReport);
    load();
    return onReports(load);
  }, [demo]);
  const gaps = useMemo(() => buildGaps(composed), [composed]);
  const running = activeSession(sessions, tick);

  // Keep the selection pointing at the latest copy of a session (title edits, a running session growing).
  const selSession = selection?.kind === 'session' ? sessions.find((s) => s.id === selection.sessionId) || null : null;
  useEffect(() => {
    if (selection?.kind === 'session' && !selSession && sessions.length) setSelection(null);
  }, [selection, selSession, sessions.length]);

  const selectedRange = useMemo(() => {
    if (!selection) return null;
    if (selSession) return { from: selSession.startedAt, to: sessionEnd(selSession, tick) };
    return { from: selection.from, to: selection.to };
  }, [selection, selSession, tick]);

  const selectedEvents = useMemo(() => {
    if (!selectedRange) return [];
    if (selection.kind === 'block') return selection.block.events;
    return eventsInRange(composed, selectedRange.from, selectedRange.to);
  }, [selection, selectedRange, composed]);

  const sendTitles = settings.sendTitles;
  const answerSuffix = `${sendTitles ? 't' : 'a'}-${settings.model || ''}`;
  // Same range + same privacy setting + same model = same answer. The app also caches by content.
  const answerKey = selectedRange
    ? `${selectedRange.from}-${selSession && selSession.endedAt == null ? 'live' : selectedRange.to}-${answerSuffix}`
    : null;

  async function ask() {
    if (!selectedRange || !answerKey) return;
    const key = answerKey;
    if (answers[key]?.done || answers[key]?.streaming) return;
    const t0 = performance.now();
    setAnswers((a) => ({ ...a, [key]: { text: '', streaming: true } }));
    try {
      const res = await summarize({ key, events: selectedEvents, sendTitles, from: selectedRange.from, to: selectedRange.to }, (text) =>
        setAnswers((a) => ({ ...a, [key]: { ...a[key], text } })),
      );
      setAnswers((a) => ({ ...a, [key]: { ...res, streaming: false, done: true, ms: Math.round(performance.now() - t0) } }));
    } catch (err) {
      setAnswers((a) => ({ ...a, [key]: { text: '', streaming: false, error: cleanError(err) } }));
    }
  }

  async function toggleDemo() {
    setSelection(null);
    if (!isElectron) {
      setEvents(await seedDemoDay(day));
      setAnswers({});
      return;
    }
    if (!demo) {
      const today = startOfDay(new Date());
      setDay(today);
      setEvents(await seedDemoDay(today));
    }
    setDemo((d) => !d);
  }

  function setSendTitles(v) {
    setSettings((s) => ({ ...s, sendTitles: v }));
    setSetting('sendTitles', v);
  }
  function setModel(id) {
    setSettings((s) => ({ ...s, model: id }));
    setSetting('aiModel', id);
  }
  async function togglePause() {
    const next = !paused;
    setSettings((s) => ({ ...s, paused: next }));
    await pauseTracking(next);
  }

  // ---------- sessions ----------
  async function start(kind, { title, minutes }) {
    await startSession({ kind, title, minutes, demo });
    if (kind === 'focus' && paused) setSettings((s) => ({ ...s, paused: false }));
    setTick(Date.now());
    loadSessions();
  }
  async function endRunning() {
    if (!running) return;
    await endSession(running.id);
    setTick(Date.now());
    loadSessions();
  }
  async function extendRunning(min) {
    if (!running) return;
    await extendSession(running.id, min);
    loadSessions();
  }
  async function logRange({ kind, title, category }) {
    const s = await logSession({ kind, title, category, from: selection.from, to: Math.min(selection.to, Date.now()), demo });
    await loadSessions();
    setSelection({ kind: 'session', sessionId: s.id, from: s.startedAt, to: s.endedAt });
  }
  async function editSession(id, patch) {
    await updateSession(id, patch);
    loadSessions();
  }
  async function removeSession(id) {
    await deleteSession(id);
    setSelection(null);
    loadSessions();
  }

  const clearReportDay = useCallback(() => setReportDay(null), []);

  function selectSession(id) {
    const s = sessions.find((x) => x.id === id);
    if (s) setSelection({ kind: 'session', sessionId: s.id, from: s.startedAt, to: sessionEnd(s, Date.now()) });
  }

  const open = Boolean(selection) && view === 'day';

  return (
    <div className={`app ${open ? 'is-open' : ''}`}>
      <TopBar
        view={view}
        onView={(v) => { setView(v); setSelection(null); }}
        menu={menu}
        onMenu={setMenu}
        status={status}
        paused={paused}
        onTogglePause={togglePause}
        running={running}
        onStart={start}
        onEnd={endRunning}
        onExtend={extendRunning}
        onOpenRunning={() => { if (running) { setView('day'); selectSession(running.id); } }}
        demo={demo}
        onDemo={toggleDemo}
        isElectron={isElectron}
      />
      {view === 'lock' && (
        <main className="main">
          <LockPage />
        </main>
      )}
      {view === 'overview' && (
        <main className="main">
          {history ? (
            <Overview
              days={history}
              userName={settings.userName}
              today={history[history.length - 1]}
              demo={demo}
              report={todayReport}
              onGo={(v) => { if (v === 'day') setDay(startOfDay(new Date())); setView(v); }}
              onFocus={() => setMenu('focus')}
            />
          ) : <div className="page" />}
        </main>
      )}
      {view === 'prefs' && (
        <main className="main">
          <PrefsPage settings={settings} onSendTitles={setSendTitles} onModel={setModel} paused={paused} onTogglePause={togglePause} />
        </main>
      )}
      {view === 'reports' && (
        <main className="main">
          <ReportsPage
            demo={demo}
            focusDay={reportDay}
            onClearFocus={clearReportDay}
            composedFor={(d) => (d === day.getTime() ? { composed, sessions } : null)}
          />
        </main>
      )}
      <main className="main day-main" hidden={view !== 'day'}>
        <DayHeader
          day={day}
          events={composed}
          blocks={blocks}
          sessions={sessions}
          onJump={(t) => timelineRef.current?.scrollToTime(t)}
          onReport={() => { setReportDay(day.getTime()); setView('reports'); }}
          onDay={(d) => { setDay(startOfDay(d)); setSelection(null); }}
        />
        <Timeline
          ref={timelineRef}
          day={day}
          blocks={blocks}
          gaps={gaps}
          sessions={sessions}
          tick={tick}
          status={status}
          selection={selection}
          onSelect={setSelection}
          onSelectSession={selectSession}
          answers={answers}
          answerSuffix={answerSuffix}
          hourPx={hourPx}
          onZoom={zoom}
          active={view === 'day'}
        />
      </main>
      <InsightPanel
        selection={selection}
        session={selSession}
        range={selectedRange}
        composed={composed}
        events={selectedEvents}
        answer={answerKey ? answers[answerKey] : null}
        onAsk={ask}
        onClose={() => setSelection(null)}
        settings={settings}
        onSendTitles={setSendTitles}
        onModel={setModel}
        onLog={logRange}
        onEditSession={editSession}
        onDeleteSession={removeSession}
        onEndRunning={endRunning}
        onExtendRunning={extendRunning}
        tick={tick}
      />
    </div>
  );
}

function cleanError(err) {
  return (err?.message || String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}
