'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Chip,
  DataTable,
  IconButton,
  StatusBadge,
  type DataTableColumn,
  type StatusBadgeStatus,
} from '@credalent/ui';
import { Archive, ArrowRightLeft, Check, Copy, FilePen, Pencil, Plus, TriangleAlert } from 'lucide-react';
import { competencyUseKey, type Use } from '@credalent/jobs';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type {
  CompetencyRow,
  DraftModel,
  EditorViewModel,
  EntryStatus,
  HintRow,
  JobTypeRow,
  PackRow,
  RegionRow,
  StateTarget,
} from '../domain/catalogueEditor.ts';
import { usageOf } from '../domain/catalogueEditor.ts';
import { LEVELS } from '../domain/catalogueForm.ts';
import {
  competencyEditHref,
  competencyNewHref,
  jobTypeEditHref,
  MASTER_DATA,
  masterDataHref,
  packEditHref,
  packHref,
  type MasterDataList,
} from '../domain/masterData.ts';
import { RefusalText } from './CatalogueFormParts.tsx';
import { CatalogueStateDialog } from './CatalogueStateDialog.tsx';
import { UsageCell } from './UsageCell.tsx';

/*
 * Master data (AIV-P2-045 to 047, 059, 136; a save is live at once): one table per list, with a pack's competencies as its
 * sub-items. From the console spec's table rules (operator-console.md); there is no artboard for these tables.
 */

const BADGES: Record<Exclude<EntryStatus, 'draft' | 'deprecated' | 'archived'>, StatusBadgeStatus> = {
  live: 'supported',
  changed: 'needsValidation',
  new: 'informational',
};

// Draft, deprecated and archived: a neutral chip with an icon beside the word, never colour alone.
const STATE_ICONS = {
  draft: <FilePen aria-hidden="true" className="size-3.5 shrink-0" />,
  deprecated: <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />,
  archived: <Archive aria-hidden="true" className="size-3.5 shrink-0" />,
};

/** The entry's status with its icon and word, never colour alone. */
export function EntryStatusBadge({ status }: { status: EntryStatus }) {
  const t = useTranslations('ops.catalogue.editor.status');
  return status === 'draft' || status === 'deprecated' || status === 'archived' ? (
    <Chip icon={STATE_ICONS[status]}>{t(status)}</Chip>
  ) : (
    <StatusBadge status={BADGES[status]} label={t(status)} />
  );
}

