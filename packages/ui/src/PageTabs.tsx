import type { ReactElement, ReactNode } from 'react';

type LinkProps = { className: string; 'aria-current'?: 'page'; children: ReactNode };

export type PageTabsProps = {
  /** Names the navigation, e.g. "Business". */
  label: string;
  tabs: readonly { href: string; label: string }[];
  /** The `href` of the page shown. */
  current: string;
  /** The app's link (`(href, props) => <Link href={href} {...props} />`), so a tab navigates client-side. */
  renderLink?: (href: string, props: LinkProps) => ReactElement;
};

/**
 * The tabs of a record or section, each its own page (AIV-P2-245): links, with `aria-current` on the one shown. Goes in
 * `PageHeader`'s `tabs` slot. Scrolls sideways on a phone, wraps wider.
 */
export function PageTabs({
  label,
  tabs,
  current,
  renderLink = (href, { children, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}: PageTabsProps) {
  return (
    <nav
      aria-label={label}
      className="flex gap-1 border-b border-border max-md:overflow-x-auto max-md:scroll-fade-end md:flex-wrap print:hidden"
    >
      {tabs.map((tab) => (
        <span key={tab.href} className="contents">
          {renderLink(tab.href, {
            ...(tab.href === current && { 'aria-current': 'page' }),
            className: `-mb-px inline-flex min-h-11 flex-none items-center border-b-2 px-3 text-label font-bold ${
              tab.href === current ? 'border-action text-text' : 'border-transparent text-text-2'
            }`,
            children: tab.label,
          })}
        </span>
      ))}
    </nav>
  );
}
