import React, { useEffect, useState } from 'react';
import { Target, X, Check } from 'lucide-react';
import { onNudge, answerNudge } from '../api.js';
import { stopwatch } from '../format.js';

// The small always-on-top window that asks "is this a distraction?" during a focus session.
// It never takes focus, so the browser stays in front and Ctrl+W lands on the right tab.
export default function Nudge() {
  const [info, setInfo] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);

  useEffect(() => onNudge((i) => { setInfo(i); setBusy(false); }), []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (!info) return null;
  const answer = async (a) => {
    setBusy(true);
    await answerNudge(a);
  };

  return (
    <div className="nudge" key={info.shownAt}>
      <div className="nudge-top">
        <Target size={14} strokeWidth={2.4} />
        <span className="nudge-focus">Focus{info.focusTitle ? ` · ${info.focusTitle}` : ''}</span>
        {info.focusEndsAt && <span className="nudge-left">{stopwatch(Math.max(0, info.focusEndsAt - now))} left</span>}
      </div>
      <p className="nudge-q">
        Is <strong>{info.name}</strong> a distraction?
      </p>
      <div className="nudge-actions">
        <button className="nudge-yes" onClick={() => answer('yes')} disabled={busy}>
          <X size={16} strokeWidth={2.6} />
          {info.canClose ? 'Yes, close the tab' : 'Yes, mark it'}
        </button>
        <button className="nudge-no" onClick={() => answer('no')} disabled={busy}>
          <Check size={16} strokeWidth={2.6} />
          No, it is for this task
        </button>
      </div>
    </div>
  );
}
