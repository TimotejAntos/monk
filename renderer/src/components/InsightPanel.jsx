import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Shuffle, X, MessageSquareText, ChevronDown, Lock, Zap, Target, Coffee, PenLine, Plus, Square, Wand2, Trash2, ShieldCheck, Ban } from 'lucide-react';
import { categoryOf, CATEGORIES, LOG_CATEGORIES } from '../../../core/categories.js';
import { compactLines } from '../../../core/compact.js';
import { focusStats } from '../../../core/sessions.js';
import { clock, duration, stopwatch } from '../format.js';

// The AI writes: headline on line 1, then "- 40 min — what happened" bullets, then "Name: short title".
function parseAnswer(text = '') {
  const all = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const nameLine = all.find((l) => /^name\s*:/i.test(l));
  const name = nameLine ? nameLine.replace(/^name\s*:\s*/i, '').replace(/[."]+$/, '').trim() : '';
  const lines = all.filter((l) => !/^n(a(m(e)?)?)?\s*:?$/i.test(l) && l !== nameLine); // hides a half-streamed "Na…"
  const headline = lines[0] && !lines[0].startsWith('-') ? lines[0] : '';
  const bullets = lines
    .filter((l) => l.startsWith('-'))
    .map((l) => {
      const m = l.match(/^-\s*(\d+)\s*min\s*[—–-]\s*(.*)$/i);
      return m ? { min: Number(m[1]), text: m[2] } : { min: null, text: l.replace(/^-\s*/, '') };
    });
  return { headline, bullets, name };
}

function Switch({ checked, onChange, label }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch-track"><span className="switch-thumb" /></span>
      <span className="switch-label">{label}</span>
    </label>
  );
}

// Text that reads like a heading and turns into a field when you click it.
function EditableTitle({ value, placeholder, onSave }) {
  const [draft, setDraft] = useState(value || '');
  useEffect(() => setDraft(value || ''), [value]);
  const save = () => {
    if ((draft || '').trim() !== (value || '')) onSave(draft);
  };
  return (
    <input
      className="edit-title"
      value={draft}
      placeholder={placeholder}
      maxLength={120}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { setDraft(value || ''); setTimeout(() => e.target.blur()); }
      }}
      aria-label={placeholder}
    />
  );
}

