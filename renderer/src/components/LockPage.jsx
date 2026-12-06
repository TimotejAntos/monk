import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Globe, Hash, AppWindow, KeyRound, Plus, X, Mail, Lock, Clock3, Hourglass, TriangleAlert, Play,
} from 'lucide-react';
import { WALLS, SITE_PRESETS, demoLock } from '../../../core/monk-demo.js';
import { parseSite, siteKey } from '../../../extension/lib/rules.js';
import { parseMinutes, fmtMinutes, MIN_MINUTES, MAX_MINUTES } from '../../../core/duration.js';

// Topics also match the category of a YouTube video. These are quick picks.
const YT_CATEGORIES = ['entertainment', 'sports', 'gaming', 'music', 'comedy', 'news'];

// The Lock screen.
// LIVE: when the Monk guard runs, every action goes to the guard (window.monk.lock), and the guard checks it
//       with the lock server. Times use the server clock.
// DEMO: no guard = synthetic data from core/monk-demo.js. Nothing is locked, and the screen says so.

const MIN = 60e3;
const SOFT_WAIT_S = 120;
const SOFT_SENTENCE = 'I choose to stop early, and my partner will know.';
const DURATIONS = [25, 50, 90, 120];
const GROW = [15, 30, 60];
const RED_KINDS = new Set(['tamper', 'soft', 'lockout', 'wrong-code', 'silent']);

function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

// The guard link. live = the guard answered the last status request.
function useGuard() {
  const [g, setG] = useState({ live: false, status: null, offset: 0 });
  const take = (status) => setG({ live: true, status, offset: status.serverNow - Date.now() });
  const refresh = useCallback(async () => {
    const r = await window.monk?.lock?.('status').catch(() => null);
    if (r?.ok && r.status) take(r.status);
    else setG((x) => (x.live ? { live: false, status: null, offset: 0 } : x));
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [refresh]);
  const call = useCallback(async (op, args) => {
    const r = (await window.monk?.lock?.(op, args).catch(() => null)) || { ok: false, error: 'The Monk guard is not running' };
    if (r.status) take(r.status);
    return r;
  }, []);
  return { ...g, call };
}

const hm = fmtMinutes;
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function when(ms, now) {
  const d = new Date(ms), n = new Date(now);
  if (d.toDateString() === n.toDateString()) return clock(ms);
  const y = new Date(now - 864e5);
  return d.toDateString() === y.toDateString() ? `Yesterday ${clock(ms)}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${clock(ms)}`;
}

// ---------- the dial ----------
// Remaining time is the arc. The part bought with "Make it longer" is lighter, so you see the lock grew.
function Dial({ total, left, added, preview = false }) {
  const size = 380, c = size / 2, r = 150, C = 2 * Math.PI * r;
  const leftFrac = Math.max(0, Math.min(1, left / total));
  const addedFrac = Math.min(leftFrac, added / total);
  const baseLen = (leftFrac - addedFrac) * C;
  const addLen = addedFrac * C;
  const ticks = 72;
  const lit = Math.ceil(leftFrac * ticks);
  return (
    <svg className={`dial ${preview ? 'is-preview' : ''}`} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <defs>
        <linearGradient id="dial-violet" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c4b5ff" />
          <stop offset=".45" stopColor="#8b6cff" />
          <stop offset="1" stopColor="#5b3df5" />
        </linearGradient>
        <pattern id="dial-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(135)">
          <rect width="6" height="6" fill="#b5a3ff" />
          <rect width="2.4" height="6" fill="#e2dbff" />
        </pattern>
      </defs>
      {Array.from({ length: ticks }, (_, i) => {
        const a = (i / ticks) * 2 * Math.PI - Math.PI / 2;
        const long = i % 6 === 0;
        const r1 = 176, r2 = long ? 166 : 170;
        return (
          <line
            key={i}
            x1={c + r1 * Math.cos(a)} y1={c + r1 * Math.sin(a)} x2={c + r2 * Math.cos(a)} y2={c + r2 * Math.sin(a)}
            className={i < lit ? 'tick is-lit' : 'tick'}
            strokeWidth={long ? 2.4 : 1.6}
          />
        );
      })}
      <circle cx={c} cy={c} r={r} className="dial-track" />
      {/* rotate so the arc starts at 12 o'clock and runs clockwise */}
      <g transform={`rotate(-90 ${c} ${c})`}>
        <circle cx={c} cy={c} r={r} className="dial-arc" stroke="url(#dial-violet)" strokeDasharray={`${baseLen} ${C}`} />
        {addLen > 0 && (
          <circle
            cx={c} cy={c} r={r} className="dial-arc is-added" stroke="url(#dial-hatch)"
            strokeDasharray={`${addLen} ${C}`} strokeDashoffset={-baseLen}
          />
        )}
      </g>
    </svg>
  );
}

function Countdown({ ms, noSeconds = false }) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (
    <span className="lk-count" role="timer" aria-label={`${h ? `${h} hours ` : ''}${m} minutes ${sec} seconds left`}>
      {h > 0 && <>{h}<small>h</small> </>}{(m > 0 || !h) && <>{h > 0 ? String(m).padStart(2, '0') : m}<small>m</small></>}{!noSeconds && <> <span className="lk-sec">{String(sec).padStart(2, '0')}<small>s</small></span></>}
    </span>
  );
}

