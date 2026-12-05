import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight, Briefcase, Target, Ban, Lightbulb, Sparkles, CalendarDays, ScrollText, TrendingUp, TrendingDown,
} from 'lucide-react';
import { PeakChart } from './ui/peak-chart';
import { CATEGORIES, categoryOf } from '../../../core/categories.js';
import { bestFocusWindow } from '../../../core/stats.js';
import { duration } from '../format.js';
import ScoreBars from './ScoreBars.jsx';

const FOCUS_GOAL_H = 6; // the white bar on the insight card
const ACCENT = '#8b6cff';
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const wd = (ms) => (new Date(ms).getDay() + 6) % 7; // Mon = 0
const hrs = (ms) => ms / 3600e3;

function useWidth() {
  const ref = useRef(null);
  const [size, setSize] = useState([0, 0]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = (w, h) => setSize((p) => (p[0] === w && p[1] === h ? p : [w, h]));
    const ro = new ResizeObserver(([e]) => set(Math.round(e.contentRect.width), Math.round(e.contentRect.height)));
    ro.observe(el);
    const r = el.getBoundingClientRect();
    set(Math.round(r.width), Math.round(r.height));
    return () => ro.disconnect();
  }, []);
  return [ref, size[0], size[1]];
}

// Big numbers in the reference's way: figures large, units small. 9 h 27 min → 9h 27m
export function BigDuration({ ms, className = '' }) {
  const m = Math.round(ms / 60000);
  const h = Math.floor(m / 60), r = m % 60;
  return (
    <span className={`bigdur ${className}`} aria-label={h ? `${h} hours ${r} minutes` : `${r} minutes`}>
      {h > 0 && <>{h}<small>h</small></>}
      {(r > 0 || !h) && <>{h > 0 && ' '}{r}<small>m</small></>}
    </span>
  );
}

// "+12%" against your average of the active days in the last 4 weeks. For distraction, lower is good.
function Trend({ now, avg, lowerIsGood = false }) {
  if (!avg) return <span className="trend is-flat">new</span>;
  const pct = Math.round(((now - avg) / avg) * 100);
  const up = pct >= 0;
  const good = lowerIsGood ? !up : up;
  return (
    <span className={`trend ${good ? 'is-good' : 'is-bad'}`}>
      {up ? <TrendingUp size={13} strokeWidth={2.6} /> : <TrendingDown size={13} strokeWidth={2.6} />}
      {up ? '+' : ''}{pct}%
    </span>
  );
}

function Kpi({ icon: Icon, label, value, trend, onOpen, openLabel }) {
  return (
    <section className="ov-card kpi">
      <header className="kpi-head">
        <span className="kpi-label"><Icon size={16} />{label}</span>
        <button className="round-btn" onClick={onOpen} aria-label={openLabel} title={openLabel}><ArrowUpRight size={16} /></button>
      </header>
      <div className="kpi-body">
        <span className="kpi-value">{value}</span>
        {trend}
      </div>
      <p className="kpi-foot">vs your 4-week average</p>
    </section>
  );
}

/* ---------- today, hour by hour: a glowing line with a glass capsule tooltip ---------- */
function smoothPath(pts) {
  if (pts.length < 2) return '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[Math.max(0, i - 1)], [x1, y1] = pts[i], [x2, y2] = pts[i + 1], [x3, y3] = pts[Math.min(pts.length - 1, i + 2)];
    const t = 0.18;
    const c1x = x1 + (x2 - x0) * t, c1y = y1 + (y2 - y0) * t;
    const c2x = x2 - (x3 - x1) * t, c2y = y2 - (y3 - y1) * t;
    d += ` C${c1x},${Math.min(c1y, Math.max(y1, y2) + 0)} ${c2x},${c2y} ${x2},${y2}`;
  }
  return d;
}

