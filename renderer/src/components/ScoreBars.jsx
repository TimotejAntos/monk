import React from 'react';

// The focus-score instrument: an arc of rounded bars. One drawing for the score everywhere
// (Overview gauge, daily report). Lit bars are violet; under 50 they turn coral.
export default function ScoreBars({ score, bars = 26, label, size = 'l' }) {
  const lit = Math.round((Math.max(0, Math.min(100, score)) / 100) * bars);
  const low = score < 50;
  const id = `sb-${size}-${low ? 'low' : 'ok'}`;
  return (
    <div className={`scorebars is-${size}`}>
      <svg viewBox="0 0 240 136" role="img" aria-label={`Focus score ${score} out of 100`}>
        <defs>
          <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor={low ? '#c2410c' : '#6d4aff'} />
            <stop offset="1" stopColor={low ? '#ffab8f' : '#c4b5ff'} />
          </linearGradient>
        </defs>
        {Array.from({ length: bars }, (_, i) => {
          const ang = Math.PI - (i / (bars - 1)) * Math.PI;
          const cx = 120 + 92 * Math.cos(ang), cy = 124 - 92 * Math.sin(ang);
          const deg = 90 - (ang * 180) / Math.PI;
          return (
            <rect key={i} x={cx - 4.5} y={cy - 14} width="9" height="28" rx="4.5"
              transform={`rotate(${deg} ${cx} ${cy})`}
              fill={i < lit ? `url(#${id})` : 'rgba(255,255,255,0.08)'}
              className="g-bar" style={{ animationDelay: `${i * 22}ms` }} />
          );
        })}
      </svg>
      <div className="scorebars-center">
        <strong>{score}</strong>
        {label && <span>{label}</span>}
      </div>
    </div>
  );
}
