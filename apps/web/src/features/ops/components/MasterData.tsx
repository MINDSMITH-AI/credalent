'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { SEED_ACTOR } from '@credalent/jobs';
import { DataTable, type DataTableColumn } from '@credalent/ui';
import type { EvalRunRow } from '../domain/masterData.ts';
import { EvalStatusBadge } from './CatalogueEval.tsx';

function AskedAt({ at }: { at: Date }) {
  const t = useTranslations('ops.catalogue.history');
  const zone = zoneLabel(useTimeZone());
  return <span className="whitespace-nowrap">{t('publishedAt', { at, zone })}</span>;
}

const runColumns = (
  t: ReturnType<typeof useTranslations<'ops.catalogue.runs'>>,
  timeZone: string,
): DataTableColumn<EvalRunRow>[] => [
  {
    id: 'requestedAt',
    header: t('columns.requestedAt', { timeZone: zoneLabel(timeZone) }),
    cell: (row) => <AskedAt at={row.requestedAt} />,
  },
  {
    id: 'requestedBy',
    header: t('columns.requestedBy'),
    cell: (row) =>
      row.requesterName ?? (
        <span className="text-text-2">{t(row.requestedBy === SEED_ACTOR ? 'system' : 'unknown')}</span>
      ),
  },
  {
    id: 'draft',
    header: t('columns.draft'),
    nowrap: true,
    cell: (row) => (row.version === null ? t('discarded') : t('version', { version: row.version })),
  },
  { id: 'status', header: t('columns.status'), nowrap: true, cell: (row) => <EvalStatusBadge status={row.status} /> },
  { id: 'tokens', header: t('columns.tokens'), numeric: true, nowrap: true, cell: (row) => row.tokens },
];

/** Past eval runs, read-only: they gate publishing, so nobody adds or deletes one by hand. */
export function EvalRuns({ runs }: { runs: EvalRunRow[] }) {
  const t = useTranslations('ops.catalogue.runs');
  const tc = useTranslations('tableCards');
  const timeZone = useTimeZone();
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-section text-text">{t('title')}</h2>
      <DataTable
        caption={t('title')}
        columns={runColumns(t, timeZone ?? '')}
        stackBelow={{
          title: 'requestedAt',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={runs}
        getRowId={(row) => row.id}
        emptyMessage={t('empty')}
      />
    </section>
  );
}
