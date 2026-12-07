'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Chip, DataTable, StatusBadge, type DataTableColumn, type StatusBadgeStatus } from '@credalent/ui';
import { Pencil, Plus, Trash2, type LucideIcon } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import type {
  CompetencyRow,
  DraftModel,
  EditorViewModel,
  EntryStatus,
  HintRow,
  JobTypeRow,
  PackRow,
  RegionRow,
} from '../domain/catalogueEditor.ts';
import { MASTER_DATA, masterDataHref, packHref, type MasterDataList } from '../domain/masterData.ts';
import { CompetencyFormDialog, JobTypeFormDialog, PackFormDialog, RefusalText } from './CatalogueForms.tsx';

/*
 * Master data (AIV-P2-045 to 047, 059, 136; a save is live at once): one table per list, with a pack's competencies and regional hints as its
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
              className="inline-flex min-h-10 items-center border-b-2 border-transparent px-3 text-body text-text-2 hover:text-text aria-[current=page]:border-action aria-[current=page]:font-semibold aria-[current=page]:text-text pointer-coarse:min-h-11"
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
const strong = (value: string) => <span className="font-semibold">{value}</span>;

/** An icon button: the name is its accessible name and its hover title. */
function IconButton({ name, icon: Icon, onClick }: { name: string; icon: LucideIcon; onClick: () => void }) {
  return (
    <Button aria-label={name} title={name} onClick={onClick}>
      <Icon aria-hidden="true" className="size-4" />
    </Button>
  );
}

/** Edit and Delete. Delete is soft (the entry stays, marked "Deleted") and takes a second press. */
function RowActions({ name, onEdit, onDelete }: { name: string; onEdit: () => void; onDelete: () => void }) {
  const t = useTranslations('ops.catalogue.editor');
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <IconButton name={t('editNamed', { name })} icon={Pencil} onClick={onEdit} />
      <Button
        aria-label={t(confirming ? 'confirmRemoveNamed' : 'removeNamed', { name })}
        title={t(confirming ? 'confirmRemoveNamed' : 'removeNamed', { name })}
        onClick={() => (confirming ? onDelete() : setConfirming(true))}
        onBlur={() => setConfirming(false)}
      >
        {confirming ? t('confirmRemove') : <Trash2 aria-hidden="true" className="size-4" />}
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
    ? [{ id: 'actions', header: t('columns.actions'), cell: (row: Row) => row.status !== 'retired' && actions(row) }]
    : []),
];

/** One list: its heading, its add button while a draft is open, and its table. */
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
        <h2 className="text-body font-semibold text-text">{title}</h2>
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

const regionColumns = (t: T, view: EditorViewModel): DataTableColumn<RegionRow>[] => [
  { id: 'name', header: t('columns.region'), cell: (row) => strong(row.label) },
  { id: 'key', header: t('editor.fields.key'), cell: (row) => keyText(row.key) },
  ...endColumns<RegionRow>(t, (row) => (
    <RowActions
      name={row.label}
      onEdit={() => view.onEditRegion(row)}
      onDelete={() => void view.onRetireRegion(row.key)}
    />
  )),
];

export function RegionsTable({ draft, view }: { draft: DraftModel; view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue');
  return (
    <List
      title={t('lists.names.regions')}
      hint={t('editor.regionsHint')}
      add={{ label: t('editor.addRegion'), onClick: view.onAddRegion }}
      columns={regionColumns(t, view)}
      rows={draft.regions}
      getRowId={(row) => row.key}
      empty={t('empty')}
    />
  );
}

const live = (rows: readonly { status: EntryStatus }[]) => rows.filter((r) => r.status !== 'retired').length;

const packLink = (row: PackRow) => (
  <Link
    href={packHref(row.key) as Route}
    className="inline-flex min-h-10 items-center font-semibold text-text underline underline-offset-2 pointer-coarse:min-h-11"
  >
    {row.label}
  </Link>
);

const packColumns = (t: T, view: EditorViewModel): DataTableColumn<PackRow>[] => [
  { id: 'name', header: t('columns.pack'), cell: packLink },
  { id: 'key', header: t('editor.fields.key'), cell: (row) => keyText(row.key) },
  { id: 'competencies', header: t('columns.competencies'), numeric: true, cell: (row) => live(row.competencies) },
  { id: 'hints', header: t('columns.hints'), numeric: true, cell: (row) => live(row.hints) },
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

/** A competency's or regional hint's own columns. */
const entryColumns = <Row extends CompetencyRow | HintRow>(t: T, draft: DraftModel): DataTableColumn<Row>[] => {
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
            <summary className="min-h-10 cursor-pointer content-center pointer-coarse:min-h-11">
              {t('columns.levels')}
            </summary>
            {([1, 3, 5] as const).map((level) => (
              <p key={level}>
                <span className="font-semibold">{t('level', { level })}</span> {row.levels[level]}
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
          {'core' in row && row.core.length > 0 && <span>{t('editor.coreFor', { jobTypes: labels(row.core) })}</span>}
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

const hintActions = (view: EditorViewModel, pack: string) => (row: HintRow) => (
  <RowActions
    name={row.name}
    onEdit={() => view.onEditHint(pack, row)}
    onDelete={() => void view.onRetireHint(pack, row)}
  />
);

/** One pack's sub-items: its competencies, then its regional hints, a table per region. */
export function PackDetail({ draft, pack, view }: { draft: DraftModel; pack: PackRow; view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue');
  const editable = pack.status === 'retired' ? undefined : view;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        {keyText(pack.key)}
        <EntryStatusBadge status={pack.status} />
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
          ...entryColumns<CompetencyRow>(t, draft),
          ...endColumns<CompetencyRow>(t, editable && competencyActions(editable, pack.key)),
        ]}
        rows={pack.competencies}
        getRowId={(row) => String(row.position)}
        empty={t('editor.noCompetencies')}
      />
      {draft.regions.map((region) => {
        const names = { region: region.key, label: region.label };
        return (
          <List
            key={region.key}
            title={t('hintsFor', names)}
            add={
              editable && region.status !== 'retired'
                ? {
                    label: t('editor.addHint'),
                    name: t('editor.addHintTo', { ...names, name: pack.label }),
                    onClick: () => editable.onAddHint(pack.key, region.key),
                  }
                : undefined
            }
            columns={[
              ...entryColumns<HintRow>(t, draft),
              ...endColumns<HintRow>(t, editable && hintActions(editable, pack.key)),
            ]}
            rows={pack.hints.filter((h) => h.region === region.key)}
            getRowId={(row) => String(row.position)}
            empty={t('editor.noHints', names)}
          />
        );
      })}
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
        <div role="alert" className="flex flex-wrap items-center gap-2 text-body font-semibold text-err-text">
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
