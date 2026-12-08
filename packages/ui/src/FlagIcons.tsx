import type { ReactNode } from 'react';

// The artboards' flag icons, decorative beside a flag's word ("Applied to 2 jobs", "Already submitted, 3 Nov").
const icon = (className: string, children: ReactNode) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
);

/** Two people: a person in several jobs. `className` sets its size. */
export function PeopleIcon({ className = 'size-3.5 shrink-0' }: { className?: string }) {
  return icon(
    className,
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5.2a3 3 0 0 1 0 5.6M17.5 14.8c2.1.6 3.5 2.4 3.5 5.2" />
    </>,
  );
}

/** A clock: something already done that needs checking first. `className` sets its size. */
export function ClockIcon({ className = 'size-3.5 shrink-0' }: { className?: string }) {
  return icon(
    className,
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>,
  );
}

/** A box with a lid: a person put aside, "Archived" (AIV-P2-140). `className` sets its size. */
export function ArchiveIcon({ className = 'size-3.5 shrink-0' }: { className?: string }) {
  return icon(
    className,
    <>
      <rect x="3" y="4" width="18" height="4.5" rx="1" />
      <path d="M5 8.5V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8.5M10 12.5h4" />
    </>,
  );
}
