import type { ReactNode } from 'react';
import { cx } from './cx.ts';
import { PageHeader, type PageHeaderProps } from './PageHeader.tsx';

export type PageLayoutProps = PageHeaderProps & {
  /** One line, what the page holds now. */
  description: ReactNode;
  /** The assistant strip (`Agent`). */
  agent?: ReactNode;
  /** What narrows or switches the content (`Toolbar`). */
  toolbar?: ReactNode;
  children: ReactNode;
  /** For placement (a fixed height on a dashboard), never for width, padding or gap. */
  className?: string;
};

/** A page's blocks in order, one 24 px gap apart: header, assistant strip, toolbar, content (AIV-P1-530). Inside `PageContainer`. */
export function PageLayout({ agent, toolbar, children, className, ...header }: PageLayoutProps) {
  return (
    <div className={cx('flex flex-col gap-6', className)}>
      <PageHeader {...header} />
      {agent}
      {toolbar}
      {children}
    </div>
  );
}
