import type { ReactNode } from 'react';
import { PageHeader, type PageHeaderProps } from './PageHeader.tsx';

export type PageLayoutProps = PageHeaderProps & {
  /** One line, what the page holds now. */
  description: ReactNode;
  /** The assistant strip (`Agent`). */
  agent?: ReactNode;
  /** What narrows or switches the content (`Toolbar`). */
  toolbar?: ReactNode;
  children: ReactNode;
};

/** Every recruiter page: header, assistant strip, toolbar, content, one 24 px gap apart (AIV-P1-530). */
export function PageLayout({ agent, toolbar, children, ...header }: PageLayoutProps) {
  return (
    <>
      {/* The header brings its own 24 px below. */}
      <PageHeader {...header} />
      <div className="flex flex-col gap-6">
        {agent}
        {toolbar}
        {children}
      </div>
    </>
  );
}