/** The four lists, on every master data page. */
export function MasterDataTabs({ current }: { current?: MasterDataList }) {
  const t = useTranslations('ops.catalogue.lists');
  return (
    <nav aria-label={t('label')}>
      <ul className="flex flex-wrap gap-1 border-b border-border">
        {MASTER_DATA.map((list) => (
          <li key={list}>
            <Link
              href={masterDataHref(list) as Route}
              aria-current={list === current ? 'page' : undefined}
              className="inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-body text-text-2 hover:text-text aria-[current=page]:border-action aria-[current=page]:font-bold aria-[current=page]:text-text pointer-coarse:min-h-11"
            >
              {t(`names.${list}`)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export const muted = (value: string) => <span className="text-text-2">{value}</span>;
export const keyText = (value: string) => <span className="font-mono text-meta text-text-2">{value}</span>;
export const strong = (value: string) => <span className="font-bold">{value}</span>;

/** Edit (a page form) and Change state; nothing is deleted, an entry leaves by a state change. */
export function RowActions({ name, editHref, onState }: { name: string; editHref: string; onState: () => void }) {
  const t = useTranslations('ops.catalogue.editor');
  return (
    <div className="flex justify-end gap-1">
      <Link
        href={editHref as Route}
        aria-label={t('editNamed', { name })}
        title={t('editNamed', { name })}
        className={buttonClassName('secondary', 'iconOnly')}
      >
        <Pencil aria-hidden="true" className="size-4" />
      </Link>
      <IconButton
        label={t('state.changeNamed', { name })}
        icon={<ArrowRightLeft aria-hidden="true" className="size-4" />}
        onClick={onState}
      />
    </div>
  );
}

export type T = ReturnType<typeof useTranslations<'ops.catalogue'>>;
type TP = ReturnType<typeof useTranslations<'proficiency'>>;

/** The status column every list ends with, then its actions while a draft is open; a retired row has none. */
export const endColumns = <Row extends { status: EntryStatus }>(
  t: T,
  actions: ((row: Row) => ReactNode) | undefined,
): DataTableColumn<Row>[] => [
  { id: 'status', header: t('columns.status'), cell: (row) => <EntryStatusBadge status={row.status} /> },
  ...(actions
    ? [
        {
          id: 'actions',
          header: t('columns.actions'),
          actions: true,
          cell: (row: Row) => row.status !== 'archived' && actions(row),
        },
      ]
    : []),
];

/** One list: its heading, its add button and its table. */
export function List<Row>({
  title,
  hint,
  add,
  columns,
  rows,
  getRowId,
  empty,
}: {
  title: string;
  hint?: string;
  add?: { label: string; name?: string; href: string } | undefined;
  columns: DataTableColumn<Row>[];
  rows: Row[];
  getRowId: (row: Row) => string;
  empty: string;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-body font-bold text-text">{title}</h2>
        {add && (
          <Link
            href={add.href as Route}
            aria-label={add.name}
            title={add.name ?? add.label}
            className={buttonClassName('secondary')}
          >
            <Plus aria-hidden="true" className="size-4" />
            {add.label}
          </Link>
        )}
      </div>
      {hint && <p className="text-meta text-text-2">{hint}</p>}
      <DataTable caption={title} columns={columns} rows={rows} getRowId={getRowId} emptyMessage={empty} />
    </section>
  );
}

/** "Used by" (AIV-P1-555): workspaces and jobs, counted over every workspace, with the basis said in the header. */
export const usageColumn = <Row,>(
  t: T,
  of: (row: Row) => { use: Use | null; dependents: number },
): DataTableColumn<Row> => ({
  id: 'usage',
  header: t('usage.header'),
  basis: { kind: 'observed', label: t('usage.observed') },
  cell: (row) => <UsageCell {...of(row)} />,
});

const starterList = (row: JobTypeRow) => (
  <ul>
    {row.starters.map((name) => (
      <li key={name}>{name}</li>
    ))}
  </ul>
);

const jobTypeColumns = (t: T, view: EditorViewModel): DataTableColumn<JobTypeRow>[] => [
  { id: 'name', header: t('columns.jobType'), cell: (row) => strong(row.label) },
  { id: 'key', header: t('editor.fields.key'), cell: (row) => keyText(row.key) },
  { id: 'evidence', header: t('evidence'), cell: (row) => muted(row.evidence) },
  { id: 'starters', header: t('columns.starters'), cell: starterList },
  usageColumn(t, (row) => ({ use: usageOf(view.draft, 'jobTypes', row.key), dependents: row.dependents })),
  ...endColumns<JobTypeRow>(t, (row) => (
    <RowActions
      name={row.label}
      editHref={jobTypeEditHref(row.key)}
      onState={() => view.onChangeState({ entry: 'jobType', jobTypeKey: row.key }, row.label, row.status)}
    />
  )),
];

export function JobTypesTable({ draft, view }: { draft: DraftModel; view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue');
  return (
    <List
      title={t('lists.names.job-types')}
      add={{ label: t('editor.addJobType'), href: masterDataHref('job-types') + '/new' }}
      columns={jobTypeColumns(t, view)}
      rows={draft.jobTypeEntries}
      getRowId={(row) => row.key}
      empty={t('empty')}
    />
  );
}

const live = (rows: readonly { status: EntryStatus }[]) => rows.filter((r) => r.status !== 'archived').length;

const packLink = (row: PackRow) => (
  <Link
    href={packHref(row.key) as Route}
    className="inline-flex min-h-11 items-center font-bold text-text underline underline-offset-2 pointer-coarse:min-h-11"
  >
    {row.label}
  </Link>
);

const packColumns = (t: T, view: EditorViewModel): DataTableColumn<PackRow>[] => [
  { id: 'name', header: t('columns.pack'), cell: packLink },
  { id: 'key', header: t('editor.fields.key'), cell: (row) => keyText(row.key) },
  { id: 'competencies', header: t('columns.competencies'), numeric: true, cell: (row) => live(row.competencies) },
  usageColumn(t, (row) => ({ use: usageOf(view.draft, 'packs', row.key), dependents: 0 })),
  ...endColumns<PackRow>(t, (row) => (
    <RowActions
      name={row.label}
      editHref={packEditHref(row.key)}
      onState={() => view.onChangeState({ entry: 'pack', packKey: row.key }, row.label, row.status)}
    />
  )),
];

export function PacksTable({ draft, view }: { draft: DraftModel; view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue');
  return (
    <List
      title={t('lists.names.industry-packs')}
      add={{ label: t('editor.addPack'), href: masterDataHref('industry-packs') + '/new' }}
      columns={packColumns(t, view)}
      rows={draft.packs}
      getRowId={(row) => row.key}
      empty={t('empty')}
    />
  );
}

/** A competency's own columns. */
const entryColumns = (t: T, tp: TP, draft: DraftModel, pack: string): DataTableColumn<CompetencyRow>[] => {
  const labels = (keys: readonly string[]) =>
    keys.map((key) => draft.jobTypeEntries.find((j) => j.key === key)?.label ?? key).join(', ');
  return [
    {
      id: 'name',
      header: t('columns.competency'),
      cell: (row) => (
        <div className="flex flex-col gap-1">
          {strong(row.name)}
          {muted(row.meaning)}
        </div>
      ),
    },
    {
      id: 'evidence',
      header: t('evidence'),
      cell: (row) => (
        <div className="flex flex-col gap-1">
          <span>{row.evidence}</span>
          <details className="text-meta text-text-2">
            <summary className="min-h-11 cursor-pointer content-center pointer-coarse:min-h-11">
              {t('columns.levels')}
            </summary>
            {LEVELS.map(
              (level) =>
                row.levels[level] && (
                  <p key={level}>
                    <span className="font-bold">{tp('level', { level })}</span> {row.levels[level]}
                  </p>
                ),
            )}
          </details>
        </div>
      ),
    },
    {
      id: 'appliesTo',
      header: t('editor.fields.appliesTo'),
      cell: (row) => (
        <div className="flex flex-col gap-1 text-meta text-text-2">
          <span>{labels(row.appliesTo)}</span>
          {row.core.length > 0 && <span>{t('editor.coreFor', { jobTypes: labels(row.core) })}</span>}
        </div>
      ),
    },
    usageColumn<CompetencyRow>(t, (row) => ({
      use: usageOf(draft, 'competencies', competencyUseKey(pack, row.name)),
      dependents: 0,
    })),
    {
      id: 'level',
      header: t('editor.fields.levelNeeded'),
      cell: (row) => (
        <div className="flex flex-wrap gap-1">
          <Chip>{t('desirable')}</Chip>
          <Chip>{t('levelNeeded', { level: tp('level', { level: row.levelNeeded }) })}</Chip>
        </div>
      ),
    },
  ];
};

const competencyActions = (view: EditorViewModel, pack: string) => (row: CompetencyRow) => (
  <RowActions
    name={row.name}
    editHref={competencyEditHref(pack, row.position)}
    onState={() =>
      view.onChangeState({ entry: 'competency', packKey: pack, position: row.position }, row.name, row.status)
    }
  />
);

/** One pack's sub-items: its competencies. */
export function PackDetail({ draft, pack, view }: { draft: DraftModel; pack: PackRow; view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue');
  const tp = useTranslations('proficiency');
  const editable = pack.status === 'archived' ? undefined : view;
  return (
    <div className="flex flex-col gap-6">
      {/* The internal key is meta, not a heading: a label, the key and a copy button (D-25). */}
      <div className="flex flex-wrap items-center gap-2 text-meta text-text-2">
        <EntryStatusBadge status={pack.status} />
        <span>{t('editor.keyLabel')}</span>
        {keyText(pack.key)}
        <IconButton
          label={t(view.copiedKey === pack.key ? 'editor.keyCopied' : 'editor.copyKey', { key: pack.key })}
          icon={
            view.copiedKey === pack.key ? (
              <Check aria-hidden="true" className="size-4" />
            ) : (
              <Copy aria-hidden="true" className="size-4" />
            )
          }
          onClick={() => view.onCopyKey(pack.key)}
        />
      </div>
      <List
        title={t('columns.competencies')}
        add={
          editable && {
            label: t('editor.addCompetency'),
            name: t('editor.addCompetencyTo', { name: pack.label }),
            href: competencyNewHref(pack.key),
          }
        }
        columns={[
          ...entryColumns(t, tp, draft, pack.key),
          ...endColumns<CompetencyRow>(t, editable && competencyActions(editable, pack.key)),
        ]}
        rows={pack.competencies}
        getRowId={(row) => String(row.position)}
        empty={t('editor.noCompetencies')}
      />
    </div>
  );
}

/** The state change of a region or a regional hint: no edit form, no usage count (AIV-P1-568). */
const stateOnly = <Row extends { status: EntryStatus }>(
  t: T,
  name: (row: Row) => string,
  target: (row: Row) => StateTarget,
  view: EditorViewModel,
) =>
  endColumns<Row>(t, (row) => (
    <div className="flex justify-end">
      <IconButton
        label={t('editor.state.changeNamed', { name: name(row) })}
        icon={<ArrowRightLeft aria-hidden="true" className="size-4" />}
        onClick={() => view.onChangeState(target(row), name(row), row.status)}
      />
    </div>
  ));

/** The regions list with a Change state each, and below it the regional hints (AIV-P1-568). Add and edit come later. */
export function RegionsTables({ draft, view }: { draft: DraftModel; view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue');
  const regionColumns: DataTableColumn<RegionRow>[] = [
    { id: 'name', header: t('columns.region'), cell: (row) => strong(row.label) },
    { id: 'key', header: t('editor.fields.key'), cell: (row) => keyText(row.key) },
    { id: 'hints', header: t('columns.hints'), numeric: true, cell: (row) => row.hints },
    ...stateOnly<RegionRow>(
      t,
      (row) => row.label,
      (row) => ({ entry: 'region', region: row.key }),
      view,
    ),
  ];
  const hintColumns: DataTableColumn<HintRow>[] = [
    { id: 'name', header: t('columns.hint'), cell: (row) => strong(row.name) },
    { id: 'pack', header: t('columns.pack'), cell: (row) => muted(row.packLabel) },
    { id: 'region', header: t('columns.region'), cell: (row) => muted(row.regionLabel) },
    ...stateOnly<HintRow>(
      t,
      (row) => row.name,
      (row) => ({ entry: 'regionalHint', packKey: row.packKey, region: row.region, position: row.position }),
      view,
    ),
  ];
  return (
    <div className="flex flex-col gap-8">
      <List
        title={t('lists.names.regions')}
        columns={regionColumns}
        rows={draft.regionEntries}
        getRowId={(row) => row.key}
        empty={t('empty')}
      />
      <List
        title={t('editor.regionalHints')}
        columns={hintColumns}
        rows={draft.hintEntries}
        getRowId={(row) => `${row.packKey}:${row.region}:${row.position}`}
        empty={t('empty')}
      />
    </div>
  );
}

/** A master data page's table with the refusal outside a form and the state dialog. */
export function CatalogueEditor({ view, children }: { view: EditorViewModel; children?: ReactNode }) {
  const t = useTranslations('ops.catalogue');
  return (
    <div className="flex flex-col gap-6">
      {!view.stateForm && view.error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-body font-bold text-err-text">
          <RefusalText error={view.error} />
          {view.error.error === 'stale' && <Button onClick={view.onReload}>{t('editor.reload')}</Button>}
        </div>
      )}
      {children}
      <CatalogueStateDialog view={view} />
    </div>
  );
}