function HourChart({ today }) {
  const [ref, w, ph] = useWidth();
  const h = Math.max(220, ph);
  const pad = { l: 44, r: 16, t: 26, b: 34 };
  const nowH = new Date().getHours();
  const active = today.workByHour.map((ms, i) => (ms > 0 ? i : null)).filter((x) => x != null);
  const from = Math.min(8, active.length ? active[0] : 8);
  const to = Math.max(18, active.length ? active[active.length - 1] + 1 : 18, Math.min(23, nowH + 1));
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const vals = hours.map((hh) => Math.round(today.focusByHour[hh] / 60000));
  const peak = vals.indexOf(Math.max(...vals));
  const [hover, setHover] = useState(null);
  const sel = hover ?? (vals[peak] > 0 ? peak : null);

  const iw = Math.max(10, w - pad.l - pad.r), ih = h - pad.t - pad.b;
  const x = (i) => pad.l + (i / Math.max(1, hours.length - 1)) * iw;
  const y = (v) => pad.t + (1 - v / 60) * ih;
  const pts = vals.map((v, i) => [x(i), y(v)]);
  const line = smoothPath(pts);
  const area = line && `${line} L${x(hours.length - 1)},${pad.t + ih} L${x(0)},${pad.t + ih} Z`;

  return (
    <section className="ov-card hourchart">
      <header className="card-head">
        <h2 className="card-title">Today, hour by hour</h2>
        <span className="card-meta">Focused minutes per hour</span>
      </header>
      <div className="hc-plot" ref={ref} onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const i = Math.round(((e.clientX - r.left - pad.l) / iw) * (hours.length - 1));
          setHover(Math.max(0, Math.min(hours.length - 1, i)));
        }}>
        {w > 0 && (
          <svg width={w} height={h} role="img" aria-label="Focused minutes for each hour of today">
            <defs>
              <linearGradient id="hc-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={ACCENT} stopOpacity="0.42" />
                <stop offset="0.7" stopColor={ACCENT} stopOpacity="0.06" />
                <stop offset="1" stopColor={ACCENT} stopOpacity="0" />
              </linearGradient>
              <linearGradient id="hc-cap" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#ffffff" stopOpacity="0.22" />
                <stop offset="1" stopColor="#ffffff" stopOpacity="0.02" />
              </linearGradient>
              <filter id="hc-glow" x="-10%" y="-40%" width="120%" height="180%">
                <feGaussianBlur stdDeviation="6" result="b" />
                <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
              </filter>
              <pattern id="hc-grid" width="18" height="18" patternUnits="userSpaceOnUse">
                <rect width="18" height="18" fill="none" stroke="rgba(255,255,255,0.035)" strokeWidth="1" />
              </pattern>
            </defs>
            {[0, 15, 30, 45, 60].map((v) => (
              <g key={v}>
                <text x={pad.l - 12} y={y(v) + 4} className="hc-ylab" textAnchor="end">{v ? `${v}m` : '0'}</text>
              </g>
            ))}
            <rect x={pad.l} y={pad.t} width={iw} height={ih} fill="url(#hc-grid)" />
            {area && <path d={area} fill="url(#hc-fill)" />}
            {line && <path d={line} fill="none" stroke="#b5a3ff" strokeWidth="3" strokeLinecap="round" filter="url(#hc-glow)" className="hc-line" />}
            {sel != null && (
              <g className="hc-sel">
                <rect x={x(sel) - 17} y={pts[sel][1] - 8} width="34" height={pad.t + ih - pts[sel][1] + 8} rx="17" fill="url(#hc-cap)" stroke="rgba(255,255,255,0.14)" />
                <circle cx={x(sel)} cy={pts[sel][1]} r="5" fill="#fff" />
                <g transform={`translate(${Math.min(Math.max(x(sel), pad.l + 30), w - 40)}, ${Math.max(pts[sel][1] - 30, 14)})`}>
                  <rect x="-30" y="-14" width="60" height="26" rx="13" fill="#fff" />
                  <text y="4" textAnchor="middle" className="hc-tip">{vals[sel]} min</text>
                </g>
              </g>
            )}
            {hours.map((hh, i) => (
              <g key={hh}>
                {i === sel && <rect x={x(i) - 14} y={h - 24} width="28" height="20" rx="6" fill="none" stroke="rgba(255,255,255,0.35)" />}
                <text x={x(i)} y={h - 10} textAnchor="middle" className={`hc-xlab ${i === sel ? 'is-on' : ''}`}>{hh}</text>
              </g>
            ))}
          </svg>
        )}
      </div>
    </section>
  );
}

