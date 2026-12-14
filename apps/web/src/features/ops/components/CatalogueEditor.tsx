'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Chip,
  DataTable,
  IconButton,
  StatusBadge,
  type DataTableColumn,
  type StatusBadgeStatus,
} from '@credalent/ui';
import { Archive, Check, Copy, Pencil, Plus } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type {
  CompetencyRow,
  DraftModel,
  EditorViewModel,
  EntryStatus,
  JobTypeRow,
  PackRow,
} from '../domain/catalogueEditor.ts';
import { MASTER_DATA, masterDataHref, packHref, type MasterDataList } from '../domain/masterData.ts';
import { CompetencyFormDialog, JobTypeFormDialog, PackFormDialog, RefusalText } from './CatalogueForms.tsx';

/*
 * Master data (AIV-P2-045 to 047, 059, 136; a save is live at once): one table per list, with a pack's competencies as its
 * sub-items. From the console spec's table rules (operator-console.md); there is no artboard for these tables.
 */

const BADGES: Record<Exclude<EntryStatus, 'retired'>, StatusBadgeStatus> = {
  live: 'supported',
  changed: 'needsValidation',
  new: 'informational',
};

// Retired: an archive box, neutral ink, beside the word.
const RETIRED_ICON = (
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    aria-hidden="true"
    className="size-3.5 shrink-0"
  >
    <path d="M2.5 3.5h11v3h-11zM3.5 6.5v6h9v-6M6.5 9h3" />
  </svg>
);

/** The entry's status with its icon and word, never colour alone (Retired in neutral ink). */
export function EntryStatusBadge({ status }: { status: EntryStatus }) {
  const t = useTranslations('ops.catalogue.editor.status');
  return status === 'retired' ? (
    <Chip icon={RETIRED_ICON}>{t('retired')}</Chip>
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

const muted = (value: string) => <span className="text-text-2">{value}</span>;
const keyText = (value: string) => <span className="font-mono text-meta text-text-2">{value}</span>;
const strong = (value: string) => <span className="font-bold">{value}</span>;

/** Edit and Delete. Delete is soft (the entry stays, marked "Deleted") and takes a second press. */
function RowActions({ name, onEdit, onDelete }: { name: string; onEdit: () => void; onDelete: () => void }) {
  const t = useTranslations('ops.catalogue.editor');
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="flex justify-end gap-1">
      <IconButton
        label={t('editNamed', { name })}
        icon={<Pencil aria-hidden="true" className="size-4" />}
        onClick={onEdit}
      />
      {/* Not an IconButton: it turns into words while confirming; `title` names the icon until then. */}
      <Button
        size={confirming ? 'standard' : 'iconOnly'}
        aria-label={t(confirming ? 'confirmRemoveNamed' : 'removeNamed', { name })}
        title={t(confirming ? 'confirmRemoveNamed' : 'removeNamed', { name })}
        onClick={() => (confirming ? onDelete() : setConfirming(true))}
        onBlur={() => setConfirming(false)}
      >
        {confirming ? t('confirmRemove') : <Archive aria-hidden="true" className="size-4" />}
      </Button>
    </div>
  );
}

type T = ReturnType<typeof useTranslations<'ops.catalogue'>>;

/** The status column every list ends with, then its actions while a draft is open; a retired row has none. */
const endColumns = <Row extends { status: EntryStatus }>(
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
          cell: (row: Row) => row.status !== 'retired' && actions(row),
        },
      ]
    : []),
];

/** One list: its heading, its add button and its table. */
function List<Row>({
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
  add?: { label: string; name?: string; onClick: () => void } | undefined;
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
          <Button aria-label={add.name} title={add.name ?? add.label} onClick={add.onClick}>
            <Plus aria-hidden="true" className="size-4" />
            {add.label}
          </Button>
        )}
      </div>
      {hint && <p className="text-meta text-text-2">{hint}</p>}
      <DataTable caption={title} columns={columns} rows={rows} getRowId={getRowId} emptyMessage={empty} />
    </section>
  );
}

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
  ...endColumns<JobTypeRow>(t, (row) => (
    <RowActions
      name={row.label}
      onEdit={() => view.onEditJobType(row)}
      onDelete={() => void view.onRetireJobType(row.key)}
    />
  )),
];

export function JobTypesTable({ draft, view }: { draft: DraftModel; view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue');
  return (
    <List
      title={t('lists.names.job-types')}
      add={{ label: t('editor.addJobType'), onClick: view.onAddJobType }}
      columns={jobTypeColumns(t, view)}
      rows={draft.jobTypeEntries}
      getRowId={(row) => row.key}
      empty={t('empty')}
    />
  );
}

const live = (rows: readonly { status: EntryStatus }[]) => rows.filter((r) => r.status !== 'retired').length;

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
  ...endColumns<PackRow>(t, (row) => (
    <RowActions name={row.label} onEdit={() => view.onEditPack(row)} onDelete={() => void view.onRetire(row.key)} />
  )),
];

export function PacksTable({ draft, view }: { draft: DraftModel; view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue');
  return (
    <List
      title={t('lists.names.industry-packs')}
      add={{ label: t('editor.addPack'), onClick: view.onAddPack }}
      columns={packColumns(t, view)}
      rows={draft.packs}
      getRowId={(row) => row.key}
      empty={t('empty')}
    />
  );
}

/** A competency's own columns. */
const entryColumns = (t: T, draft: DraftModel): DataTableColumn<CompetencyRow>[] => {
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
            {([1, 3, 5] as const).map((level) => (
              <p key={level}>
                <span className="font-bold">{t('level', { level })}</span> {row.levels[level]}
              </p>
            ))}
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
    {
      id: 'level',
      header: t('editor.fields.levelNeeded'),
      cell: (row) => (
        <div className="flex flex-wrap gap-1">
          <Chip>{t('desirable')}</Chip>
          <Chip>{t('levelNeeded', { level: row.levelNeeded })}</Chip>
        </div>
      ),
    },
  ];
};

const competencyActions = (view: EditorViewModel, pack: string) => (row: CompetencyRow) => (
  <RowActions
    name={row.name}
    onEdit={() => view.onEditCompetency(pack, row)}
    onDelete={() => void view.onRetire(pack, row.position)}
  />
);

/** One pack's sub-items: its competencies. */
export function PackDetail({ draft, pack, view }: { draft: DraftModel; pack: PackRow; view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue');
  const editable = pack.status === 'retired' ? undefined : view;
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
            onClick: () => editable.onAddCompetency(pack.key),
          }
        }
        columns={[
          ...entryColumns(t, draft),
          ...endColumns<CompetencyRow>(t, editable && competencyActions(editable, pack.key)),
        ]}
        rows={pack.competencies}
        getRowId={(row) => String(row.position)}
        empty={t('editor.noCompetencies')}
      />
    </div>
  );
}

/** A master data page's table with the refusal outside a form and the entry forms. */
export function CatalogueEditor({ view, children }: { view: EditorViewModel; children?: ReactNode }) {
  const t = useTranslations('ops.catalogue');
  const formOpen = view.packForm !== null || view.competencyForm !== null || view.jobTypeForm !== null;
  return (
    <div className="flex flex-col gap-6">
      {!formOpen && view.error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-body font-bold text-err-text">
          <RefusalText error={view.error} />
          {view.error.error === 'stale' && <Button onClick={view.onReload}>{t('editor.reload')}</Button>}
        </div>
      )}
      {children}
      <JobTypeFormDialog view={view} />
      <PackFormDialog view={view} />
      <CompetencyFormDialog view={view} />
    </div>
  );
}