function Chips({ icon: Icon, label, items, onRemove }) {
  return (
    <div className="lk-group">
      <span className="lk-group-label"><Icon size={15} /> {label}</span>
      <div className="lk-chips">
        {items.length ? items.map((x) => (
          <span key={x} className="lk-chip">
            {x}
            {onRemove && <button className="lk-chip-x" onClick={() => onRemove(x)} aria-label={`Remove ${x}`}><X size={12} /></button>}
          </span>
        )) : <span className="lk-none">Nothing</span>}
      </div>
    </div>
  );
}

function Problem({ msg }) {
  return msg ? <p className="lk-msg" role="alert"><TriangleAlert size={15} /> {msg}</p> : null;
}

// ---------- running session ----------
// api: { grow(m), softBegin(), softCancel(), softEnd(sentence), unlock(code) } -> Promise<{ ok, error }>
function Running({ s, now, api }) {
  const [grow, setGrow] = useState(15);
  const [mode, setMode] = useState(s.softBeganAt ? 'soft' : null); // null | 'soft' | 'code'
  const [err, setErr] = useState(null);
  const total = s.endsAt - s.startedAt;
  const left = s.endsAt - now;

  const doGrow = async () => {
    setErr(null);
    const r = await api.grow(grow);
    if (!r.ok) setErr(r.error);
  };
  const openSoft = async () => {
    setErr(null);
    const r = await api.softBegin();
    if (r.ok) setMode('soft');
    else setErr(r.error);
  };
  const closeSoft = async () => {
    setMode(null);
    await api.softCancel();
  };

  return (
    <div className="lk-hero-body">
      <div className="lk-dial-wrap">
        <Dial total={total} left={left} added={s.addedMin * MIN} />
        <div className="lk-dial-center">
          <Countdown ms={left} />
          <span className="lk-dial-sub">left · ends {clock(s.endsAt)}</span>
          <span className="lk-dial-server"><Clock3 size={13} /> by the server clock</span>
        </div>
      </div>

      <div className="lk-side">
        <div className="lk-title-block">
          <h2 className="lk-title">{s.title}</h2>
          <p className="lk-meta">
            Started {clock(s.startedAt)} · planned {hm(s.plannedMin)}
            {s.addedMin > 0 && <span className="lk-added"><Plus size={12} strokeWidth={3} />{s.addedMin} min added</span>}
          </p>
        </div>

        <div className="lk-blocked">
          <Chips icon={Globe} label="Sites" items={s.sites || []} />
          <Chips icon={Hash} label="Topics" items={s.topics || []} />
          <Chips icon={AppWindow} label="Apps" items={s.apps || []} />
        </div>

        {mode === null && (
          <div className="lk-actions">
            <div className="lk-grow">
              <div className="seg" role="radiogroup" aria-label="How much longer">
                {GROW.map((g) => (
                  <button key={g} role="radio" aria-checked={grow === g} className={`seg-btn ${grow === g ? 'is-on' : ''}`} onClick={() => setGrow(g)}>
                    +{g < 60 ? `${g}m` : '1h'}
                  </button>
                ))}
              </div>
              <button className="btn-violet" onClick={doGrow}><Lock size={16} /> Make it longer</button>
            </div>
            <div className="lk-exits">
              <button className="btn-ghost" onClick={openSoft}><Hourglass size={16} /> End early</button>
              <button className="lk-link" onClick={() => { setErr(null); setMode('code'); }}><KeyRound size={15} /> I have a code from my partner</button>
            </div>
            <Problem msg={err} />
            <p className="lk-rule">A lock can only grow. It never gets shorter, not even here.</p>
          </div>
        )}
        {mode === 'soft' && <SoftEnd beganAt={s.softBeganAt} now={now} onCancel={closeSoft} onDone={api.softEnd} />}
        {mode === 'code' && <CodeEntry onCancel={() => setMode(null)} onUnlock={api.unlock} />}
      </div>
    </div>
  );
}

