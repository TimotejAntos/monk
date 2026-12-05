import React from 'react';
import { CalendarDays, ScrollText, SlidersHorizontal } from 'lucide-react';
import Mark from './Mark.jsx';

const ITEMS = [
  { id: 'day', label: 'Day', icon: CalendarDays },
  { id: 'reports', label: 'Reports', icon: ScrollText },
];

export default function Rail({ view, onView }) {
  const btn = ({ id, label, icon: Icon }) => (
    <button
      key={id}
      className={`rail-btn ${view === id ? 'is-active' : ''}`}
      aria-current={view === id ? 'page' : undefined}
      onClick={() => onView(id)}
      title={label}
    >
      <Icon size={20} strokeWidth={1.75} />
      <span className="rail-label">{label === 'Preferences' ? 'Prefs' : label}</span>
    </button>
  );
  return (
    <nav className="rail" aria-label="Sections">
      <div className="rail-mark"><Mark size={26} /></div>
      {ITEMS.map(btn)}
      <div className="rail-spacer" />
      {btn({ id: 'prefs', label: 'Preferences', icon: SlidersHorizontal })}
    </nav>
  );
}
