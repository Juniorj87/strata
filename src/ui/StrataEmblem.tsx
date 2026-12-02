import React from 'react';

export function StrataEmblem({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect x="3" y="4.5" width="18" height="2.4" fill="currentColor" />
      <rect x="3" y="10.8" width="13" height="2.4" fill="#D9481F" />
      <rect x="3" y="17.1" width="18" height="2.4" fill="currentColor" opacity="0.4" />
    </svg>
  );
}
