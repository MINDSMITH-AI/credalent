import type { ReactNode } from 'react';

export type PageHeaderProps = {
  /** A back link or breadcrumb above the title ("Jobs / Senior AI Engineer"): the page passes its own nav. */
  breadcrumb?: ReactNode;
  /** The page's one H1: the same words as its navigation label. */
  title: ReactNode;
  /** One line under the title: what the page is for, or the record's tags. */
  description?: ReactNode;
  /** The page's buttons, at the right; one primary at most (DESIGN.md). Below the title on a phone. */
  actions?: ReactNode;
  /** The page's tab row, under the title: it stays with the header while the page scrolls. */
  tabs?: ReactNode;
  /** The title's element: a page uses the H1; the gallery demo sits under its own headings and uses h2. */
  as?: 'h1' | 'h2';
  /** Pin the actions to the title's top, so they stay put when the line under it wraps (job pages, AIV-P1-337). */
  actionsTop?: boolean;
  /** A step of a record that already has the page's H1 (a job tab): an H2 at the section size, never a second title. */
  step?: boolean;
};

/** The header every page starts with (AIV-P1-338): back link, H1, one line, actions. `PageContainer` spaces it. */
export function PageHeader({
  breadcrumb,
  title,
  description,
  actions,
  tabs,
  as = 'h1',
  actionsTop,
  step,
}: PageHeaderProps) {
  const Title = step ? 'h2' : as;
  return (
    // data-page-header: in the signed-in shell the page's header stays while the page scrolls under it (styles.css).
    <div data-page-header={Title === 'h1' || undefined} className="flex flex-col gap-2">
      {breadcrumb}
      <div
        className={`flex flex-col gap-3 md:flex-row md:flex-wrap ${actionsTop ? 'md:items-start' : 'md:items-center'} md:justify-between md:gap-4`}
      >
        {/* Actions that would squeeze the title under 20rem go to their own line (a candidate's four, at 820 px). */}
        <div className="flex min-w-0 flex-col gap-1 md:flex-1 md:basis-80">
          {/* In the operator console (`PageContainer compact`) the page's title is the section size (AIV-P1-763). */}
          <Title
            className={`wrap-anywhere font-display ${step ? 'text-section' : 'text-title in-data-compact:text-section in-data-compact:tracking-normal'}`}
          >
            {title}
          </Title>
          {/* Full width, not a reading measure: a Jobs intro stays on one line (AIV-P1-525). */}
          {description && <div className="text-meta text-text-3">{description}</div>}
        </div>
        {/* Hidden while it holds no button; a hidden `Agent` puts its reopen button first (AIV-P1-530). */}
        <div data-page-actions className="flex flex-wrap gap-2 hidden-without-controls md:shrink-0 md:justify-end">
          <div data-agent-reopen className="contents" />
          {actions}
        </div>
      </div>
      {tabs}
    </div>
  );
}
