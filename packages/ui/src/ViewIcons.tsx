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

/** A sparkle, beside the words "Calibrate with AI" (AIV-P2-142): never on its own. */
export const SparkleIcon = ({ className = 'size-4' }: IconProps) =>
  icon(
    className,
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" />,
  );

/** A pencil: "Edit your view". */
export const PencilIcon = ({ className = 'size-4' }: IconProps) =>
  icon(className, <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />);

/** A paper plane: "Propose as scoring guide version N" (AIV-P2-072). */
export const SendIcon = ({ className = 'size-4' }: IconProps) =>
  icon(className, <path d="M21 3 10 14M21 3l-7 18-4-7-7-4z" />);
