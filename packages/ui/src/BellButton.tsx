import { Button, type ButtonProps } from './Button.tsx';

export type BellButtonProps = Omit<ButtonProps, 'variant' | 'size' | 'children' | 'aria-label'> & {
  /** The accessible name, with the number in words: the badge itself is hidden from a screen reader. */
  label: string;
  /** How many things need the person; no badge at zero, or while it is not known. */
  count: number | null;
};

/** The top bar's bell with its number (R-Bell), in the recruiter app and the operator console; it opens a side Dialog. */
export function BellButton({ label, count, ...props }: BellButtonProps) {
  return (
    <Button {...props} variant="ghost" size="iconOnly" className="relative shrink-0" aria-label={label}>
      {/* lucide "bell" (ISC), inlined: this package has no icon dependency. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-5"
      >
        <path d="M10.268 21a2 2 0 0 0 3.464 0" />
        <path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" />
      </svg>
      {!!count && (
        <span
          aria-hidden="true"
          className="absolute end-0.5 top-0.5 grid h-4.75 min-w-4.75 place-items-center rounded-full bg-err-text px-1.25 text-meta leading-none font-bold text-surface tabular-nums ring-2 ring-surface"
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Button>
  );
}
