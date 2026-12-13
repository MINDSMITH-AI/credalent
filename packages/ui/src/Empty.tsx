import type { ReactNode } from 'react';
import { cx } from './cx.ts';

export type EmptyProps = {
  /** A Tile with an icon. */
  tile?: ReactNode;
  /** What is missing. */
  title: ReactNode;
  /** What will appear here. */
  children: ReactNode;
  /** The one Button (or Link) that fills it. */
  action?: ReactNode;
  /** Heading level of the title: 2 when the page has no h2 above it. */
  level?: 2 | 3;
  className?: string;
};

/** Credalent Blue `.cr-empty`: what a list shows before it has anything. No illustration, no apology. */
export function Empty({ tile, title, children, action, level = 3, className }: EmptyProps) {
  const Heading = `h${level}` as const;
  return (
    <div className={cx('flex flex-col items-center gap-3 px-6 py-12 text-center', className)}>
      {tile}
      <Heading className="text-card text-text">{title}</Heading>
      <p className="max-w-90 text-body text-text-3">{children}</p>
      {action}
    </div>
  );
}
