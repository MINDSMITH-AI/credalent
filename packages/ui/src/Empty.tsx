import type { ReactNode } from 'react';
import { cx } from './cx.ts';
import { Button } from './Button.tsx';
import { Skeleton } from './Skeleton.tsx';
import { Tile } from './Tile.tsx';

export type EmptyProps = {
  /** A Tile with an icon. */
  tile?: ReactNode;
  /** What is missing; for `error` what failed; for `noResults` names the filter. */
  title: ReactNode;
  /** What will appear here. */
  children?: ReactNode;
  /** The one Button (or Link) that fills it. */
  action?: ReactNode;
  /** Heading level of the title: 1 when it is the page's only heading, 2 when the page has no h2 above it. */
  level?: 1 | 2 | 3;
  className?: string;
  /** Loading: skeleton bars in the content's shape replace the text, `aria-busy`, no spinner. `title` is only announced. */
  loading?: boolean;
  /** Announced while loading, e.g. "Loading candidates", from i18n. */
  loadingLabel?: string;
  /** Failed: a red tile, the title (what failed), `children` (why), whether anything was lost, and a Try again button. */
  error?: { icon: ReactNode; retryLabel: string; onRetry: () => void; lost: string };
  /** After a filter: the title names the filter; "Clear filters" is a link-styled button. */
  noResults?: { clearLabel: string; onClear: () => void };
};

/** Credalent Blue `.cr-empty`: what a list shows when it has nothing, is loading or failed. No illustration, no apology. */
export function Empty({
  tile,
  title,
  children,
  action,
  level = 3,
  className,
  loading,
  loadingLabel,
  error,
  noResults,
}: EmptyProps) {
  const Heading = `h${level}` as const;
  const box = cx('flex flex-col items-center gap-3 px-6 py-12 text-center', className);
  if (loading)
    return (
      <div aria-busy="true" className={box}>
        <output className="sr-only">{loadingLabel ?? title}</output>
        <div aria-hidden="true" className="flex w-full max-w-90 flex-col items-center gap-3">
          <Skeleton className="size-10 rounded-control" />
          <Skeleton className="w-1/2" />
          <Skeleton className="w-full" />
          <Skeleton className="w-4/5" />
        </div>
      </div>
    );
  return (
    <div className={box}>
      {error ? <Tile tone="err">{error.icon}</Tile> : tile}
      <Heading className="text-card text-text">{title}</Heading>
      {children && <p className="max-w-90 text-body text-text-3">{children}</p>}
      {error && (
        <>
          <p className="max-w-90 text-body text-text-3">{error.lost}</p>
          <Button onClick={error.onRetry}>{error.retryLabel}</Button>
        </>
      )}
      {noResults && (
        <button
          type="button"
          onClick={noResults.onClear}
          className="inline-flex min-h-11 cursor-pointer items-center text-label text-action-text hover:underline"
        >
          {noResults.clearLabel}
        </button>
      )}
      {action}
    </div>
  );
}