function AiSettings({ settings, onSendTitles, onModel }) {
  const models = settings.models || [];
  return (
    <div className="ai-row">
      <div className="ai-line">
        <Switch checked={settings.sendTitles} onChange={onSendTitles} label="Send titles to AI" />
        <span className="privacy-note">
          <Lock size={13} />
          {settings.sendTitles ? 'App, window title and domain' : 'Only app names and minutes'}
        </span>
      </div>
      {models.length > 1 && (
        <div className="ai-line">
          <span className="ai-label">Model</span>
          <div className="seg" role="radiogroup" aria-label="AI model">
            {models.map((m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={settings.model === m.id}
                className={`seg-btn ${settings.model === m.id ? 'is-on' : ''}`}
                onClick={() => onModel(m.id)}
                title={`${m.id} · ${m.note}`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <span className="privacy-note">{models.find((m) => m.id === settings.model)?.note}</span>
        </div>
      )}
    </div>
  );
}

function Meter({ events }) {
  const m = useMemo(() => {
    let focused = 0, distracted = 0, other = 0;
    for (const e of events) {
      const ms = e.endedAt - e.startedAt;
      const f = categoryOf(e.category).focus;
      if (f === 'focused') focused += ms;
      else if (f === 'distracted') distracted += ms;
      else other += ms;
    }
    return { focused, distracted, other, total: focused + distracted + other || 1 };
  }, [events]);
  return (
    <div className="meter">
      <div className="meter-bar">
        <span className="m-focus" style={{ flexGrow: m.focused / m.total }} />
        <span className="m-other" style={{ flexGrow: m.other / m.total }} />
        <span className="m-distract" style={{ flexGrow: m.distracted / m.total }} />
      </div>
      <p className="meter-line">
        <strong className="t-focus">{duration(m.focused)}</strong> focused
        <span className="dot-sep" />
        <strong className="t-distract">{duration(m.distracted)}</strong> distracted
        {m.other > 60000 && (<><span className="dot-sep" />{duration(m.other)} other</>)}
      </p>
    </div>
  );
}

function Answer({ answer, events, lines, onAsk, askLabel, extra }) {
  const parsed = parseAnswer(answer?.text);
  const streaming = answer?.streaming;
  const done = answer?.done;
  if (!answer) {
    return (
      <button className="ask-btn" onClick={onAsk} disabled={!events.length}>
        <MessageSquareText size={20} />
        {askLabel}
      </button>
    );
  }
  if (answer.error) {
    return (
      <div className="answer-error">
        <p>The summary did not come back: {answer.error}</p>
        <button className="pill-ghost" onClick={onAsk}>Try again</button>
      </div>
    );
  }
  return (
    <article className={`answer ${streaming ? 'is-streaming' : ''}`}>
      {parsed.headline ? <h2 className="answer-headline">{parsed.headline}</h2> : <div className="answer-wait"><span /><span /><span /></div>}
      {parsed.bullets.length > 0 && (
        <ul className="answer-list">
          {parsed.bullets.map((b, i) => (
            <li key={i}>
              <span className="answer-min">{b.min != null ? `${b.min} min` : ''}</span>
              <span className="answer-text">{b.text}</span>
            </li>
          ))}
        </ul>
      )}
      {done && extra?.(parsed)}
      {done && <Meter events={events} />}
      {done && (
        <p className="answer-meta">
          {answer.cached ? (
            <span className="meta-item"><Zap size={12} /> From cache, free</span>
          ) : (
            <span className="meta-item">Read {events.length} {events.length === 1 ? 'note' : 'notes'} as {lines.length} {lines.length === 1 ? 'line' : 'lines'}</span>
          )}
          {answer.model === 'offline' ? (
            <span className="meta-item">Offline count, not AI. Add an API key to .env</span>
          ) : (
            <>
              <span className="meta-item">{answer.model}</span>
              {!answer.cached && <span className="meta-item">${(answer.costUsd || 0).toFixed(4)}</span>}
              {answer.ms ? <span className="meta-item">{(answer.ms / 1000).toFixed(1)} s</span> : null}
            </>
          )}
        </p>
      )}
    </article>
  );
}

function Notes({ lines }) {
  const [show, setShow] = useState(false);
  if (!lines.length) return null;
  return (
    <section className="notes">
      <button className="notes-toggle" onClick={() => setShow((s) => !s)} aria-expanded={show}>
        <ChevronDown size={16} className={show ? 'is-open' : ''} />
        {lines.length} {lines.length === 1 ? 'line' : 'lines'} the AI reads
      </button>
      {show && (
        <ol className="notes-list">
          {lines.map((l) => (
            <li key={l.key + l.startedAt}>
              <span className="n-time">{clock(l.startedAt)}</span>
              <span className="n-min">{Math.max(1, Math.round(l.ms / 60000))}m</span>
              <span className="n-swatch" style={{ background: categoryOf(l.category).color }} />
              <span className="n-text">
                <b>{l.app}</b>
                {l.title && <> — {l.title}</>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const LOG_KINDS = [
  { id: 'manual', label: 'Block', icon: PenLine },
  { id: 'focus', label: 'Focus', icon: Target },
  { id: 'break', label: 'Break', icon: Coffee },
];

function LogForm({ range, hasEvents, onLog }) {
  const [kind, setKind] = useState('manual');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('design');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const future = range.from >= Date.now() - 60e3;
  const clipped = range.to > Date.now();
  const placeholder = kind === 'manual' ? 'What did you do? e.g. Planned the week on paper' : kind === 'focus' ? 'What did you focus on?' : 'Lunch, a walk… (optional)';

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onLog({ kind, title, category });
    } catch (err) {
      setError((err.message || String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={`log-card is-${kind}`} onSubmit={submit}>
      <div className="log-top">
        <p className="log-head">{hasEvents ? 'Or log this time yourself' : 'Log this time yourself'}</p>
        <div className="seg" role="radiogroup" aria-label="What to add">
          {LOG_KINDS.map(({ id, label, icon: Icon }) => (
            <button type="button" key={id} role="radio" aria-checked={kind === id} className={`seg-btn ${kind === id ? 'is-on' : ''}`} onClick={() => setKind(id)}>
              <Icon size={13} strokeWidth={2.2} /> {label}
            </button>
          ))}
        </div>
      </div>
      <input className="log-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={placeholder} maxLength={120} disabled={future} />
      {kind === 'manual' && (
        <div className="cat-chips" role="radiogroup" aria-label="Category">
          {LOG_CATEGORIES.map((k) => (
            <button
              type="button"
              key={k}
              role="radio"
              aria-checked={category === k}
              className={`cat-chip ${category === k ? 'is-on' : ''}`}
              style={{ '--cat': CATEGORIES[k].color }}
              onClick={() => setCategory(k)}
            >
              <span className="swatch" style={{ background: CATEGORIES[k].color }} />
              {CATEGORIES[k].label}
            </button>
          ))}
        </div>
      )}
      <button type="submit" className="log-go" disabled={busy || future || (kind === 'manual' && !title.trim())}>
        <Plus size={17} /> Add {kind === 'manual' ? 'block' : kind === 'focus' ? 'focus session' : 'break'}
        {!future && <span className="log-go-time">{clock(range.from)} – {clock(Math.min(range.to, Date.now()))}</span>}
      </button>
      <p className="log-note">
        {future
          ? 'This time has not happened yet. Start a focus session from the top bar instead.'
          : kind === 'focus'
            ? 'Keeps what was tracked. Time with no app in front counts as focus.'
            : kind === 'break'
              ? 'Replaces what was tracked here. Counts toward the work day, never as a distraction.'
              : 'Replaces what was tracked here with your block.'}
        {clipped && !future && ' Only the part up to now is logged.'}
      </p>
      {error && <p className="log-error">{error}</p>}
    </form>
  );
}

function RunningRow({ session, onEnd, onExtend }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="run-row">
      <span className="run-row-dot" />
      <span className="run-row-text">
        Running · <strong>{stopwatch(Math.max(0, session.plannedEnd - now))}</strong> left · ends {clock(session.plannedEnd)}
      </span>
      <button className="pill-ghost" onClick={() => onExtend(10)}><Plus size={14} /> 10 min</button>
      <button className="pill-ghost" onClick={onEnd}><Square size={11} fill="currentColor" /> End now</button>
    </div>
  );
}

function DeleteButton({ label, onDelete }) {
  const [armed, setArmed] = useState(false);
  const t = useRef(null);
  useEffect(() => () => clearTimeout(t.current), []);
  return (
    <button
      className={`danger-link ${armed ? 'is-armed' : ''}`}
      onClick={() => {
        if (armed) return onDelete();
        setArmed(true);
        t.current = setTimeout(() => setArmed(false), 3000);
      }}
    >
      <Trash2 size={14} /> {armed ? 'Click again to delete' : label}
    </button>
  );
}

function FocusDetails({ session, composed, tick }) {
  const st = focusStats(composed, session, tick);
  const planned = session.plannedEnd - session.startedAt;
  return (
    <section className="focus-box">
      <div className="meter">
        <div className="meter-bar">
          <span className="m-focus" style={{ flexGrow: st.focused / (st.total || 1) }} />
          <span className="m-other" style={{ flexGrow: st.other / (st.total || 1) }} />
          <span className="m-distract" style={{ flexGrow: st.distracted / (st.total || 1) }} />
        </div>
        <p className="meter-line">
          <strong className="t-focus">{duration(st.focused)}</strong> focused
          <span className="dot-sep" />
          <strong className="t-distract">{duration(st.distracted)}</strong> distracted
          {st.other > 60000 && (<><span className="dot-sep" />{duration(st.other)} other</>)}
        </p>
        <p className="focus-plan">
          Planned {duration(planned)}
          {session.endedAt != null && <> · ran {duration(session.endedAt - session.startedAt)}</>}
        </p>
      </div>
      {(session.distractions?.length > 0 || session.allowed?.length > 0) && (
        <ul className="guard-list">
          {session.distractions.map((d, i) => (
            <li key={`d${i}`}>
              <Ban size={14} className="g-bad" />
              <span className="g-time">{clock(d.at)}</span>
              <span className="g-name">{d.key.replace(/^(domain|app):/, '')}</span>
              <span className="g-what">{d.closed ? 'Tab closed' : 'Marked as distraction'}</span>
            </li>
          ))}
          {session.allowed.map((k) => (
            <li key={`a${k}`}>
              <ShieldCheck size={14} className="g-ok" />
              <span className="g-time" />
              <span className="g-name">{k.replace(/^(domain|app):/, '')}</span>
              <span className="g-what">Not a distraction here</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function InsightPanel({
  selection, session, range, composed, events, answer, onAsk, onClose, settings, onSendTitles, onModel,
  onLog, onEditSession, onDeleteSession, onEndRunning, onExtendRunning, tick,
}) {
  const lines = useMemo(() => compactLines(events, { sendTitles: settings.sendTitles }), [events, settings.sendTitles]);

  if (!selection || !range) return <aside className="panel" aria-hidden="true" />;

  const kind = session ? session.kind : selection.kind;
  const running = session && session.endedAt == null;
  let color, label, Icon = null;
  if (kind === 'focus') { color = CATEGORIES.focus.color; label = 'Focus session'; Icon = Target; }
  else if (kind === 'break') { color = CATEGORIES.break.color; label = 'Break'; Icon = Coffee; }
  else if (kind === 'manual') { color = categoryOf(session.category).color; label = categoryOf(session.category).label; Icon = PenLine; }
  else if (kind === 'block' && selection.block.kind === 'group') { color = 'var(--accent-2)'; label = 'Mixed time'; Icon = Shuffle; }
  else if (kind === 'block') { color = categoryOf(selection.block.category).color; label = categoryOf(selection.block.category).label; }
  else { color = 'var(--chalk)'; label = 'Your range'; }

  const aiBox = (askLabel, extra) => (
    <>
      <AiSettings settings={settings} onSendTitles={onSendTitles} onModel={onModel} />
      <Answer answer={answer} events={events} lines={lines} onAsk={onAsk} askLabel={askLabel} extra={extra} />
    </>
  );

  return (
    <aside className="panel" aria-label="Details of the selected time">
      <div className="panel-inner" key={session ? `s${session.id}` : `${selection.from}-${selection.to}`} style={{ '--cat': color }}>
        <header className="panel-head">
          <h2 className="panel-range">
            <span className="panel-cat">
              {Icon ? <Icon size={22} strokeWidth={2.4} /> : <span className="swatch" style={{ background: 'var(--cat)' }} />}
              {label}
            </span>
            {session && (
              <EditableTitle
                value={session.title}
                placeholder={kind === 'focus' ? 'Name this session' : kind === 'break' ? 'Add a note' : 'What did you do?'}
                onSave={(t) => onEditSession(session.id, { title: t })}
              />
            )}
            <span className="panel-time">
              {clock(range.from)} – {running ? 'now' : clock(range.to)}
              <span className="panel-dur">{duration(range.to - range.from)}</span>
              {kind === 'manual' && <span className="panel-badge"><PenLine size={12} /> Logged by you</span>}
            </span>
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close panel">
            <X size={18} />
          </button>
        </header>

        {running && <RunningRow session={session} onEnd={onEndRunning} onExtend={onExtendRunning} />}

        {kind === 'focus' && (
          <>
            <FocusDetails session={session} composed={composed} tick={tick} />
            {aiBox('What did I actually do?', (parsed) =>
              parsed.name && parsed.name !== session.title ? (
                <button className="use-title" onClick={() => onEditSession(session.id, { title: parsed.name.slice(0, 120) })}>
                  <Wand2 size={15} />
                  <span>Rename to <strong>{parsed.name}</strong></span>
                </button>
              ) : null,
            )}
          </>
        )}

        {kind === 'manual' && (
          <div className="cat-chips" role="radiogroup" aria-label="Category">
            {LOG_CATEGORIES.map((k) => (
              <button
                key={k}
                role="radio"
                aria-checked={session.category === k}
                className={`cat-chip ${session.category === k ? 'is-on' : ''}`}
                style={{ '--cat': CATEGORIES[k].color }}
                onClick={() => onEditSession(session.id, { category: k })}
              >
                <span className="swatch" style={{ background: CATEGORIES[k].color }} />
                {CATEGORIES[k].label}
              </button>
            ))}
          </div>
        )}

        {kind === 'break' && !running && (
          <p className="quiet-line">Counted toward your work day. Never counted as a distraction.</p>
        )}

        {kind === 'block' && selection.block.kind === 'group' && (
          <ul className="mix-list">
            {selection.block.mix.map((m) => (
              <li key={m.category}>
                <span className="swatch" style={{ background: categoryOf(m.category).color }} />
                <span className="ml-name">{categoryOf(m.category).label}</span>
                <span className="ml-bar"><i style={{ width: `${(m.ms / selection.block.mix[0].ms) * 100}%`, background: categoryOf(m.category).color }} /></span>
                <span className="ml-ms">{duration(m.ms)}</span>
              </li>
            ))}
          </ul>
        )}
        {kind === 'block' && aiBox('What did I do here?')}

        {kind === 'range' && (
          <>
            {events.length > 0 && aiBox('What did I do here?')}
            <LogForm range={range} hasEvents={events.length > 0} onLog={onLog} />
          </>
        )}

        {(kind === 'block' || kind === 'range' || kind === 'focus') && <Notes lines={lines} />}

        {session && (
          <footer className="panel-foot">
            <DeleteButton
              label={kind === 'focus' ? 'Delete this focus session' : kind === 'break' ? 'Delete this break' : 'Delete this block'}
              onDelete={() => onDeleteSession(session.id)}
            />
            {kind !== 'manual' && <span className="foot-note">The tracked notes stay.</span>}
          </footer>
        )}
      </div>
    </aside>
  );
}
