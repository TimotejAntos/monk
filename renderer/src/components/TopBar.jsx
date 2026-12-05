import React, { useEffect, useRef, useState } from 'react';
import { Clapperboard, Pause, Play, Target, Coffee, Plus, Square, LayoutGrid, CalendarClock, ScrollText, SlidersHorizontal, Lock } from 'lucide-react';
import Mark from './Mark.jsx';
import { categoryOf } from '../../../core/categories.js';
import { FOCUS_MINUTES, BREAK_MINUTES } from '../../../core/sessions.js';
import { stopwatch, minutesLabel } from '../format.js';

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function NowChip({ status, paused, onTogglePause }) {
  const now = useNow();
  const pauseBtn = (
    <button
      className="chip-btn"
      onClick={onTogglePause}
      aria-label={paused ? 'Resume tracking' : 'Pause tracking'}
      title={paused ? 'Resume tracking' : 'Pause tracking'}
    >
      {paused ? <Play size={14} fill="currentColor" /> : <Pause size={14} fill="currentColor" />}
    </button>
  );

  if (paused || !status?.tracking) {
    return (
      <div className={`now-chip is-paused ${paused ? 'is-off' : ''}`} role="status">
        <span className="now-dot" />
        <span className="now-label">{paused ? 'Tracking paused' : status?.idle ? 'Idle' : 'Not tracking'}</span>
        <span className="now-sep" />
        {pauseBtn}
      </div>
    );
  }
  const cur = status.current;
  const cat = categoryOf(cur?.category);
  return (
    <div className="now-chip" role="status" aria-live="polite">
      <span className="now-dot" />
      <span className="now-label">Now tracking</span>
      {cur && (
        <>
          <span className="now-sep" />
          <span className="now-swatch" style={{ background: cat.color }} />
          <span className="now-app">{cur.appName}</span>
          {cur.title && <span className="now-title">{cur.title}</span>}
          <span className="now-time">{stopwatch(now - cur.startedAt)}</span>
        </>
      )}
      <span className="now-sep" />
      {pauseBtn}
    </div>
  );
}

// The countdown ring: how much of the session is behind you.
function Ring({ done, size = 26 }) {
  const r = (size - 5) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" />
      <circle
        cx={size / 2} cy={size / 2} r={r} className="ring-fill"
        strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, done)))}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

function RunningChip({ session, onEnd, onExtend, onOpen }) {
  const now = useNow();
  const total = session.plannedEnd - session.startedAt;
  const left = Math.max(0, session.plannedEnd - now);
  const isFocus = session.kind === 'focus';
  return (
    <div className={`run-chip is-${session.kind}`} role="timer" aria-live="off">
      <button className="run-main" onClick={onOpen} title="Open this session">
        <Ring done={(now - session.startedAt) / total} />
        <span className="run-kind">{isFocus ? 'Focus' : 'Break'}</span>
        {session.title && <span className="run-title">{session.title}</span>}
        <span className="run-left">
          {stopwatch(left)}
          <span className="run-left-word">left</span>
        </span>
      </button>
      <span className="now-sep" />
      <button className="chip-btn" onClick={() => onExtend(10)} title="10 more minutes" aria-label="Add 10 minutes">
        <Plus size={15} />
        <span className="chip-btn-text">10</span>
      </button>
      <button className="chip-btn" onClick={onEnd} title={isFocus ? 'End focus now' : 'End break now'} aria-label="End now">
        <Square size={12} fill="currentColor" />
      </button>
    </div>
  );
}

