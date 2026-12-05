import React from 'react';

// Monk mark: a day arc with a marker looking back.
export default function Mark({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M5 22a11 11 0 0 1 22 0" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <path d="M5 22a11 11 0 0 1 6.2-9.9" fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="11.2" cy="12.1" r="3.2" fill="var(--accent)" />
      <rect x="4" y="25" width="24" height="3" rx="1.5" fill="currentColor" opacity=".35" />
    </svg>
  );
}
