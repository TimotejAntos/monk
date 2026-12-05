import React, { useEffect, useMemo, useState } from 'react';
import { Sparkles, RefreshCw, Check, ArrowUpRight, Sunrise, Target, Ban, Coffee, Briefcase } from 'lucide-react';
import { BigDuration } from './Overview.jsx';
import { CATEGORIES, categoryOf } from '../../../core/categories.js';
import { dayTitle, duration, clock } from '../format.js';
import { getReport, listReports, makeReport, onReports } from '../api.js';
import ScoreBars from './ScoreBars.jsx';

const startOf = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

// Same rule as the shared score gauge (ScoreBars): violet from 50 up, coral below.
function scoreTone(s) {
  return s >= 50 ? 'var(--accent-2)' : 'var(--coral)';
}

function CategoryBar({ totals }) {
  const entries = Object.entries(totals || {}).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, ms]) => s + ms, 0) || 1;
  return (
    <div className="rep-bar-wrap">
      <div className="rep-bar">
        {entries.map(([k, ms]) => (
          <span key={k} className={k === 'focus' ? 'is-focusfill' : ''} style={{ flexGrow: ms / total, background: (CATEGORIES[k] || CATEGORIES.miscellaneous).color }} title={`${categoryOf(k).label} ${duration(ms)}`} />
        ))}
      </div>
      <ul className="legend">
        {entries.map(([k, ms]) => (
          <li key={k}><span className="swatch" style={{ background: (CATEGORIES[k] || CATEGORIES.miscellaneous).color }} />{categoryOf(k).label}<span className="legend-ms">{duration(ms)}</span></li>
        ))}
      </ul>
    </div>
  );
}