// beganAt and now are server time (live) or PC time (demo). The server decides; this only shows the wait.
function SoftEnd({ beganAt, now, onCancel, onDone }) {
  const [opened] = useState(now);
  const startAt = beganAt || opened;
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const waited = Math.max(0, Math.min(SOFT_WAIT_S, (now - startAt) / 1000));
  const waitLeft = Math.ceil(SOFT_WAIT_S - waited);
  const match = typed.trim().replace(/\s+/g, ' ').toLowerCase() === SOFT_SENTENCE.toLowerCase();
  const ready = waitLeft <= 0 && match && !busy;
  const finish = async () => {
    setBusy(true);
    setErr(null);
    const r = await onDone(typed);
    setBusy(false);
    if (!r.ok) setErr(r.error);
  };
  return (
    <div className="lk-step" role="group" aria-label="End early">
      <div className="lk-step-head">
        <h3>End early?</h3>
        <button className="round-btn" onClick={onCancel} aria-label="Keep the lock"><X size={16} /></button>
      </div>
      <p className="lk-step-text">Wait 2 minutes, then type the sentence. Your partner gets an email that you ended early.</p>
      <div className="lk-wait" aria-label={`${waitLeft} seconds to wait`}>
        <div className="lk-wait-bar"><span style={{ transform: `scaleX(${waited / SOFT_WAIT_S})` }} /></div>
        <span className="lk-wait-num">{waitLeft > 0 ? `${Math.floor(waitLeft / 60)}:${String(waitLeft % 60).padStart(2, '0')}` : 'Done'}</span>
      </div>
      <label className="lk-type">
        <span className="lk-type-target">{SOFT_SENTENCE}</span>
        <input
          className="lk-input" value={typed} onChange={(e) => setTyped(e.target.value)} onPaste={(e) => e.preventDefault()}
          onDrop={(e) => e.preventDefault()} placeholder="Type it here" spellCheck={false} autoComplete="off"
        />
      </label>
      <div className="lk-step-actions">
        <button className="btn-violet" onClick={onCancel}><Lock size={16} /> Keep the lock</button>
        <button className="btn-ghost" disabled={!ready} onClick={finish}><Mail size={16} /> End and tell my partner</button>
      </div>
      <Problem msg={err} />
    </div>
  );
}

function CodeEntry({ onCancel, onUnlock }) {
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const clean = code.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8);
  const shown = clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
  const go = async () => {
    setBusy(true);
    const r = await onUnlock(shown);
    setBusy(false);
    if (!r.ok) setMsg(r.error);
  };
  return (
    <div className="lk-step" role="group" aria-label="Enter your partner's code">
      <div className="lk-step-head">
        <h3>Your partner's code</h3>
        <button className="round-btn" onClick={onCancel} aria-label="Close"><X size={16} /></button>
      </div>
      <p className="lk-step-text">Only your partner has it. Monk never shows a code. After you use it, it is gone and the next lock gets a new one.</p>
      <div className="lk-code-row">
        <input
          className="lk-input lk-code" value={shown} onChange={(e) => { setCode(e.target.value); setMsg(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && clean.length === 8 && !busy) go(); }}
          placeholder="XXXX-XXXX" maxLength={9} spellCheck={false} autoComplete="off" aria-label="Unlock code"
        />
        <button className="btn-violet" disabled={clean.length < 8 || busy} onClick={go}>
          <KeyRound size={16} /> Unlock
        </button>
      </div>
      <Problem msg={msg} />
      <p className="lk-fine">5 wrong tries = 1 hour wait, and your partner gets an email.</p>
    </div>
  );
}

