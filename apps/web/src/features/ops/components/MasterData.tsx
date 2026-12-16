'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { SEED_ACTOR } from '@credalent/jobs';
import { DataTable, type DataTableColumn } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { DraftModel, EditorViewModel } from '../domain/catalogueEditor.ts';
import { masterDataHref, overviewRows, type EvalRunRow, type MasterDataSection } from '../domain/masterData.ts';
import { JobTypesTable, PackDetail, PacksTable, RegionsTables } from './CatalogueEditor.tsx';
import { EvalStatusBadge } from './CatalogueEval.tsx';
import { SkillsTable } from './Skills.tsx';

/** The page's content for its section. */
export function MasterDataSectionView({
  section,
  draft,
  view,
  evalPanel,
  runs,
  pendingSkills = 0,
}: {
  section: MasterDataSection;
  draft: DraftModel;
  view: EditorViewModel;
  /** The live version's eval, on the evaluations page. */
  evalPanel?: ReactNode;
  runs?: EvalRunRow[] | undefined;
  pendingSkills?: number;
}) {
  switch (section.name) {
    case 'overview':
      return <Overview draft={draft} evalRuns={runs?.length ?? 0} />;
    case 'job-types':
      return <JobTypesTable draft={draft} view={view} />;
    case 'industry-packs':
      return <PacksTable draft={draft} view={view} />;
    case 'skills':
      return <SkillsTable draft={draft} view={view} pending={pendingSkills} />;
    // Its own page, /ops/master-data/families (AIV-P1-556).
    case 'families':
      return null;
    case 'pack': {
      const pack = draft.packs.find((p) => p.key === section.key);
      return pack ? <PackDetail draft={draft} pack={pack} view={view} /> : null;
    }
    case 'regions':
      return <RegionsTables draft={draft} view={view} />;
    case 'evaluations':
      return (
        <div className="flex flex-col gap-6">
          {evalPanel}
          <EvalRuns runs={runs ?? []} />
        </div>
      );
  }
}

type OverviewRow = ReturnType<typeof overviewRows>[number];

const overviewColumns = (t: ReturnType<typeof useTranslations<'ops.catalogue'>>): DataTableColumn<OverviewRow>[] => [
  {
    id: 'list',
    header: t('columns.list'),
    cell: (row) => (
      <Link
        href={masterDataHref(row.list) as Route}
        className="inline-flex min-h-11 items-center font-bold text-text underline underline-offset-2 pointer-coarse:min-h-11"
      >
        {t(`lists.names.${row.list}`)}
      </Link>
    ),
  },
  { id: 'entries', header: t('columns.entries'), numeric: true, cell: (row) => row.entries },
  {
    id: 'subItems',
    header: t('columns.subItems'),
    cell: (row) => (
      <span className="text-text-2">{row.subItems ? t('lists.subItems', row.subItems) : t('lists.none')}</span>
    ),
  },
];

/** Every master data list with its entry count and sub-items. */
export function Overview({ draft, evalRuns }: { draft: DraftModel; evalRuns: number }) {
  const t = useTranslations('ops.catalogue');
  return (
    <DataTable
      caption={t('title')}
      columns={overviewColumns(t)}
      rows={overviewRows(draft, evalRuns)}
      getRowId={(row) => row.list}
      emptyMessage={t('empty')}
    />
  );
}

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
    cell: (row) => (row.version === null ? t('discarded') : t('version', { version: row.version })),
  },
  { id: 'status', header: t('columns.status'), cell: (row) => <EvalStatusBadge status={row.status} /> },
  { id: 'tokens', header: t('columns.tokens'), numeric: true, cell: (row) => row.tokens },
];

/** Past eval runs, read-only: they gate publishing, so nobody adds or deletes one by hand. */
export function EvalRuns({ runs }: { runs: EvalRunRow[] }) {
  const t = useTranslations('ops.catalogue.runs');
  const timeZone = useTimeZone();
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-body font-bold text-text">{t('title')}</h2>
      <DataTable
        caption={t('title')}
        columns={runColumns(t, timeZone ?? '')}
        rows={runs}
        getRowId={(row) => row.id}
        emptyMessage={t('empty')}
      />
    </section>
  );
}
