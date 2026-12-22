import type { ReactNode } from 'react';

export type BreadcrumbProps = {
  /** Names the navigation, from i18n, e.g. "Breadcrumb". */
  label: string;
  /** The trail, outermost first: links (the app's `Link`) and, last, the current page's words. */
  items: readonly ReactNode[];
};

/**
 * The trail above a page title (AIV-P1-694), for `PageHeader`'s `breadcrumb`: links underlined, "/" between them, the
 * last item the current page. Links come from the caller, so the app's router keeps them client-side.
 */
export function Breadcrumb({ label, items }: BreadcrumbProps) {
  return (
    <nav aria-label={label} className="text-meta text-text-2">
      <ol className="flex flex-wrap items-center gap-2 [&_a]:underline [&_a]:underline-offset-2 [&_a:hover]:text-text">
        {items.map((item, i) => (
          <li
            key={i}
            className="flex min-w-0 items-center gap-2 wrap-anywhere"
            aria-current={i === items.length - 1 ? 'page' : undefined}
          >
            {i > 0 && <span aria-hidden="true">{'/'}</span>}
            {item}
          </li>
        ))}
      </ol>
    </nav>
  );
}
