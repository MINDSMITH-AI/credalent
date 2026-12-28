'use client';

import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Card, Pager, SuccessBanner } from '@credalent/ui';
import type { ModelChange } from '@credalent/ops';
import type { ReactNode } from 'react';
import { MODEL_PAGE_SIZE } from '../domain/modelChanges.ts';

// AIV-P5-073: "Model change log" from the AQuality artboard: one card, each entry a version and day over its sentence,
// newest first. Deviations, each with its reason:
// - "Add a change", and "Correct" on each entry, which the artboard does not draw (the ticket: a person writes it);
// - ten entries a page with the shared pager, since the log only grows (AGENTS.md 4); the artboard wins over the table
//   rule, so it stays a list;
// - the card sits last, under the AI eval results (AIV-P1-741), not beside fairness checks, which are not built (#1385).

/** A release day as the log writes it: "4 Nov"; the version beside it carries the year. */
export function useReleaseDay() {
  const format = useFormatter();
  return (date: string) =>
    format.dateTime(new Date(`${date}T00:00:00Z`), { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function ModelChangeLog({
  entries,
  page,
  onPage,
  added,
  add,
  renderCorrect,
}: {
  entries: ModelChange[];
  page: number;
  onPage: (page: number) => void;
  /** The version just added, or null. */
  added: string | null;
  /** The "Add a change" button and dialog, for a role that may write. */
  add?: ReactNode;
  renderCorrect?: (entry: ModelChange) => ReactNode;
}) {
  const t = useTranslations('ops.quality.modelLog');
  const day = useReleaseDay();
  const pages = Math.max(1, Math.ceil(entries.length / MODEL_PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  return (
    <section aria-labelledby="model-log">
      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="model-log" className="font-display text-section text-text">
            {t('title')}
          </h2>
          {add}
        </div>
        <SuccessBanner>{added && t('added', { version: added })}</SuccessBanner>
        {entries.length === 0 ? (
          <p className="text-body text-text-2">{t('empty')}</p>
        ) : (
          <ul>
            {entries.slice(at * MODEL_PAGE_SIZE, (at + 1) * MODEL_PAGE_SIZE).map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-start justify-between gap-3 border-t border-border py-2.5"
              >
                <div className="min-w-0 flex-1 basis-72">
                  <p className="font-bold tabular-nums">
                    {t('heading', { version: entry.version, date: day(entry.releasedOn) })}
                  </p>
                  <p className="text-meta break-words text-text-2">{entry.sentence}</p>
                </div>
                {renderCorrect?.(entry)}
              </li>
            ))}
          </ul>
        )}
        <Pager
          page={at}
          pages={pages}
          onPage={onPage}
          label={t('pager.label')}
          previousLabel={t('pager.previous')}
          nextLabel={t('pager.next')}
          status={t('pager.status', { page: at + 1, pages })}
        />
      </Card>
    </section>
  );
}