/* ---------- when you focus: weekday × 2-hour heatmap over the last 4 weeks ---------- */
const SLOTS = [6, 8, 10, 12, 14, 16, 18, 20];
function Heatmap({ days }) {
  const last28 = days.slice(-28);
  const grid = SLOTS.map((s) => DAYS.map(() => ({ sum: 0, n: 0 })));
  for (const d of last28) {
    const c = wd(d.day);
    SLOTS.forEach((s, r) => {
      grid[r][c].sum += d.focusByHour[s] + d.focusByHour[s + 1];
      grid[r][c].n += 1;
    });
  }
  const cell = (g) => (g.n ? g.sum / g.n / 60000 : 0);
  let best = { v: 0, r: 0, c: 0 };
  grid.forEach((row, r) => row.forEach((g, c) => { const v = cell(g); if (v > best.v) best = { v, r, c }; }));
  const parts = { morning: 0, afternoon: 0, evening: 0 };
  for (const d of last28) d.focusByHour.forEach((ms, h) => {
    if (h >= 5 && h < 12) parts.morning += ms; else if (h >= 12 && h < 17) parts.afternoon += ms; else if (h >= 17) parts.evening += ms;
  });
  const total = parts.morning + parts.afternoon + parts.evening || 1;
  const pct = (v) => Math.round((v / total) * 100);
  const level = (v) => (v <= 1 ? 0 : v < 30 ? 1 : v < 60 ? 2 : 3);

  return (
    <section className="ov-card heatmap">
      <header className="card-head">
        <h2 className="card-title">When you focus</h2>
        <span className="card-meta">Last 4 weeks</span>
      </header>
      <ul className="hm-legend">
        <li><span className="hm-key lv-1" />under 30 min</li>
        <li><span className="hm-key lv-2" />30–60 min</li>
        <li><span className="hm-key lv-3" />over 1 h</li>
      </ul>
      <div className="hm-grid" role="img" aria-label="Average focused minutes for each weekday and 2-hour slot">
        {SLOTS.map((s, r) => (
          <React.Fragment key={s}>
            <span className="hm-row">{String(s).padStart(2, '0')}:00</span>
            {DAYS.map((dname, c) => {
              const v = cell(grid[r][c]);
              return <span key={dname} className={`hm-cell lv-${level(v)}`} title={`${dname} ${String(s).padStart(2, '0')}–${String(s + 2).padStart(2, '0')}: ${Math.round(v)} min focused on average`} />;
            })}
          </React.Fragment>
        ))}
        <span />
        {DAYS.map((d) => <span key={d} className="hm-col">{d}</span>)}
      </div>
      <div className="split">
        <div className="split-bar">
          <span style={{ flexGrow: parts.morning, background: ACCENT }} />
          <span style={{ flexGrow: parts.afternoon, background: 'var(--accent-2)' }} />
          <span style={{ flexGrow: parts.evening || 0.0001, background: 'var(--raise-2)' }} />
        </div>
        <div className="split-legend">
          <div><strong>{pct(parts.morning)}%</strong><span>Morning</span></div>
          <div><strong>{pct(parts.afternoon)}%</strong><span>Afternoon</span></div>
          <div><strong>{pct(parts.evening)}%</strong><span>Evening</span></div>
        </div>
      </div>
      <p className="note">
        <Lightbulb size={16} />
        {best.v > 1
          ? <span><b>Pattern:</b> your strongest slot is {DAYS[best.c]} {String(SLOTS[best.r]).padStart(2, '0')}–{String(SLOTS[best.r] + 2).padStart(2, '0')}, about {Math.round(best.v)} focused min on average.</span>
          : <span><b>Pattern:</b> a few days of tracking will show your best hours here.</span>}
      </p>
    </section>
  );
}

