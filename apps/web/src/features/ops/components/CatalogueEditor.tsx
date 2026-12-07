'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  Chip,
  DataTable,
  StatusBadge,
  type DataTableColumn,
  type StatusBadgeStatus,
} from '@credalent/ui';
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
  Refusal,
  RegionRow,
} from '../domain/catalogueEditor.ts';
import { MASTER_DATA, masterDataHref, packHref, type MasterDataList } from '../domain/masterData.ts';
import { CompetencyFormDialog, JobTypeFormDialog, PackFormDialog, RefusalText } from './CatalogueForms.tsx';

/*
 * Master data (AIV-P2-045 to 047, 059): one table per list, with a pack's competencies and regional hints as its
 * sub-items. From the console spec's table rules (operator-console.md); there is no artboard for these tables. Without
 * `view` (no draft open) every table is read-only.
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

/** No draft open: what recruiters see, and "Start a draft". */
export function StartDraft({
  version,
  pending,
  error,
  onStart,
}: {
  version: number;
  pending: boolean;
  error: Refusal | null;
  onStart: () => void;
}) {
  const t = useTranslations('ops.catalogue.editor');
  return (
    <Card className="flex flex-col gap-3">
      <p className="text-body text-text">{t('noDraft', { version })}</p>
      <div>
        <Button variant="primary" onClick={onStart} disabled={pending}>
          {pending ? t('starting') : t('start')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-body font-semibold text-err-text">
          <RefusalText error={error} />
        </p>
      )}
    </Card>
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

/** Edit, then Delete for an entry never published or Retire for a published one (ADR-013 point 6). */
function RowActions({
  name,
  removable,
  onEdit,
  onRetire,
}: {
  name: string;
  removable: boolean;
  onEdit: () => void;
  onRetire: () => void;
}) {
  const t = useTranslations('ops.catalogue.editor');
  // Delete cannot be undone, so it takes a second press; Retire is undone by discarding the draft.
  const [confirming, setConfirming] = useState(false);
  const action = removable ? (confirming ? 'confirmRemove' : 'remove') : 'retire';
  return (
    <div className="flex flex-wrap gap-2">
      <Button aria-label={t('editNamed', { name })} onClick={onEdit}>
        {t('edit')}
      </Button>
      <Button
        aria-label={t(`${action}Named`, { name })}
        onClick={() => (action === 'remove' ? setConfirming(true) : onRetire())}
        onBlur={() => setConfirming(false)}
      >
        {t(action)}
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
          <Button aria-label={add.name} onClick={add.onClick}>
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

const jobTypeColumns = (t: T, view: EditorViewModel | undefined): DataTableColumn<JobTypeRow>[] => [
  { id: 'name', header: t('columns.jobType'), cell: (row) => strong(row.label) },
  { id: 'key', header: t('editor.fields.key'), cell: (row) => keyText(row.key) },
  { id: 'evidence', header: t('evidence'), cell: (row) => muted(row.evidence) },
  { id: 'starters', header: t('columns.starters'), cell: starterList },
  ...endColumns<JobTypeRow>(
    t,
    view &&
      ((row) => (
        <RowActions
          name={row.label}
          removable={row.status === 'new'}
          onEdit={() => view.onEditJobType(row)}
          onRetire={() => void view.onRetireJobType(row.key)}
        />
      )),
  ),
];

export function JobTypesTable({ draft, view }: { draft: DraftModel; view?: EditorViewModel | undefined }) {
  const t = useTranslations('ops.catalogue');
  return (
    <List
      title={t('lists.names.job-types')}
      add={view && { label: t('editor.addJobType'), onClick: view.onAddJobType }}
      columns={jobTypeColumns(t, view)}
      rows={draft.jobTypeEntries}
      getRowId={(row) => row.key}
      empty={t('empty')}
    />
  );
}

const regionColumns = (t: T, view: EditorViewModel | undefined): DataTableColumn<RegionRow>[] => [
  { id: 'name', header: t('columns.region'), cell: (row) => strong(row.label) },
  { id: 'key', header: t('editor.fields.key'), cell: (row) => keyText(row.key) },
  ...endColumns<RegionRow>(
    t,
    view &&
      ((row) => (
        <RowActions
          name={row.label}
          removable={row.removable}
          onEdit={() => view.onEditRegion(row)}
          onRetire={() => void view.onRetireRegion(row.key)}
        />
      )),
  ),
];

export function RegionsTable({ draft, view }: { draft: DraftModel; view?: EditorViewModel | undefined }) {
  const t = useTranslations('ops.catalogue');
  return (
    <List
      title={t('lists.names.regions')}
      hint={t('editor.regionsHint')}
      add={view && { label: t('editor.addRegion'), onClick: view.onAddRegion }}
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

const packColumns = (t: T, view: EditorViewModel | undefined): DataTableColumn<PackRow>[] => [
  { id: 'name', header: t('columns.pack'), cell: packLink },
  { id: 'key', header: t('editor.fields.key'), cell: (row) => keyText(row.key) },
  { id: 'competencies', header: t('columns.competencies'), numeric: true, cell: (row) => live(row.competencies) },
  { id: 'hints', header: t('columns.hints'), numeric: true, cell: (row) => live(row.hints) },
  ...endColumns<PackRow>(
    t,
    view &&
      ((row) => (
        <RowActions
          name={row.label}
          removable={row.removable}
          onEdit={() => view.onEditPack(row)}
          onRetire={() => void view.onRetire(row.key)}
        />
      )),
  ),
];

export function PacksTable({ draft, view }: { draft: DraftModel; view?: EditorViewModel | undefined }) {
  const t = useTranslations('ops.catalogue');
  return (
    <List
      title={t('lists.names.industry-packs')}
      add={view && { label: t('editor.addPack'), onClick: view.onAddPack }}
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
    removable={row.removable}
    onEdit={() => view.onEditCompetency(pack, row)}
    onRetire={() => void view.onRetire(pack, row.position)}
  />
);

const hintActions = (view: EditorViewModel, pack: string) => (row: HintRow) => (
  <RowActions
    name={row.name}
    removable={row.removable}
    onEdit={() => view.onEditHint(pack, row)}
    onRetire={() => void view.onRetireHint(pack, row)}
  />
);

/** One pack's sub-items: its competencies, then its regional hints, a table per region. */
export function PackDetail({
  draft,
  pack,
  view,
}: {
  draft: DraftModel;
  pack: PackRow;
  view?: EditorViewModel | undefined;
}) {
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

/** The open draft: its banner, the refusal outside a form, the page's table and the entry forms. */
export function CatalogueEditor({
  publishedVersion,
  view,
  actions,
  children,
}: {
  publishedVersion: number;
  view: EditorViewModel;
  /** The banner's Discard and "Review and publish" (AIV-P2-049). */
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const t = useTranslations('ops.catalogue');
  const formOpen = view.packForm !== null || view.competencyForm !== null || view.jobTypeForm !== null;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border-strong bg-surface-subtle p-4">
        <p className="text-body font-semibold text-text">{t('editor.banner', { version: publishedVersion })}</p>
        {actions}
      </div>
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
