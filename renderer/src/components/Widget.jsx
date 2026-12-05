import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Target, Coffee, Plus, Square, Maximize2, X, GripVertical } from 'lucide-react';
import { categoryOf } from '../../../core/categories.js';
import { buildBlocks } from '../../../core/blocks.js';
import { composeDay, activeSession } from '../../../core/sessions.js';
import { dayNumbers } from '../../../core/report-input.js';
import {
  getDay, getSessions, getStatus, onStatus, onEvents, onSessions, startSession, endSession, extendSession,
  setWidgetWidth, openMain, hideWidget, getSettings,
} from '../api.js';
import { stopwatch, duration } from '../format.js';

const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

function Ring({ done, size = 24 }) {
  const r = (size - 5) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" />
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-fill" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, done)))} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    </svg>
  );
}

// The floating bar: always on top, over every app. Real data only (never the demo day).
// Shows: what you are on and for how long, today's work time, and the running focus or break.
export default function Widget() {
  const [status, setStatus] = useState(null);
  const [events, setEvents] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [paused, setPaused] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [width, setWidth] = useState(window.innerWidth);
  const drag = useRef(null);

  const load = useCallback(() => {
    getDay(today0(), false).then(setEvents);
    getSessions(today0(), false).then(setSessions);
    getSettings().then((s) => setPaused(Boolean(s.paused)));
  }, []);

  useEffect(() => {
    load();
    getStatus().then((s) => s && setStatus(s));
    const offs = [onStatus(setStatus), onEvents(load), onSessions(load)];
    const t = setInterval(() => setNow(Date.now()), 1000);
    const t2 = setInterval(load, 30000);
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => { offs.forEach((o) => o?.()); clearInterval(t); clearInterval(t2); window.removeEventListener('resize', onResize); };
  }, [load]);

  const composed = useMemo(() => composeDay(events, sessions, now), [events, sessions, Math.floor(now / 15000)]); // eslint-disable-line react-hooks/exhaustive-deps
  const numbers = useMemo(() => dayNumbers(composed, sessions, now), [composed, sessions]); // eslint-disable-line react-hooks/exhaustive-deps
  const running = activeSession(sessions, now);

  // "How long am I on this": the current block (same category, small gaps ignored), not just the current window.
  const cur = status?.current;
  const streakFrom = useMemo(() => {
    if (!cur) return null;
    const blocks = buildBlocks(composed);
    const last = blocks[blocks.length - 1];
    if (last && last.category === cur.category && now - last.endedAt < 3 * 60e3) return Math.min(last.startedAt, cur.startedAt);
    return cur.startedAt;
  }, [composed, cur, now]);

  const isPaused = paused || status?.state === 'paused';
  const tracking = !isPaused && status?.tracking;
  const cat = categoryOf(cur?.category);
  const size = width < 330 ? 's' : width < 520 ? 'm' : 'l';

  // The right-edge grip: drag to make the bar longer or shorter.
  const onGripDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.screenX, w: window.innerWidth };
  };
  const onGripMove = (e) => {
    if (!drag.current) return;
    setWidgetWidth(drag.current.w + (e.screenX - drag.current.x));
  };
  const onGripUp = () => { drag.current = null; };

  return (
    <div className={`wbar is-${size} ${running ? `has-${running.kind}` : ''}`} style={{ '--cat': tracking && cur ? cat.color : 'var(--faint)' }}>
      <div className="wbar-now" title={tracking && cur ? `${cur.appName} · ${cat.label}` : ''}>
        <span className={`wbar-dot ${tracking ? 'is-live' : ''}`} />
        {tracking && cur ? (
          <>
            <span className="wbar-app">{cur.appName}</span>
            {size === 'l' && <span className="wbar-cat">{cat.label}</span>}
            <span className="wbar-time">{stopwatch(now - streakFrom)}</span>
          </>
        ) : (
          <span className="wbar-app is-muted">{isPaused ? 'Tracking paused' : status?.idle ? 'Idle' : 'Not tracking'}</span>
        )}
      </div>

      {size !== 's' && (
        <div className="wbar-today" title="Work time today">
          <span className="wbar-k">Today</span>
          <span className="wbar-v">{duration(numbers.work)}</span>
        </div>
      )}

      {running ? (
        <div className={`wbar-session is-${running.kind}`}>
          <Ring done={(now - running.startedAt) / (running.plannedEnd - running.startedAt)} />
          {size !== 's' && <span className="wbar-kind">{running.kind === 'focus' ? 'Focus' : 'Break'}</span>}
          <span className="wbar-left">{stopwatch(Math.max(0, running.plannedEnd - now))}</span>
          {size === 'l' && (
            <>
              <button className="wbar-btn" onClick={() => extendSession(running.id, 10)} title="10 more minutes"><Plus size={13} />10</button>
              <button className="wbar-btn" onClick={() => endSession(running.id)} title="End now"><Square size={10} fill="currentColor" /></button>
            </>
          )}
        </div>
      ) : (
        size === 'l' && (
          <div className="wbar-start">
            <button className="wbar-btn is-focus" onClick={() => startSession({ kind: 'focus', minutes: 45 })} title="Start a 45 min focus session"><Target size={13} /> 45</button>
            <button className="wbar-btn is-break" onClick={() => startSession({ kind: 'break', minutes: 15 })} title="Start a 15 min break"><Coffee size={13} /> 15</button>
          </div>
        )
      )}

      <div className="wbar-tools">
        <button className="wbar-btn is-icon" onClick={() => openMain()} title="Open Monk"><Maximize2 size={12} /></button>
        <button className="wbar-btn is-icon" onClick={() => hideWidget()} title="Hide the floating bar (turn it on again in Preferences or the tray)"><X size={13} /></button>
      </div>
      <div className="wbar-grip" onPointerDown={onGripDown} onPointerMove={onGripMove} onPointerUp={onGripUp} title="Drag to make the bar longer or shorter">
        <GripVertical size={14} />
      </div>
    </div>
  );
}