function StartMenu({ kind, onStart, onClose }) {
  const isFocus = kind === 'focus';
  const options = isFocus ? FOCUS_MINUTES : BREAK_MINUTES;
  const [minutes, setMinutes] = useState(isFocus ? 45 : 15);
  const [custom, setCustom] = useState('');
  const [title, setTitle] = useState('');
  const ref = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onDown = (e) => { if (!ref.current?.contains(e.target) && !e.target.closest('.session-btns')) onClose(); };
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const chosen = custom ? Math.max(1, Math.min(480, Number(custom) || 0)) : minutes;
  const go = (e) => {
    e?.preventDefault();
    if (!chosen) return;
    onStart(kind, { title, minutes: chosen });
    onClose();
  };

  return (
    <form className={`start-menu is-${kind}`} ref={ref} onSubmit={go} aria-label={isFocus ? 'Start a focus session' : 'Take a break'}>
      <p className="sm-head">{isFocus ? 'Start a focus session' : 'Take a break'}</p>
      <input
        ref={inputRef}
        className="sm-input"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={isFocus ? 'What will you work on?' : 'Lunch, a walk, coffee… (optional)'}
        maxLength={120}
      />
      <div className="sm-label">For how long</div>
      <div className="sm-durations" role="radiogroup">
        {options.map((m) => (
          <button
            type="button"
            key={m}
            role="radio"
            aria-checked={!custom && minutes === m}
            className={`dur-chip ${!custom && minutes === m ? 'is-on' : ''}`}
            onClick={() => { setMinutes(m); setCustom(''); }}
          >
            {minutesLabel(m)}
          </button>
        ))}
        <label className={`dur-custom ${custom ? 'is-on' : ''}`}>
          <input
            inputMode="numeric"
            value={custom}
            onChange={(e) => setCustom(e.target.value.replace(/\D/g, '').slice(0, 3))}
            placeholder="Other"
            aria-label="Other length in minutes"
          />
          <span>min</span>
        </label>
      </div>
      <button type="submit" className="sm-go">
        {isFocus ? <Target size={17} /> : <Coffee size={17} />}
        {isFocus ? 'Start focus' : 'Start break'} · {minutesLabel(chosen)}
      </button>
      <p className="sm-note">
        {isFocus
          ? 'Tracked as work time. If a distraction opens, Monk asks if it is one.'
          : 'Counts toward your work day. It is never counted as a distraction.'}
      </p>
    </form>
  );
}

const TABS = [
  { id: 'lock', label: 'Lock', icon: Lock },
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'day', label: 'Timeline', icon: CalendarClock },
  { id: 'reports', label: 'Reports', icon: ScrollText },
  { id: 'prefs', label: 'Preferences', icon: SlidersHorizontal },
];

export default function TopBar({
  view, onView, status, paused, onTogglePause, running, onStart, onEnd, onExtend, onOpenRunning, demo, onDemo, isElectron, menu, onMenu,
}) {
  const setMenu = onMenu;

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark"><Mark size={20} /></span>
        <span className="wordmark">monk</span>
      </div>
      <nav className="tabs" aria-label="Sections">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button key={id} className={`tab ${view === id ? 'is-on' : ''}`} aria-current={view === id ? 'page' : undefined} onClick={() => onView(id)}>
            <Icon size={15} strokeWidth={2} /> {label}
          </button>
        ))}
      </nav>
      <div className="topbar-right">
        <NowChip status={status} paused={paused} onTogglePause={onTogglePause} />
        <div className="session-slot">
          {running ? (
            <RunningChip session={running} onEnd={onEnd} onExtend={onExtend} onOpen={onOpenRunning} />
          ) : (
            <div className="session-btns">
              <button
                className={`pill-ghost pill-focus ${menu === 'focus' ? 'is-on' : ''}`}
                onClick={() => setMenu((m) => (m === 'focus' ? null : 'focus'))}
                aria-expanded={menu === 'focus'}
              >
                <Target size={15} /> Focus
              </button>
              <button
                className={`pill-ghost pill-break ${menu === 'break' ? 'is-on' : ''}`}
                onClick={() => setMenu((m) => (m === 'break' ? null : 'break'))}
                aria-expanded={menu === 'break'}
              >
                <Coffee size={15} /> Break
              </button>
            </div>
          )}
          {menu && !running && <StartMenu kind={menu} onStart={onStart} onClose={() => setMenu(null)} />}
        </div>
        <button
          className={`pill-ghost ${demo && isElectron ? 'is-on' : ''}`}
          onClick={onDemo}
          aria-pressed={isElectron ? demo : undefined}
          title={demo && isElectron ? 'Back to your real day' : 'Show a synthetic workday instead of your real one (safe for filming)'}
        >
          <Clapperboard size={15} /> {demo && isElectron ? 'Demo on' : 'Demo'}
        </button>
      </div>
    </header>
  );
}
