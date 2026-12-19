import { Button, buttonClassName } from './Button.tsx';

export type PagerProps = {
  /** The page shown, from 0. */
  page: number;
  pages: number;
  /** A list paged in the browser. */
  onPage?: (page: number) => void;
  /** A list paged by the server: each step is a link to its URL (`?page=2`), from 0. */
  hrefFor?: (page: number) => string;
  /** Which rows these are, from i18n: "11–20 of 23". */
  summary?: string | undefined;
  /** Names the navigation, e.g. "Pages of the ranking". */
  label: string;
  previousLabel: string;
  nextLabel: string;
  /** "Page 2 of 3", from i18n. */
  status: string;
};

/**
 * The one pager under every list (AIV-P1-692, AIV-P1-694), in the DataTable's `footer`: which rows, then Previous,
 * "Page N of M" and Next. No pager for one page. An end step is disabled, never hidden.
 */
export function Pager({ page, pages, onPage, hrefFor, summary, label, previousLabel, nextLabel, status }: PagerProps) {
  const step = (to: number, words: string, off: boolean) =>
    hrefFor && !off ? (
      <a href={hrefFor(to)} className={buttonClassName('secondary')}>
        {words}
      </a>
    ) : (
      <Button variant="secondary" disabled={off} onClick={() => onPage?.(to)}>
        {words}
      </Button>
    );
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-2 text-meta text-text-2">
      <span aria-live="polite">{summary}</span>
      {pages > 1 && (
        <nav aria-label={label} className="ms-auto flex flex-wrap items-center gap-2">
          {step(page - 1, previousLabel, page === 0)}
          <output className="tabular-nums">{status}</output>
          {step(page + 1, nextLabel, page >= pages - 1)}
        </nav>
      )}
    </div>
  );
}
