import type { ReactNode } from 'react';

// The Calibrate controls' icons (AIV-P2-071): decorative, the control's `aria-label` and tooltip carry the word.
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

type IconProps = { className?: string };

/** A tick: "Agree". `className` sets its size. */
export const CheckIcon = ({ className = 'size-4' }: IconProps) => icon(className, <path d="m5 12.5 4.5 4.5L19 7.5" />);

/** An arrow up: "Should be higher". */
export const ArrowUpIcon = ({ className = 'size-4' }: IconProps) => icon(className, <path d="M12 19V5M6 11l6-6 6 6" />);

/** An arrow down: "Should be lower". */
export const ArrowDownIcon = ({ className = 'size-4' }: IconProps) =>
  icon(className, <path d="M12 5v14M6 13l6 6 6-6" />);

/** An arrow right: "Go to Interviews". */
export const ArrowRightIcon = ({ className = 'size-4' }: IconProps) =>
  icon(className, <path d="M5 12h14M13 6l6 6-6 6" />);
