'use client';
// The review table's toolbar, above the table (AIV-P1-530; split out of RankingTable.tsx in the ranking redesign).
// Deviations:
// - "Stage: all" and "Missing evidence: any" are native selects, and the Columns menu a disclosure of checkboxes: no
//   menu or popover component exists in @credalent/ui, and a native control keeps its keyboard path; Escape closes it
//   and returns focus to "Columns" (AIV-P1-165 §17);
// - AIV-P1-209: "Export CSV" is a plain link beside Columns, which no artboard draws; it always exports the whole
//   ranking, whatever the filters show.

import type { Stage } from '@credalent/intake';
import { useTranslations } from '@credalent/i18n/react';
import { Card, Checkbox, FilterTabs, Toolbar, ToolbarSearch, ToolbarSelect, buttonClassName } from '@credalent/ui';
import type { KeyboardEvent } from 'react';
import { HIDEABLE_COLUMNS, type HideableColumn, type RankingFilters } from '../domain/ranking.ts';
import { SUGGESTIONS, type Suggestion } from '../domain/simple.ts';

export type ToolbarView = {
  jobId: string;
  canExport?: true | undefined;
  assessed: number;
  counts: Record<Suggestion, number>;
  filters: RankingFilters;
  onFiltersChange: (change: Partial<RankingFilters>) => void;
  stages: Stage[];
  missingChoices: string[];
  hidden: HideableColumn[];
  onToggleColumn: (column: HideableColumn) => void;
};

/**
 * "Export CSV" (AIV-P1-209): a plain link, not a Next Link, as a prefetch would write an export to the audit log. It
 * always holds the whole ranking, whatever the filters show, so nobody is dropped silently; with no candidates it holds
 * the header only.
 */
export function ExportLink({ view }: { view: Pick<ToolbarView, 'jobId' | 'canExport'> }) {
  const t = useTranslations('ranking');
  if (!view.canExport) return null;
  return (
    <>
      <a
        href={`/app/jobs/${view.jobId}/ranking/export`}
        aria-describedby="ranking-export-hint"
        className={buttonClassName('secondary')}
      >
        {t('export.button')}
      </a>
      <span id="ranking-export-hint" className="sr-only">
        {t('export.hint')}
      </span>
    </>
  );
}

// One row for what narrows the list (AIV-P1-530): the buckets, then search, filters, columns and export.
export function RankingToolbar({ view }: { view: ToolbarView }) {
  const t = useTranslations('ranking');
  const { filters, onFiltersChange } = view;
  return (
    <Toolbar
      label={t('toolbar')}
      start={
        // AIV-P1-263: each bucket narrows the list shown; every row keeps its overall rank and nothing changes.
        <FilterTabs
          bare
          label={t('simple.filterLabel')}
          value={filters.suggestion}
          onValueChange={(value) => onFiltersChange({ suggestion: SUGGESTIONS.find((s) => s === value) ?? '' })}
          tabs={[
            { value: '', label: t('simple.filterAll'), count: view.assessed },
            ...SUGGESTIONS.map((s) => ({ value: s, label: t(`suggestion.${s}`), count: view.counts[s] })),
          ]}
        />
      }
      end={
        <>
          <ToolbarSearch
            label={t('search')}
            value={filters.query}
            onChange={(event) => onFiltersChange({ query: event.target.value })}
          />
          <ToolbarSelect
            label={t('stageFilter')}
            value={filters.stage}
            options={[
              { value: '', label: t('stageAll') },
              ...view.stages.map((stage) => ({ value: stage, label: t(`stages.${stage}`) })),
            ]}
            onValueChange={(value) => onFiltersChange({ stage: view.stages.find((s) => s === value) ?? '' })}
          />
          <div className="flex min-w-0 max-md:w-full md:max-w-sm">
            <ToolbarSelect
              label={t('missingFilter')}
              value={filters.missing}
              options={[
                { value: '', label: t('missingAny') },
                ...view.missingChoices.map((name) => ({ value: name, label: name })),
              ]}
              onValueChange={(missing) => onFiltersChange({ missing })}
            />
          </div>
          {/* shortcut: a native disclosure, so a click outside does not close it; use a menu component once
              @credalent/ui has one. */}
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape bubbles up from the
              summary and the checkboxes inside; the disclosure itself takes no other input */}
          <details className="relative" onKeyDown={closeOnEscape}>
            <summary className={buttonClassName('secondary')}>
              <svg {...icon} className="size-4">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M9 4v16M15 4v16" />
              </svg>
              {t('columnsMenu')}
            </summary>
            <Card tone="menu" className="absolute end-0 z-20 mt-1 min-w-56 max-md:start-0 max-md:end-auto">
              <fieldset className="flex flex-col px-2 py-1">
                <legend className="sr-only">{t('columnsLegend')}</legend>
                {HIDEABLE_COLUMNS.map((column) => (
                  <Checkbox
                    key={column}
                    checked={!view.hidden.includes(column)}
                    onChange={() => view.onToggleColumn(column)}
                    label={t(`columns.${column}`)}
                  />
                ))}
              </fieldset>
            </Card>
          </details>
          <ExportLink view={view} />
        </>
      }
    />
  );
}

// The artboard's icons (Candidates.dc.html): decorative, as the label names each control.
const icon = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

/** Escape closes the Columns menu and returns focus to its button (AIV-P1-165 §17). */
function closeOnEscape(event: KeyboardEvent<HTMLDetailsElement>) {
  const menu = event.currentTarget;
  if (event.key !== 'Escape' || !menu.open) return;
  menu.open = false;
  menu.querySelector('summary')?.focus();
}