/* ---------- PeakChart: focus time per day / month ---------- */
function FocusPeak({ days, demo }) {
  const [ref, w] = useWidth();
  const [period, setPeriod] = useState('Weekly');
  const series = useMemo(() => {
    const fmtDay = (ms) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    if (period === 'Yearly') {
      const months = [];
      const end = new Date(days[days.length - 1].day);
      for (let i = 11; i >= 0; i--) {
        const m = new Date(end.getFullYear(), end.getMonth() - i, 1);
        const sum = days.filter((d) => { const x = new Date(d.day); return x.getFullYear() === m.getFullYear() && x.getMonth() === m.getMonth(); })
          .reduce((s, d) => s + d.focused, 0);
        months.push({ v: hrs(sum), label: m.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) });
      }
      const prev = 0;
      return { data: months.map((m) => +m.v.toFixed(1)), labels: months.map((m) => m.label), value: months.reduce((s, m) => s + m.v, 0), prev };
    }
    const n = period === 'Weekly' ? 7 : 30;
    const cur = days.slice(-n), before = days.slice(-2 * n, -n);
    return {
      data: cur.map((d) => +hrs(d.focused).toFixed(2)),
      labels: cur.map((d) => fmtDay(d.day)),
      value: hrs(cur.reduce((s, d) => s + d.focused, 0)),
      prev: hrs(before.reduce((s, d) => s + d.focused, 0)),
    };
  }, [days, period]);
  const change = series.prev ? Math.round(((series.value - series.prev) / series.prev) * 100) : null;
  const width = Math.max(220, Math.min(w, 420));
  // The component's own caption is tiny on camera, so the page draws the change as a readable trend pill.
  const pillTop = Math.round(width * (556 / 540));
  return (
    <section className="peak-cell" ref={ref}>
      {w > 0 && change != null && (
        <span className="peak-trend" style={{ top: pillTop }}>
          <Trend now={series.value} avg={series.prev} />
          <span>vs last {period === 'Weekly' ? 'week' : 'month'}</span>
        </span>
      )}
      {w > 0 && (
        <PeakChart
          width={width}
          accent={ACCENT}
          data={series.data}
          labels={series.labels}
          value={+series.value.toFixed(1)}
          decimals={1}
          valueSuffix="h"
          title="Focus time"
          caption={period === 'Yearly' ? 'Focused hours, last 12 months' : ''}
          updatedText={demo ? 'Demo data' : 'Live'}
          trend={change == null ? 'none' : change >= 0 ? 'up' : 'down'}
          period={period}
          onPeriodChange={setPeriod}
          formatValue={(v) => `${v.toFixed(1)} h`}
          font="'Onest Variable', system-ui, sans-serif"
        />
      )}
    </section>
  );
}

/* ---------- the violet insight card ---------- */
function Insight({ days, today, onFocus }) {
  const best = bestFocusWindow(days.slice(-28));
  const goal = FOCUS_GOAL_H * 2; // half-hour segments
  const done = Math.min(goal, Math.floor(hrs(today.focused) * 2));
  return (
    <section className="ov-card insight">
      <header className="card-head">
        <h2 className="card-title">Insight</h2>
        <span className="insight-icon" aria-hidden="true"><Sparkles size={16} /></span>
      </header>
      {best ? (
        <p className="insight-text">
          Your focus peaks between <mark>{String(best.from).padStart(2, '0')}:00 and {String(best.to).padStart(2, '0')}:00</mark>. Start tomorrow there with a 45 min session.
        </p>
      ) : (
        <p className="insight-text">Track a few days and Monk finds <mark>your best hours</mark> for deep work.</p>
      )}
      <div className="insight-goal">
        <div className="goal-bar" aria-hidden="true">
          {Array.from({ length: goal }, (_, i) => <span key={i} className={i < done ? 'is-on' : ''} />)}
        </div>
        <p>{hrs(today.focused) >= FOCUS_GOAL_H ? `Goal met · ${hrs(today.focused).toFixed(1)} h of ${FOCUS_GOAL_H} h focus today` : `${hrs(today.focused).toFixed(1)} h of your ${FOCUS_GOAL_H} h focus goal`}</p>
      </div>
      <button className="insight-btn" onClick={onFocus}><Target size={15} /> Start a focus session</button>
    </section>
  );
}

