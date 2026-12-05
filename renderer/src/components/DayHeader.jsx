import React, { useMemo } from 'react';
import { ScrollText, ChevronLeft, ChevronRight, Briefcase, Target, Ban, Coffee } from 'lucide-react';
import { BigDuration } from './Overview.jsx';
import { CATEGORIES, categoryOf } from '../../../core/categories.js';
import { totalsByCategory } from '../../../core/blocks.js';
import { dayTitle, duration, clock } from '../format.js';

// events here are the composed day: tracked notes with focus sessions, breaks and logged blocks applied.
export default function DayHeader({ day, events, blocks, sessions, onJump, onReport, onDay }) {
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const isToday = day.getTime() === t0.getTime();
  const shift = (n) => { const d = new Date(day); d.setDate(d.getDate() + n); onDay(d); };
  const stats = useMemo(() => {
    const totals = totalsByCategory(events);
    let workday = 0, focused = 0, distracted = 0, rest = 0, idle = 0;
    for (const [k, ms] of Object.entries(totals)) {
      workday += ms;
      const f = categoryOf(k).focus;
      if (f === 'focused') focused += ms;
      if (f === 'distracted') distracted += ms;
      if (f === 'break') rest += ms;
    }
    for (const e of events) if (e.idle) idle += e.endedAt - e.startedAt;
    const legend = Object.entries(totals).sort((a, b) => b[1] - a[1]);
    return { workday, focused, distracted, rest, idle, legend };
  }, [events]);

  const focusCount = sessions.filter((s) => s.kind === 'focus').length;

  const span = useMemo(() => {
    if (!events.length) return null;
    const from = Math.min(...events.map((e) => e.startedAt));
    const to = Math.max(...events.map((e) => e.endedAt));
    return { from, to };
  }, [events]);

  return (
    <section className="dayhead">
      <div className="dayhead-row">
        <div className="day-title-row">
          {onDay && (
            <div className="daynav">
              <button className="icon-btn" onClick={() => shift(-1)} aria-label="Previous day"><ChevronLeft size={18} /></button>
              <button className="icon-btn" onClick={() => shift(1)} aria-label="Next day" disabled={isToday}><ChevronRight size={18} /></button>
            </div>
          )}
          <h1 className="day-title">{dayTitle(day)}</h1>
          {onDay && !isToday && <button className="pill-ghost" onClick={() => onDay(new Date())}>Back to today</button>}
          {span && onReport && (
            <button className="btn-ghost pill-report" onClick={onReport} title="See or write the daily report for this day">
              <ScrollText size={15} /> Daily report
            </button>
          )}
        </div>
      </div>

      {span ? (
        <>
          <div className="day-stats">
            <div className="ds-card">
              <span className="ds-label"><Briefcase size={15} /> Work day</span>
              <BigDuration ms={stats.workday} className="ds-value" />
              <span className="ds-foot">{clock(span.from)} – {clock(span.to)}</span>
            </div>
            <div className="ds-card">
              <span className="ds-label"><Target size={15} /> Focused</span>
              <BigDuration ms={stats.focused} className="ds-value t-focus" />
              <span className="ds-foot">{focusCount ? `${focusCount} focus ${focusCount === 1 ? 'session' : 'sessions'}` : 'No focus session yet'}</span>
            </div>
            <div className="ds-card">
              <span className="ds-label"><Ban size={15} /> Distracted</span>
              <BigDuration ms={stats.distracted} className="ds-value t-distract" />
              <span className="ds-foot">{stats.workday ? Math.round((stats.distracted / stats.workday) * 100) : 0}% of the work day</span>
            </div>
            <div className="ds-card">
              <span className="ds-label"><Coffee size={15} /> Break and idle</span>
              <BigDuration ms={stats.rest + stats.idle} className="ds-value t-break" />
              <span className="ds-foot">{duration(stats.rest)} break · {duration(stats.idle)} idle</span>
            </div>
          </div>
          <div className="day-strip">
          <div className="ribbon" role="img" aria-label="The whole day in one bar">
            {blocks.map((b) => (
              <button
                key={b.id}
                className={`ribbon-seg ${b.category === 'focus' ? 'is-focusfill' : ''}`}
                style={{
                  left: `${((b.startedAt - span.from) / (span.to - span.from)) * 100}%`,
                  width: `${Math.max(0.25, ((b.endedAt - b.startedAt) / (span.to - span.from)) * 100)}%`,
                  background: categoryOf(b.category).color,
                }}
                onClick={() => onJump(b.startedAt)}
                title={`${categoryOf(b.category).label}${b.title ? ` · ${b.title}` : ''} · ${clock(b.startedAt)}–${clock(b.endedAt)}`}
                tabIndex={-1}
              />
            ))}
            <span className="ribbon-tick is-start">{clock(span.from)}</span>
            <span className="ribbon-tick is-end">{clock(span.to)}</span>
          </div>
          <ul className="legend">
            {stats.legend.map(([k, ms]) => (
              <li key={k}>
                <span className="swatch" style={{ background: (CATEGORIES[k] || CATEGORIES.miscellaneous).color }} />
                {categoryOf(k).label}
                <span className="legend-ms">{duration(ms)}</span>
              </li>
            ))}
          </ul>
          </div>
        </>
      ) : (
        <p className="empty-line">No notes yet today. Monk writes one as soon as you switch windows, or press Demo day to fill a synthetic workday.</p>
      )}
    </section>
  );
}
