import type { ComponentProps } from 'react';
import { cx } from './cx.ts';

export type PageContainerProps = ComponentProps<'main'> & {
  /** `main` for the page's landmark; `div` inside a shell that already has one. */
  as?: 'main' | 'div';
  /**
   * The operator console (owner, 27 Dec 2026, AIV-P1-763): its tables are wide, so the page takes the whole width
   * beside the menu, and its `PageHeader` draws a smaller title and 36 px buttons with a mouse.
   */
  compact?: boolean;
};

/**
 * The one page frame for every surface (recruiter, candidate, client, operator): width, gutters, top and bottom padding,
 * and a 24 px gap between its blocks. No page sets its own (AIV-P1-530). `className` is for placement in a shell
 * (a grid column, print), never for width, padding or gap.
 */
export function PageContainer({ as = 'div', compact, className, ...props }: PageContainerProps) {
  // Both take the same attributes; one name keeps the types simple.
  const Tag = as as 'main';
  return (
    <Tag
      data-compact={compact || undefined}
      className={cx(
        'mx-auto flex w-full min-w-0 flex-col gap-6 px-4 pt-8 pb-24 md:px-6 md:pb-12',
        !compact && 'max-w-page',
        className,
      )}
      {...props}
    />
  );
}
