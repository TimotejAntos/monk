import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Target, PenLine, ZoomIn, ZoomOut, Shuffle } from 'lucide-react';
import { categoryOf, CATEGORIES } from '../../../core/categories.js';
import { batchBlocks, minBlockMs } from '../../../core/batch.js';
import { sessionEnd } from '../../../core/sessions.js';
import { clock, duration } from '../format.js';

// Zoom: pixels per hour. 108 is the normal score (1×). Ctrl + mouse wheel, or the +/- buttons.
export const ZOOM_LEVELS = [54, 81, 108, 162, 216, 324, 432];
const PAD_TOP = 24; // .tl-inner top padding
const zoomLabel = (px) => `${Math.round((px / 108) * 100) / 100}×`;

function hourOf(ms) {
  return new Date(ms).getHours();
}

const Timeline = forwardRef(function Timeline(
  { day, blocks, gaps, sessions, tick, status, selection, onSelect, onSelectSession, answers, answerSuffix, hourPx = 108, onZoom, active = true },
  ref,
) {
  const HOUR_PX = hourPx;
  // Finer snapping when zoomed in: 1 min at 3× and up, 5 min otherwise.
  const SNAP_MS = (hourPx >= 324 ? 1 : hourPx >= 162 ? 2 : 5) * 60 * 1000;
  const scrollRef = useRef(null);
  const trackRef = useRef(null);
  const [drag, setDrag] = useState(null); // { from, to } while dragging
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => setNow(Date.now()), [tick]);

  const dayStart = day.getTime();
  const dayEnd = dayStart + 24 * 3600e3;
  const focusSessions = useMemo(
    () => sessions.filter((s) => s.kind === 'focus' && s.startedAt < dayEnd && sessionEnd(s, now) > dayStart),
    [sessions, now, dayStart, dayEnd],
  );
  const runningSession = sessions.find((s) => s.endedAt == null && s.plannedEnd > now) || null;

  const range = useMemo(() => {
    let first = 8, last = 18;
    if (blocks.length) {
      first = Math.min(first, hourOf(blocks[0].startedAt));
      last = Math.max(last, hourOf(blocks[blocks.length - 1].endedAt) + 1);
    }
    if (runningSession && runningSession.plannedEnd < dayEnd) last = Math.max(last, hourOf(runningSession.plannedEnd) + 1);
    last = Math.min(24, last);
    return { from: dayStart + first * 3600e3, hours: last - first, firstHour: first };
  }, [dayStart, dayEnd, blocks, runningSession]);

  // What gets drawn: short neighbouring blocks merged into "Mixed" blocks for this zoom.
  const shown = useMemo(() => batchBlocks(blocks, minBlockMs(hourPx)), [blocks, hourPx]);
  const mixedCount = shown.filter((b) => b.kind === 'group').length;

  const y = (ms) => ((ms - range.from) / 3600e3) * HOUR_PX;
  const tAt = (px) => range.from + (px / HOUR_PX) * 3600e3;

  // Keep the same moment under the cursor (or the middle of the view) when the zoom changes.
  const anchor = useRef(null);
  const lastPx = useRef(hourPx);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || lastPx.current === hourPx) return;
    const prev = lastPx.current;
    lastPx.current = hourPx;
    const a = anchor.current || { y: el.clientHeight / 2 };
    const t = a.t ?? range.from + ((el.scrollTop + a.y - PAD_TOP) / prev) * 3600e3;
    el.scrollTop = Math.max(0, PAD_TOP + ((t - range.from) / 3600e3) * hourPx - a.y);
    anchor.current = null;
  }, [hourPx, range.from]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !onZoom) return;
    const onWheel = (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault(); // no page zoom: zoom the timeline instead
      const rect = el.getBoundingClientRect();
      const y = e.clientY - rect.top;
      anchor.current = { y, t: range.from + ((el.scrollTop + y - PAD_TOP) / HOUR_PX) * 3600e3 };
      onZoom(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onZoom, range.from, HOUR_PX]);

  useImperativeHandle(ref, () => ({
    scrollToTime(ms) {
      scrollRef.current?.scrollTo({ top: Math.max(0, y(ms) - 120), behavior: 'smooth' });
    },
  }));

  // First view: scroll so the start of the day is in view. The tab can be hidden while blocks load
  // (a hidden element cannot scroll), so this runs again when the tab becomes visible.
  // Once you have scrolled yourself, it leaves the view alone.
  const userScrolled = useRef(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!active || !blocks.length || !el || userScrolled.current) return;
    requestAnimationFrame(() => {
      if (userScrolled.current) return;
      el.scrollTop = Math.max(0, PAD_TOP + y(blocks[0].startedAt) - 40);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, blocks.length, day]);
  useEffect(() => { userScrolled.current = false; }, [day]);

  // Where "now" is. In the browser preview the demo day's last note stands in for now.
  const lastTracked = [...blocks].reverse().find((b) => b.sessionKind !== 'manual');
  const lastEnd = lastTracked ? lastTracked.endedAt : null;
  const nowMs = status?.preview ? lastEnd : now;
  const isToday = new Date(now).toDateString() === day.toDateString();
  const showNow = status?.tracking && (status.preview ? lastEnd : isToday);

  function pointerTime(e) {
    const rect = trackRef.current.getBoundingClientRect();
    return tAt(e.clientY - rect.top);
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    const t = pointerTime(e);
    const blockId = e.target.closest('[data-block]')?.dataset.block;
    const sessionId = e.target.closest('[data-session]')?.dataset.session;
    const start = { t, y: e.clientY, blockId, sessionId, moved: false };
    trackRef.current.setPointerCapture(e.pointerId);

    const snap = (a2, b2) => [Math.floor(Math.min(a2, b2) / SNAP_MS) * SNAP_MS, Math.ceil(Math.max(a2, b2) / SNAP_MS) * SNAP_MS];
    const move = (ev) => {
      if (!start.moved && Math.abs(ev.clientY - start.y) < 6) return;
      start.moved = true;
      const [a, b] = snap(start.t, pointerTime(ev));
      setDrag({ from: a, to: b });
    };
    const up = (ev) => {
      trackRef.current.removeEventListener('pointermove', move);
      trackRef.current.removeEventListener('pointerup', up);
      if (start.moved) {
        const [a, b] = snap(start.t, pointerTime(ev));
        setDrag(null);
        if (b - a >= SNAP_MS) onSelect({ kind: 'range', from: a, to: b });
      } else if (start.sessionId) {
        onSelectSession(Number(start.sessionId));
      } else if (start.blockId) {
        const block = shown.find((x) => x.id === start.blockId);
        if (!block) return;
        if (block.sessionId != null) onSelectSession(block.sessionId);
        else onSelect({ kind: 'block', from: block.startedAt, to: block.endedAt, block });
      }
    };
    trackRef.current.addEventListener('pointermove', move);
    trackRef.current.addEventListener('pointerup', up);
  }

  const hours = Array.from({ length: range.hours + 1 }, (_, i) => range.firstHour + i);
  const sel = drag || (selection?.kind === 'range' ? selection : null);
  const keyFor = (b) => `${b.startedAt}-${b.endedAt}-${answerSuffix}`;
  const selFocus = selection?.kind === 'session' ? focusSessions.find((s) => s.id === selection.sessionId) : null;

  const zi = ZOOM_LEVELS.indexOf(hourPx);
  return (
    <div className="timeline-wrap">
    <header className="tl-head">
      <div className="tl-head-text">
        <h2 className="card-title">Timeline</h2>
        <span className="card-meta">
          {mixedCount > 0
            ? `${mixedCount} Mixed ${mixedCount === 1 ? 'block groups' : 'blocks group'} quick switches · zoom in to split them`
            : 'Click a block or drag over any time to ask the AI'}
        </span>
      </div>
    {onZoom && (
      <div className="tl-zoom" role="group" aria-label="Timeline zoom">
        <button className="icon-btn" onClick={() => onZoom(-1)} disabled={zi <= 0} aria-label="Zoom out" title="Zoom out (Ctrl + wheel)">
          <ZoomOut size={16} />
        </button>
        <button className="tl-zoom-val" onClick={() => onZoom(0)} title="Back to 1×">{zoomLabel(hourPx)}</button>
        <button className="icon-btn" onClick={() => onZoom(1)} disabled={zi >= ZOOM_LEVELS.length - 1} aria-label="Zoom in" title="Zoom in (Ctrl + wheel)">
          <ZoomIn size={16} />
        </button>
      </div>
    )}
    </header>
    <div className="timeline" ref={scrollRef} onWheel={() => { userScrolled.current = true; }} onPointerDown={() => { userScrolled.current = true; }}>
      <div className="tl-inner" style={{ height: range.hours * HOUR_PX + 48 }}>
        <div className="tl-gutter" aria-hidden="true">
          {hours.map((h, i) => (
            <React.Fragment key={h}>
              <div className="tl-hour" style={{ top: i * HOUR_PX }}>
                {String(h).padStart(2, '0')}:00
              </div>
              {HOUR_PX >= 216 && i < range.hours && [15, 30, 45].map((m) => (
                <div key={m} className="tl-hour is-minor" style={{ top: i * HOUR_PX + (m / 60) * HOUR_PX }}>:{m}</div>
              ))}
            </React.Fragment>
          ))}
        </div>

        <div
          className={`tl-track ${drag ? 'is-dragging' : ''}`}
          ref={trackRef}
          onPointerDown={onPointerDown}
        >
          {hours.map((h, i) => (
            <React.Fragment key={h}>
              <div className="tl-line" style={{ top: i * HOUR_PX }} />
              {i < range.hours && <div className="tl-line is-half" style={{ top: i * HOUR_PX + HOUR_PX / 2 }} />}
              {i < range.hours && HOUR_PX >= 216 && [0.25, 0.75].map((f) => (
                <div key={f} className="tl-line is-quarter" style={{ top: i * HOUR_PX + f * HOUR_PX }} />
              ))}
            </React.Fragment>
          ))}

          {gaps.map((g) => {
            const h = y(g.endedAt) - y(g.startedAt);
            return (
              <div key={`g${g.startedAt}`} className={`tl-gap is-${g.kind}`} style={{ top: y(g.startedAt), height: h }}>
                {h > 26 && (
                  <span>
                    {g.kind === 'idle' ? 'Idle' : 'Away'} · {duration(g.endedAt - g.startedAt)}
                  </span>
                )}
              </div>
            );
          })}

          {/* Focus sessions: a frame around the time you said you would focus. Blocks inside stay as tracked. */}
          {focusSessions.map((s) => {
            const end = sessionEnd(s, now);
            const live = s.endedAt == null;
            const top = y(s.startedAt);
            const isSel = selection?.kind === 'session' && selection.sessionId === s.id;
            return (
              <React.Fragment key={`fs${s.id}`}>
                <div className={`tl-frame ${live ? 'is-live' : ''} ${isSel ? 'is-selected' : ''} ${y(end) - top < 44 ? 'is-tiny' : ''}`} style={{ top: top - 6, height: Math.max(12, y(end) - top + 12) }}>
                  {y(end) - top < 44 ? (
                    <button className="tl-frame-dot" data-session={s.id} title={`Focus${s.title ? ` · ${s.title}` : ''} · ${duration(end - s.startedAt)}`} aria-label="Open this focus session">
                      <Target size={13} strokeWidth={2.4} />
                    </button>
                  ) : (
                  <button className="tl-frame-tag" data-session={s.id} title="Open this focus session">
                    <Target size={13} strokeWidth={2.4} />
                    <span className="ft-kind">Focus</span>
                    {s.title && <span className="ft-title">{s.title}</span>}
                    <span className="ft-dur">{live ? `${duration(s.plannedEnd - now)} left` : duration(end - s.startedAt)}</span>
                  </button>
                  )}
                  {(s.distractions || []).map((d, i) => (
                    <span
                      key={i}
                      className="tl-frame-flag"
                      style={{ top: y(d.at) - top + 6 }}
                      title={`${clock(d.at)} · ${d.key.replace(/^(domain|app):/, '')} · ${d.closed ? 'tab closed' : 'marked as distraction'}`}
                    />
                  ))}
                </div>
                {live && s.plannedEnd > end && (
                  <div className="tl-ghost is-focus" style={{ top: y(end) + 6, height: y(s.plannedEnd) - y(end) }}>
                    <span>Ends {clock(s.plannedEnd)}</span>
                  </div>
                )}
              </React.Fragment>
            );
          })}

          {runningSession?.kind === 'break' && runningSession.plannedEnd > now && (
            <div className="tl-ghost is-break" style={{ top: y(now), height: y(runningSession.plannedEnd) - y(now) }}>
              <span>Break ends {clock(runningSession.plannedEnd)}</span>
            </div>
          )}

          {shown.map((b) => {
            const isGroup = b.kind === 'group';
            const cat = isGroup ? { label: 'Mixed', color: categoryOf(b.category).color } : categoryOf(b.category);
            const top = y(b.startedAt);
            const h = Math.max(4, y(b.endedAt) - top - 2);
            const size = h >= 76 ? 'is-l' : h >= 40 ? 'is-m' : h >= 18 ? 'is-s' : 'is-xs';
            const isSel =
              (selection?.kind === 'block' && selection.block.id === b.id) ||
              (selection?.kind === 'session' && b.sessionId != null && selection.sessionId === b.sessionId);
            const inSelFocus = selFocus && b.startedAt >= selFocus.startedAt && b.endedAt <= sessionEnd(selFocus, now) + 1000;
            const live = showNow && b.sessionKind !== 'manual' && lastTracked && b.endedAt === lastTracked.endedAt && nowMs - b.endedAt < 3 * 60e3;
            // The live block never dims: it stays lit while you look at other blocks.
            const dim = selection && !isSel && !live && !inSelFocus;
            const answered = answers[keyFor(b)]?.done;
            const isFocusFill = b.category === 'focus';
            const apps = b.apps.slice(0, 3).map((a) => (a.name === 'Focus time' ? 'Off screen' : a.name)).join(' · ');
            const second = b.sessionId != null ? b.title : isFocusFill ? b.events.find((e) => e.title)?.title || apps : apps;
            return (
              <button
                key={b.id}
                data-block={b.id}
                className={`tl-block ${size} ${isSel ? 'is-selected' : ''} ${dim ? 'is-dim' : ''} ${live ? 'is-live' : ''} ${isFocusFill && !isGroup ? 'is-focusfill' : ''} ${isGroup ? 'is-group' : ''} ${b.sessionKind ? `is-${b.sessionKind}` : ''}`}
                style={{ top, height: h, '--cat': cat.color }}
                aria-label={isGroup
                  ? `Mixed, ${b.mix.map((m) => `${categoryOf(m.category).label} ${duration(m.ms)}`).join(', ')}, ${clock(b.startedAt)} to ${clock(b.endedAt)}.`
                  : `${cat.label}${b.title ? `, ${b.title}` : ''}, ${clock(b.startedAt)} to ${clock(b.endedAt)}, ${duration(b.endedAt - b.startedAt)}.`}
              >
                {isGroup ? (
                  <>
                    <span className="blk-head">
                      <Shuffle size={14} strokeWidth={2.4} className="mix-icon" />
                      <span className="blk-cat">Mixed</span>
                      <span className="blk-dur">{duration(b.endedAt - b.startedAt)}</span>
                      {size !== 'is-xs' && (
                        <span className="mix-chips">
                          {b.mix.slice(0, size === 'is-l' ? 4 : 3).map((m) => (
                            <span key={m.category} className="mix-chip">
                              <i style={{ background: (CATEGORIES[m.category] || CATEGORIES.miscellaneous).color }} />
                              {categoryOf(m.category).label} <b>{duration(m.ms)}</b>
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                    <span className="mix-bar" aria-hidden="true">
                      {b.mix.map((m) => (
                        <span key={m.category} style={{ flexGrow: m.ms, background: (CATEGORIES[m.category] || CATEGORIES.miscellaneous).color }} />
                      ))}
                    </span>
                    {answered && <span className="blk-answered" title="Summary ready (cached)" />}
                  </>
                ) : (<>
                <span className="blk-head">
                  <span className="blk-cat">{cat.label}</span>
                  <span className="blk-dur">{duration(b.endedAt - b.startedAt)}</span>
                  {(size === 'is-m' || size === 'is-s') && b.sessionId != null && b.title && <span className="blk-inline">{b.title}</span>}
                  {b.sessionKind === 'manual' && size !== 'is-xs' && (
                    <span className="blk-tag"><PenLine size={12} strokeWidth={2.4} /> Logged</span>
                  )}
                </span>
                {size === 'is-l' && second && <span className="blk-apps">{second}</span>}
                {size === 'is-l' && <span className="blk-time">{clock(b.startedAt)} – {clock(b.endedAt)}</span>}
                {answered && <span className="blk-answered" title="Summary ready (cached)" />}
                </>)}
              </button>
            );
          })}

          {sel && (
            <div className="tl-range" style={{ top: y(sel.from), height: y(sel.to) - y(sel.from) }}>
              <span className="tl-range-label">
                {clock(sel.from)} → {clock(sel.to)} · {duration(sel.to - sel.from)}
              </span>
            </div>
          )}

          {showNow && nowMs && (
            <div className="tl-now" style={{ top: y(nowMs) }}>
              <span className="tl-now-label">{clock(nowMs)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
    </div>
  );
});

export default Timeline;
