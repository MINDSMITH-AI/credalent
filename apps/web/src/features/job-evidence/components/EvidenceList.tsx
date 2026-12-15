'use client';
// The Evidence list (AIV-P1-553): one row per candidate, a page of six, behind the status chips, a search and a sort.
// A checkbox only on candidates not yet asked (`selectable`), so nobody is asked twice. Up and Down move the chosen
// candidate, Space ticks it; the row button chooses it (and, below tablet width, opens its detail screen).

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Checkbox, Skeleton, ToolbarSearch, ToolbarSelect } from '@credalent/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { PAGE_SIZE, selectable, SORTS, type EvidenceMatrixView, type ScoredRow } from '../domain/jobEvidence.ts';
import { initials as initialsOf } from '@/features/shell/domain/shell.ts';
import { CoverageBar } from './CoverageBar.tsx';
import { RequestChip } from './RequestStatus.tsx';

type ListView = { status: 'loading' } | { status: 'error'; onRetry: () => void } | EvidenceMatrixView;

export function EvidenceList({ view }: { view: ListView }) {
  const t = useTranslations('jobEvidence');
  const ready = view.status === 'ready' ? view : null;
  const asks = Boolean(ready?.requests);
  let body;
  if (view.status === 'error')
    body = (
      <div className="flex flex-col items-start gap-3 p-4">
        <p role="alert" className="text-body text-text">
          {t('error')}
        </p>
        <Button onClick={view.onRetry}>{t('retry')}</Button>
      </div>
    );
  else if (!ready)
    body = (
      <div aria-busy="true" className="flex flex-col gap-3 p-4">
        <output className="sr-only">{t('loading')}</output>
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-11" />
        ))}
      </div>
    );
  else if (ready.rows.length === 0)
    body = <p className="p-4 text-body text-text-2">{ready.counts.all === 0 ? t('empty') : t('table.noMatch')}</p>;
  else body = <Rows ready={ready} />;
  return (
    <div className="flex flex-col gap-3 lg:sticky lg:top-4 lg:self-start">
      <Card flush contentClassName="flex flex-col">
        <div className="flex flex-col gap-3 border-b border-border p-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-display text-card text-text">{t('table.heading')}</h3>
            {ready && (
              <ToolbarSelect
                label={t('table.sort')}
                value={ready.sort}
                options={SORTS.map((s) => ({ value: s, label: t(s === 'gap' ? 'table.sortGap' : 'table.sortName') }))}
                onValueChange={(value) => ready.onSort(SORTS.find((s) => s === value) ?? 'gap')}
              />
            )}
          </div>
          {ready && (
            <ToolbarSearch
              label={t('table.search')}
              value={ready.query}
              onChange={(e) => ready.onQuery(e.target.value)}
            />
          )}
          {ready && asks && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Checkbox
                checked={ready.scope > 0 && ready.selectedRows.length >= ready.scope}
                disabled={ready.scope === 0}
                onChange={ready.onToggleScope}
                label={<span className="text-meta">{t('table.selectScope', { count: ready.scope })}</span>}
              />
              <span aria-live="polite" className="text-meta text-text-2">
                {t('table.selected', { count: ready.selectedRows.length })}
              </span>
              {ready.selectedRows.length > 0 && (
                <Button variant="ghost" size="compact" onClick={ready.onClearSelection}>
                  {t('table.clear')}
                </Button>
              )}
            </div>
          )}
        </div>
        {body}
      </Card>
      {ready && ready.total > 0 && <Pager ready={ready} />}
    </div>
  );
}

function Rows({ ready }: { ready: EvidenceMatrixView }) {
  const t = useTranslations('jobEvidence');
  return (
    <ul aria-label={t('caption')} className="m-0 flex list-none flex-col p-0">
      {ready.rows.map((row) => (
        <Item key={row.personId} row={row} ready={ready} />
      ))}
    </ul>
  );
}

function Item({ row, ready }: { row: ScoredRow; ready: EvidenceMatrixView }) {
  const t = useTranslations('jobEvidence');
  const name = row.name ?? t('unnamed');
  const isActive = ready.active?.personId === row.personId;
  const ticked = ready.selectedRows.some((r) => r.personId === row.personId);
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === ' ') {
      event.preventDefault();
      if (selectable(ready.columns, row)) ready.onToggleRow(row.personId);
      return;
    }
    // shortcut: the arrows stop at the first and last row of a page, the pager changes pages; chain pages if asked.
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const buttons = [
      ...(event.currentTarget.closest('ul')?.querySelectorAll<HTMLButtonElement>('button[data-row]') ?? []),
    ];
    const next = buttons[buttons.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)];
    if (!next?.dataset.row) return;
    ready.onActive(next.dataset.row);
    next.focus();
  };
  return (
    <li className={`flex items-start border-b border-border last:border-b-0 ${isActive ? 'bg-surface-subtle' : ''}`}>
      {ready.requests && (
        <span className="flex w-11 shrink-0 justify-center pt-3">
          {selectable(ready.columns, row) && (
            <Checkbox
              checked={ticked}
              onChange={() => ready.onToggleRow(row.personId)}
              label={<span className="sr-only">{t('select', { name })}</span>}
            />
          )}
        </span>
      )}
      <button
        type="button"
        data-row={row.personId}
        aria-current={isActive || undefined}
        tabIndex={isActive ? 0 : -1}
        onClick={() => ready.onOpen(row.personId)}
        onKeyDown={onKeyDown}
        onKeyUp={(event) => event.key === ' ' && event.preventDefault()}
        className={`flex min-h-11 min-w-0 flex-1 items-center gap-3 p-3 text-start ${ready.requests ? 'ps-0' : ''} ${isActive ? 'border-s-2 border-action' : 'border-s-2 border-transparent'}`}
      >
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-subtle text-meta font-bold text-text inset-ring inset-ring-border"
        >
          {initialsOf(row.name ?? '') || '?'}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <b className="truncate text-text">{name}</b>
          <CoverageBar row={row} />
          <span className="text-meta text-text-2">
            {t('table.rowFacts', {
              backed: t('percent', { value: row.backed }),
              cvOnly: t('percent', { value: row.toVerify }),
            })}
          </span>
          {ready.requests && (
            <span className="self-start">
              <RequestChip row={row} />
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function Pager({ ready }: { ready: EvidenceMatrixView }) {
  const t = useTranslations('jobEvidence');
  const from = ready.page * PAGE_SIZE + 1;
  return (
    <nav
      aria-label={t('table.pages')}
      className="flex flex-wrap items-center justify-between gap-3 text-meta text-text-2"
    >
      <span aria-live="polite">
        {t('table.range', {
          from: Math.min(from, ready.total),
          to: Math.min(from + ready.rows.length - 1, ready.total),
          total: ready.total,
        })}
        {ready.pages > 1 && ` · ${t('table.page', { page: ready.page + 1, pages: ready.pages })}`}
      </span>
      {ready.pages > 1 && (
        <span className="flex items-center gap-1">
          <Button
            size="iconOnly"
            variant="ghost"
            aria-label={t('table.previous')}
            disabled={ready.page === 0}
            onClick={() => ready.onPage(ready.page - 1)}
          >
            <ChevronLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
          </Button>
          <Button
            size="iconOnly"
            variant="ghost"
            aria-label={t('table.nextPage')}
            disabled={ready.page >= ready.pages - 1}
            onClick={() => ready.onPage(ready.page + 1)}
          >
            <ChevronRight aria-hidden="true" className="size-4 rtl:rotate-180" />
          </Button>
        </span>
      )}
    </nav>
  );
}