export function ReportView({ entry, busy, error, onMake }) {
  if (!entry) return null;
  const { report: r, numbers: n } = entry;
  return (
    <article className="report" key={entry.createdAt}>
      <header className="rep-head">
        <div className="rep-head-text">
          <h2 className="rep-headline">{r.headline}</h2>
          <p className="rep-date">{dayTitle(new Date(entry.day))}{n.first ? ` · ${clock(n.first)} – ${clock(n.last)}` : ''}</p>

        </div>
        <ScoreBars score={r.score} label="focus score" size="m" />
      </header>

      <div className="day-stats">
        <div className="ds-card"><span className="ds-label"><Briefcase size={15} /> Work day</span><BigDuration ms={n.work} className="ds-value" /><span className="ds-foot">{n.first ? `${clock(n.first)} – ${clock(n.last)}` : ''}</span></div>
        <div className="ds-card"><span className="ds-label"><Target size={15} /> Focused</span><BigDuration ms={n.focused} className="ds-value" /><span className="ds-foot">{n.focusCount} focus {n.focusCount === 1 ? 'session' : 'sessions'}</span></div>
        <div className="ds-card"><span className="ds-label"><Ban size={15} /> Distracted</span><BigDuration ms={n.distracted} className="ds-value" /><span className="ds-foot">{n.caught} caught by the pop-up</span></div>
        <div className="ds-card"><span className="ds-label"><Coffee size={15} /> Break</span><BigDuration ms={n.rest} className="ds-value" /><span className="ds-foot">{duration(n.idle)} idle</span></div>
      </div>

      <section className="day-strip"><CategoryBar totals={n.totals} /></section>

      <p className="rep-summary">{r.summary}</p>

      <section className="rep-card rep-body">
        <div className="rep-cell">
          <h3><Target size={16} className="ic-focus" /> Focus <span className="rep-card-meta">{n.focusCount} {n.focusCount === 1 ? 'session' : 'sessions'}</span></h3>
          <p>{r.focus}</p>
        </div>
        <div className="rep-cell">
          <h3><Ban size={16} className="ic-bad" /> Distractions <span className="rep-card-meta">{n.caught} caught</span></h3>
          <p>{r.distractions}</p>
        </div>
        <div className="rep-cell">
          <h3><Check size={16} className="ic-ok" /> What went well</h3>
          <ul className="rep-list">{r.wins.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
        <div className="rep-cell">
          <h3><ArrowUpRight size={16} className="ic-up" /> Do better</h3>
          <ul className="rep-list">{r.improve.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      </section>

      <section className="rep-tomorrow">
        <Sunrise size={20} />
        <p><strong>For tomorrow:</strong> {r.tomorrow}</p>
      </section>

      <footer className="rep-foot">
        <span className="meta-item">{entry.model === 'offline' ? 'Offline report, not AI' : entry.model}</span>
        {entry.costUsd > 0 && <span className="meta-item">${entry.costUsd.toFixed(4)}</span>}
        <span className="meta-item">Written {new Date(entry.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
        <button className="pill-ghost" onClick={onMake} disabled={busy}><RefreshCw size={14} className={busy ? 'spin' : ''} /> {busy ? 'Writing…' : 'Write it again'}</button>
      </footer>
      {error && <p className="log-error">{error}</p>}
    </article>
  );
}

export default function ReportsPage({ day, demo, focusDay, composedFor, onClearFocus }) {
  const [list, setList] = useState([]);
  const [selected, setSelected] = useState(() => startOf(focusDay ?? Date.now()));
  const [entry, setEntry] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => { if (focusDay != null) { setSelected(startOf(focusDay)); onClearFocus?.(); } }, [focusDay, onClearFocus]);

  useEffect(() => {
    const load = () => listReports(demo).then(setList);
    load();
    return onReports(load);
  }, [demo]);

  useEffect(() => {
    let alive = true;
    setError(null);
    getReport(new Date(selected), demo).then((r) => alive && setEntry(r));
    return () => { alive = false; };
  }, [selected, demo, list]);

  const today = startOf(Date.now());
  const days = useMemo(() => {
    const set = new Map(list.map((r) => [r.day, r]));
    if (!set.has(today)) set.set(today, null);
    if (!set.has(selected)) set.set(selected, null);
    return [...set.entries()].sort((a, b) => b[0] - a[0]);
  }, [list, today, selected]);

  async function make() {
    setBusy(true);
    setError(null);
    try {
      const r = await makeReport(new Date(selected), demo, composedFor?.(selected) || {});
      setEntry(r);
      setList(await listReports(demo));
    } catch (err) {
      setError((err.message || String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page page-split">
      <aside className="rep-history" aria-label="Report history">
        <p className="rep-history-h">Daily reports{demo ? ' · demo' : ''}</p>
        <ul>
          {days.map(([d, r]) => (
            <li key={d}>
              <button className={`hist-item ${selected === d ? 'is-on' : ''}`} onClick={() => setSelected(d)}>
                <span className="hist-top">
                  <span className="hist-date">{d === today ? 'Today' : new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                  {r ? <span className="hist-score" style={{ color: scoreTone(r.report.score) }}>{r.report.score}</span> : <span className="hist-none">No report</span>}
                </span>
                {r && <span className="hist-headline">{r.report.headline}</span>}
                {r && <span className="hist-meta">{duration(r.numbers.work)} work · {duration(r.numbers.focused)} focused</span>}
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <div className="rep-main">
        {entry ? (
          <ReportView entry={entry} busy={busy} error={error} onMake={make} />
        ) : (
          <div className="rep-empty">
            <Sparkles size={28} />
            <h2 className="rep-headline">{selected === today ? 'Today has no report yet' : `No report for ${dayTitle(new Date(selected))}`}</h2>
            <p className="pref-note">The AI reads your day (work, focus sessions, distractions, breaks) and writes how it went and what to do better. One call, about a tenth of a cent.</p>
            <button className="ask-btn rep-make" onClick={make} disabled={busy}>
              {busy ? <RefreshCw size={20} className="spin" /> : <Sparkles size={20} />}
              {busy ? 'Writing your report…' : 'Write the report'}
            </button>
            {error && <p className="log-error">{error}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
