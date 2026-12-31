'use client';
// The review table's toolbar, above the table (AIV-P1-530; split out of RankingTable.tsx in the ranking redesign).
// Deviations: AIV-P1-209: "Export CSV" is a plain link beside Columns, which no artboard draws; it always exports the
// whole ranking, whatever the filters show.

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Checkbox,
  FilterTabs,
  Popover,
  Toolbar,
  ToolbarSearch,
  ToolbarSelect,
  buttonClassName,
} from '@credalent/ui';
import { Columns3 } from 'lucide-react';
import { HIDEABLE_COLUMNS, type HideableColumn, type RankingFilters, type StageOption } from '../domain/ranking.ts';
import { SUGGESTIONS, type Suggestion } from '../domain/simple.ts';

export type ToolbarView = {
  jobId: string;
  canExport?: true | undefined;
  assessed: number;
  counts: Record<Suggestion, number>;
  filters: RankingFilters;
  onFiltersChange: (change: Partial<RankingFilters>) => void;
  stages: StageOption[];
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
              ...view.stages.map((option) => ({
                value: option.value,
                label:
                  'interview' in option
                    ? t(`roundFilter.${option.interview.status}`, {
                        round: option.interview.roundName ?? t('roundNumber', { n: option.interview.round }),
                      })
                    : // Everyone listed is assessed, so the choice reads as their rows do (`shownStage`).
                      t(`stages.${option.value === 'assessing' ? 'assessed' : option.value}`),
              })),
            ]}
            onValueChange={(value) =>
              onFiltersChange({ stage: view.stages.find((s) => s.value === value)?.value ?? '' })
            }
          />
          <ToolbarSelect
            label={t('missingFilter')}
            value={filters.missing}
            options={[
              { value: '', label: t('missingAny') },
              ...view.missingChoices.map((name) => ({ value: name, label: name })),
            ]}
            onValueChange={(missing) => onFiltersChange({ missing })}
          />
          <Popover
            label={t('columnsLegend')}
            trigger={
              <Button variant="secondary">
                <Columns3 aria-hidden="true" className="size-4" />
                {t('columnsMenu')}
              </Button>
            }
          >
            <fieldset className="flex flex-col">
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
          </Popover>
          <ExportLink view={view} />
        </>
      }
    />
  );
}