// ---------- start a session ----------
function Composer({ onStart }) {
  const [title, setTitle] = useState('');
  const [mins, setMins] = useState(50);
  const [own, setOwn] = useState(''); // your own time, as typed
  const [ownErr, setOwnErr] = useState(null);
  const [sites, setSites] = useState(['youtube.com', 'x.com', 'reddit.com']);
  const [topics, setTopics] = useState(['football']);
  const [apps, setApps] = useState([]);
  const [topic, setTopic] = useState('');
  const [site, setSite] = useState('');
  const [siteErr, setSiteErr] = useState(null);
  const [app, setApp] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const toggleSite = (x) => setSites((s) => (s.includes(x) ? s.filter((y) => y !== x) : [...s, x]));
  // Your own site: a whole site ("my-blog.com") or a part of one ("youtube.com/shorts").
  const addSite = () => {
    if (!site.trim()) return;
    const parsed = parseSite(site);
    if (!parsed) { setSiteErr('That is not a site. Try youtube.com/shorts or example.com.'); return; }
    const key = siteKey(parsed);
    if (!sites.includes(key)) setSites((x) => [...x, key]);
    setSite('');
    setSiteErr(null);
  };
  const addTopic = () => {
    const t = topic.trim().toLowerCase();
    if (t && !topics.includes(t)) setTopics((x) => [...x, t]);
    setTopic('');
  };
  const addApp = () => {
    let a = app.trim().toLowerCase().replace(/[^a-z0-9._ -]/g, '');
    if (a && !a.endsWith('.exe')) a += '.exe';
    if (a && !apps.includes(a)) setApps((x) => [...x, a]);
    setApp('');
  };
  // Your own time: "55,7", "5", "1:30", "1h 20m". The dial follows while you type.
  const typeOwn = (v) => {
    setOwn(v);
    const m = parseMinutes(v);
    if (m !== null) { setMins(m); setOwnErr(null); }
  };
  const checkOwn = () => {
    if (own.trim() && parseMinutes(own) === null) setOwnErr(`Type a time from ${MIN_MINUTES} min to ${MAX_MINUTES / 60} h. Examples: 5, 55,7, 1:30 or 1h 20m.`);
  };
  // Arrow up/down: 1 min more or less. With Shift: 5 min.
  const stepOwn = (e) => {
    if (e.key === 'Enter') { checkOwn(); return; }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const step = (e.shiftKey ? 5 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
    const next = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(mins) + step));
    setMins(next);
    setOwn(String(next));
    setOwnErr(null);
  };
  const start = async () => {
    if (own.trim() && parseMinutes(own) === null) { checkOwn(); return; }
    setBusy(true);
    setErr(null);
    const r = await onStart({ title: title.trim() || 'Focus', minutes: mins, sites, topics, apps });
    setBusy(false);
    if (!r.ok) setErr(r.error);
  };
  return (
    <div className="lk-hero-body">
      <div className="lk-dial-wrap">
        <Dial total={mins * MIN} left={mins * MIN} added={0} preview />
        <div className="lk-dial-center">
          <Countdown ms={mins * MIN} noSeconds={Number.isInteger(mins)} />
          <span className="lk-dial-sub">ends {clock(Date.now() + mins * MIN)}</span>
        </div>
      </div>
      <div className="lk-side">
        <div className="lk-title-block">
          <h2 className="lk-title">Start a focus lock</h2>
          <p className="lk-meta">Once it starts, it can only get longer.</p>
        </div>
        <input className="lk-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What will you do? e.g. Edit the Monk video" />
        <div className="lk-group">
          <span className="lk-group-label"><Clock3 size={15} /> How long</span>
          <div className="lk-dur">
            <div className="seg" role="radiogroup" aria-label="How long">
              {DURATIONS.map((d) => {
                const on = !own && mins === d;
                return (
                  <button key={d} role="radio" aria-checked={on} className={`seg-btn ${on ? 'is-on' : ''}`} onClick={() => { setMins(d); setOwn(''); setOwnErr(null); }}>
                    {hm(d)}
                  </button>
                );
              })}
            </div>
            <input
              className={`lk-chip-input lk-dur-own ${own && !ownErr && parseMinutes(own) !== null ? 'is-on' : ''}`}
              value={own} onChange={(e) => typeOwn(e.target.value)} onBlur={checkOwn} onKeyDown={stepOwn}
              placeholder="Own time, e.g. 55,7" aria-label="Your own time in minutes, e.g. 55,7 or 1:30" inputMode="decimal"
            />
          </div>
          {ownErr && <p className="lk-hint is-bad">{ownErr}</p>}
        </div>
        <div className="lk-group">
          <span className="lk-group-label"><Globe size={15} /> Sites</span>
          <div className="lk-chips">
            {SITE_PRESETS.map((x) => (
              <button key={x} className={`lk-chip is-toggle ${sites.includes(x) ? 'is-on' : ''}`} aria-pressed={sites.includes(x)} onClick={() => toggleSite(x)}>{x}</button>
            ))}
            {sites.filter((x) => !SITE_PRESETS.includes(x)).map((x) => (
              <span key={x} className="lk-chip is-own">{x}<button className="lk-chip-x" onClick={() => toggleSite(x)} aria-label={`Remove ${x}`}><X size={12} /></button></span>
            ))}
            <input
              className="lk-chip-input is-wide" value={site} onChange={(e) => { setSite(e.target.value); setSiteErr(null); }}
              placeholder="Add a site, e.g. youtube.com/shorts" aria-label="Add a site"
              onKeyDown={(e) => { if (e.key === 'Enter') addSite(); }} onBlur={addSite}
            />
          </div>
          {siteErr && <p className="lk-hint is-bad">{siteErr}</p>}
        </div>
        <div className="lk-group">
          <span className="lk-group-label"><Hash size={15} /> Topics</span>
          <div className="lk-chips">
            {topics.map((x) => (
              <span key={x} className="lk-chip">{x}<button className="lk-chip-x" onClick={() => setTopics((t) => t.filter((y) => y !== x))} aria-label={`Remove ${x}`}><X size={12} /></button></span>
            ))}
            <input
              className="lk-chip-input" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Add a topic"
              onKeyDown={(e) => { if (e.key === 'Enter') addTopic(); }} aria-label="Add a topic"
            />
            {YT_CATEGORIES.filter((c) => !topics.includes(c)).map((c) => (
              <button key={c} className="lk-chip is-suggest" onClick={() => setTopics((t) => [...t, c])} title={`Block YouTube videos in the ${c} category`}>+ {c}</button>
            ))}
          </div>
          <p className="lk-hint">Topics block pages about them. On YouTube they block only the videos about them or in that category. The rest of YouTube stays open.</p>
        </div>
        <div className="lk-group">
          <span className="lk-group-label"><AppWindow size={15} /> Apps</span>
          <div className="lk-chips">
            {apps.map((x) => (
              <span key={x} className="lk-chip">{x}<button className="lk-chip-x" onClick={() => setApps((t) => t.filter((y) => y !== x))} aria-label={`Remove ${x}`}><X size={12} /></button></span>
            ))}
            <input
              className="lk-chip-input" value={app} onChange={(e) => setApp(e.target.value)} placeholder="Add an app, e.g. steam"
              onKeyDown={(e) => { if (e.key === 'Enter') addApp(); }} aria-label="Add an app"
            />
          </div>
        </div>
        <div className="lk-actions">
          <button className="btn-violet lk-start" disabled={busy} onClick={start}>
            <Play size={16} fill="currentColor" /> Lock in for {hm(mins)}
          </button>
          <Problem msg={err} />
        </div>
      </div>
    </div>
  );
}