/* ---------- where today went: a segmented donut ---------- */
function Donut({ today }) {
  const entries = Object.entries(today.totals || {}).filter(([, ms]) => ms > 30e3).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, ms]) => s + ms, 0);
  const R = 74, r = 50, C = 90, gap = 0.035;
  let a0 = -Math.PI / 2;
  const arcs = entries.map(([k, ms]) => {
    const span = (ms / (total || 1)) * Math.PI * 2;
    const s = a0 + gap / 2, e = a0 + span - gap / 2;
    a0 += span;
    if (e <= s) return null;
    const p = (ang, rad) => `${C + rad * Math.cos(ang)},${C + rad * Math.sin(ang)}`;
    const large = e - s > Math.PI ? 1 : 0;
    return { k, d: `M${p(s, R)} A${R},${R} 0 ${large} 1 ${p(e, R)} L${p(e, r)} A${r},${r} 0 ${large} 0 ${p(s, r)} Z` };
  }).filter(Boolean);
  const lead = entries[0];
  return (
    <section className="ov-card donut">
      <header className="card-head">
        <h2 className="card-title">Where today went</h2>
        <span className="card-meta">{entries.length} categories</span>
      </header>
      <div className="donut-body">
        <div className="donut-chart">
          <svg viewBox="0 0 180 180" role="img" aria-label="Today's time by category">
            <circle cx={C} cy={C} r={(R + r) / 2} fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth={R - r} />
            {arcs.map((a) => <path key={a.k} d={a.d} fill={(CATEGORIES[a.k] || CATEGORIES.miscellaneous).color} className={a.k === 'focus' ? 'is-focusfill' : ''} />)}
          </svg>
          <div className="donut-center"><BigDuration ms={total} /><span>work day</span></div>
        </div>
        <ul className="donut-list">
          {entries.slice(0, 6).map(([k, ms]) => (
            <li key={k}>
              <span className="swatch" style={{ background: (CATEGORIES[k] || CATEGORIES.miscellaneous).color }} />
              <span className="dl-name">{categoryOf(k).label}</span>
              <span className="dl-pct">{Math.round((ms / (total || 1)) * 100)}%</span>
            </li>
          ))}
          {!entries.length && <li className="dl-empty">Nothing tracked yet today.</li>}
        </ul>
      </div>
      {lead && (
        <p className="note"><Lightbulb size={16} /><span><b>Note:</b> {categoryOf(lead[0]).label} led the day with {duration(lead[1])}.</span></p>
      )}
    </section>
  );
}

/* ---------- focus score: an arc of rounded bars ---------- */
function Gauge({ score, fromReport, avgScore, onOpen }) {
  return (
    <section className="ov-card gauge">
      <header className="card-head">
        <h2 className="card-title">Focus score</h2>
        <button className="round-btn" onClick={onOpen} aria-label="Open the daily report" title="Open the daily report"><ArrowUpRight size={16} /></button>
      </header>
      <div className="gauge-trend">{avgScore ? <Trend now={score} avg={avgScore} /> : null}<span>{avgScore ? 'vs your 4-week average' : ''}</span></div>
      <div className="gauge-body">
        <ScoreBars score={score} label={fromReport ? 'from today’s report' : 'focused ÷ work time'} />
      </div>
    </section>
  );
}

export default function Overview({ days, today, demo, report, onGo, onFocus, userName = '' }) {
  const now = new Date();
  const hello = now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';
  const recent = days.slice(-29, -1).filter((d) => d.work > 30 * 60e3);
  const avg = (key) => (recent.length ? recent.reduce((s, d) => s + d[key], 0) / recent.length : 0);
  const score = report?.report?.score ?? (today.work ? Math.round((today.focused / today.work) * 100) : 0);
  const avgScore = recent.length ? Math.round(recent.reduce((s, d) => s + (d.focused / d.work) * 100, 0) / recent.length) : 0;

  return (
    <div className="page overview">
      <div className="ov-inner">
        <header className="ov-head">
          <div>
            <h1 className="ov-title">{hello}{userName ? `, ${userName}` : ''}</h1>
            <p className="ov-sub">
              <CalendarDays size={15} />
              {now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
              {demo && <span className="demo-tag">Demo data</span>}
            </p>
          </div>
          <div className="ov-actions">
            <button className="btn-ghost" onClick={() => onGo('day')}><CalendarDays size={16} /> Open timeline</button>
            <button className="btn-violet" onClick={() => onGo('reports')}><ScrollText size={16} /> Daily report</button>
          </div>
        </header>

        <div className="ov-grid">
          <Kpi icon={Briefcase} label="Work today" value={<BigDuration ms={today.work} />} trend={<Trend now={today.work} avg={avg('work')} />} onOpen={() => onGo('day')} openLabel="Open the timeline" />
          <Kpi icon={Target} label="Focused" value={<BigDuration ms={today.focused} />} trend={<Trend now={today.focused} avg={avg('focused')} />} onOpen={() => onGo('day')} openLabel="Open the timeline" />
          <Kpi icon={Ban} label="Distracted" value={<BigDuration ms={today.distracted} />} trend={<Trend now={today.distracted} avg={avg('distracted')} lowerIsGood />} onOpen={() => onGo('prefs')} openLabel="Edit your distraction list" />
          <Heatmap days={days} />
          <FocusPeak days={days} demo={demo} />
          <HourChart today={today} />
          <Insight days={days} today={today} onFocus={onFocus} />
          <Donut today={today} />
          <Gauge score={score} fromReport={Boolean(report)} avgScore={avgScore} onOpen={() => onGo('reports')} />
        </div>
      </div>
    </div>
  );
}
