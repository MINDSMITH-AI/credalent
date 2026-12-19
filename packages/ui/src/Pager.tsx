import { Button } from './Button.tsx';

export type PagerProps = {
  /** The page shown, from 0. */
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** Which rows these are, from i18n: "11–20 of 23". */
  summary?: string | undefined;
  /** Names the navigation, e.g. "Pages of the ranking". */
  label: string;
  previousLabel: string;
  nextLabel: string;
  /** "Page 2 of 3", from i18n. */
  status: string;
};

/** The one pager under every list (AIV-P1-692): which rows, then Previous, "Page N of M" and Next. No pager for one page. */
export function Pager({ page, pages, onPage, summary, label, previousLabel, nextLabel, status }: PagerProps) {
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-2 text-meta text-text-2">
      <span aria-live="polite">{summary}</span>
      {pages > 1 && (
        <nav aria-label={label} className="ms-auto flex flex-wrap items-center gap-2">
          <Button variant="secondary" disabled={page === 0} onClick={() => onPage(page - 1)}>
            {previousLabel}
          </Button>
          <output className="tabular-nums">{status}</output>
          <Button variant="secondary" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>
            {nextLabel}
          </Button>
        </nav>
      )}
    </div>
  );
}