// ---------- side cards ----------
function Walls({ walls }) {
  const on = walls.filter((w) => w.status === 'on').length;
  return (
    <section className="ov-card lk-walls" aria-label="Porn shield">
      <div className="card-head">
        <h3 className="card-title">Porn shield · always on</h3>
        <span className="card-meta">{on} of {walls.length} walls up</span>
      </div>
      <ol className="lk-wall-list">
        {walls.map((w) => (
          <li key={w.id} className={`lk-wall is-${w.status}`}>
            <span className="lk-pip" aria-hidden="true" />
            <span className="lk-wall-text">
              <b>{w.name}</b>
              <span>{w.what}</span>
            </span>
            <span className="lk-wall-state">{w.label || (w.status === 'on' ? 'Up' : w.status === 'off' ? 'Down' : 'Last step')}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function LockLog({ log, now }) {
  return (
    <section className="ov-card lk-log" aria-label="Lock log">
      <div className="card-head">
        <h3 className="card-title">Lock log</h3>
        <span className="card-meta">Your partner sees the red ones</span>
      </div>
      <ul className="lk-log-list">
        {log.length ? log.map((e, i) => (
          <li key={i} className={`lk-log-row is-${RED_KINDS.has(e.kind) ? 'tamper' : e.kind}`}>
            <span className="lk-log-time">{when(e.at, now)}</span>
            <span className="lk-log-text">{e.text}</span>
            {e.told && <span className="lk-told"><Mail size={12} /> told</span>}
          </li>
        )) : <li className="lk-log-row"><span className="lk-log-text">Nothing yet.</span></li>}
      </ul>
    </section>
  );
}

// live walls from the guard status
function liveWalls(status) {
  const w = status.walls || {};
  return WALLS.map((x) => {
    if (x.id === 'account') return { ...x, status: 'pending' };
    const up = !!w[x.id];
    if (x.id === 'ext' && !up && status.browsers) {
      const open = [status.browsers.chrome && 'Chrome', status.browsers.edge && 'Edge'].filter(Boolean);
      // no browser open: nothing to guard yet, and a browser without the shield gets closed
      if (!open.length) return { ...x, status: 'on', label: 'Ready', what: 'No browser open. Starts with Chrome.' };
      return { ...x, status: 'off', what: `${open.join(' and ')} open without the shield. Closed after 60 s.` };
    }
    const label = x.id === 'guard' && status.mode === 'dry-run' ? 'Dry run' : null;
    return { ...x, status: up ? 'on' : 'off', label };
  });
}

// ---------- page ----------
export default function LockPage() {
  const tick = useNow(1000);
  const guard = useGuard();
  const live = guard.live;
  const now = live ? tick + guard.offset : tick; // server clock when live

  // demo state (used only when no guard runs)
  const [demo, setDemo] = useState(() => {
    const st = demoLock();
    return window.location.hash === '#lock-idle' ? { ...st, session: null } : st;
  });
  const demoLog = (text, kind, told) => setDemo((st) => ({ ...st, log: [{ at: Date.now(), kind, text, told }, ...st.log] }));
  const ok = { ok: true };
  const demoApi = {
    grow: async (m) => {
      setDemo((st) => ({ ...st, session: { ...st.session, addedMin: st.session.addedMin + m, endsAt: st.session.endsAt + m * MIN } }));
      demoLog(`Made it ${m < 60 ? `${m} min` : '1 hour'} longer`, 'grow');
      return ok;
    },
    softBegin: async () => ok,
    softCancel: async () => ok,
    softEnd: async () => { setDemo((st) => ({ ...st, session: null })); demoLog('Ended early (soft end)', 'soft', true); return ok; },
    unlock: async () => ({ ok: false, error: 'Demo: the Monk guard is not running, so no code can be checked.' }),
    start: async ({ title, minutes, sites, topics, apps }) => {
      setDemo((st) => ({ ...st, session: { title, startedAt: Date.now(), plannedMin: minutes, addedMin: 0, endsAt: Date.now() + minutes * MIN, sites, topics, apps } }));
      demoLog(`Focus started, ${minutes} min`, 'start');
      return ok;
    },
  };
  const liveApi = {
    grow: (minutes) => guard.call('extend', { minutes }),
    softBegin: () => guard.call('softBegin'),
    softCancel: () => guard.call('softCancel'),
    softEnd: (sentence) => guard.call('softEnd', { sentence }),
    unlock: (code) => guard.call('unlock', { code }),
    start: (args) => guard.call('start', args),
  };
  const api = live ? liveApi : demoApi;

  const s = live ? guard.status.lock : demo.session;
  const running = !!(s && s.endsAt > now);
  const walls = live ? liveWalls(guard.status) : WALLS;
  const log = live
    ? (guard.status.events || []).map((e) => ({ at: e.at, kind: e.kind, text: e.detail, told: e.told }))
    : demo.log;

  const heading = useMemo(() => (running ? `Locked in until ${clock(s.endsAt)}` : 'Nothing locked but the shield'), [running, s]);
  const devNote = live
    ? `Live · guard in ${guard.status.mode === 'dry-run' ? 'dry run' : 'enforce mode'}${guard.status.devEscape ? ' · dev escape key on' : ''}${guard.status.online ? '' : ' · server offline, last state kept'}`
    : 'Demo data · the Monk guard is not running · nothing is locked for real';

  return (
    <div className="page lk-page">
      <div className="lk-inner">
        <header className="ov-head">
          <div>
            <h1 className="ov-title">{heading}</h1>
            <p className="ov-sub">{live ? `Porn shield: ${walls.filter((w) => w.status === 'on').length} of ${walls.length} walls up` : 'Porn shield on'} · {running ? 'focus lock running' : 'no focus lock'}</p>
          </div>
          <p className="lk-dev" role="note"><span className="lk-dev-dot" /> {devNote}</p>
        </header>
        <div className="lk-grid">
          <section className={`ov-card lk-hero ${running ? 'is-running' : ''}`} aria-label={running ? 'Focus lock' : 'Start a focus lock'}>
            {running
              ? <Running key={s.id || s.startedAt} s={s} now={now} api={api} />
              : <Composer onStart={api.start} />}
          </section>
          <Walls walls={walls} />
          <LockLog log={log} now={now} />
        </div>
      </div>
    </div>
  );
}
