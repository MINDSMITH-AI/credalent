'use client';

import { createContext, useContext, useId, type ReactNode } from 'react';
import { buttonClassName } from './Button.tsx';
import { cx } from './cx.ts';
import { Empty } from './Empty.tsx';
import { Tile } from './Tile.tsx';

const LockIcon = ({ className = 'size-4' }: { className?: string }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 16 16"
    className={cx('shrink-0', className)}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2M3.5 7h9v7h-9z" />
  </svg>
);

const More = createContext<ReactNode>(null);
/** The app's link under every upgrade note, for the person who may see the plan (AIV-P5-080); nothing without it. */
export const LockedMoreProvider = More.Provider;
/** That link, for a note that is neither of the two below. */
export const LockedMore = () => useContext(More);

/**
 * A page whose feature the plan does not include (ADR-023 point 5): never an error page. The title says what, the text
 * what to do; no price.
 */
export function LockedState({
  title,
  children,
  action,
  level = 2,
}: {
  title: ReactNode;
  children: ReactNode;
  /** A way back, or what stays usable. */
  action?: ReactNode;
  /** 1 when it is the page's only heading. */
  level?: 1 | 2;
}) {
  return (
    <Empty
      tile={
        <Tile>
          <LockIcon className="size-5" />
        </Tile>
      }
      title={title}
      level={level}
      action={
        <>
          {action}
          <LockedMore />
        </>
      }
    >
      {children}
    </Empty>
  );
}

/**
 * An action the plan does not allow, locked before anyone clicks: a lock icon, `aria-disabled` (so it stays focusable and
 * is announced) and the reason beside it as its description. It does nothing; the server refuses the call too.
 */
export function LockedButton({
  children,
  reason,
  compact = false,
}: {
  /** The action's own word. */
  children: ReactNode;
  /** Why, in words, e.g. "10 of 10 members. Ask your workspace’s owner." */
  reason: string;
  compact?: boolean;
}) {
  const id = useId();
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        aria-disabled="true"
        aria-describedby={id}
        className={cx(
          buttonClassName('secondary', compact ? 'compact' : 'standard'),
          'cursor-not-allowed bg-surface-subtle text-text-3 shadow-none',
        )}
      >
        <LockIcon />
        {children}
      </button>
      <span id={id} className="text-meta text-text-2">
        {reason}
      </span>
      <LockedMore />
    </span>
  );
}
