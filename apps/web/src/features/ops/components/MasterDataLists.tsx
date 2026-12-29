'use client';

import { useTranslations } from '@credalent/i18n/react';
import { SKILL_CATEGORIES } from '@credalent/jobs';
import { DataTable, IconButton, type DataTableColumn } from '@credalent/ui';
import { ArrowRightLeft } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type {
  CompetencyRow,
  DraftModel,
  EditorViewModel,
  EntryStatus,
  HintRow,
  JobTypeRow,
  PackRow,
  PlatformCompetencyRow,
  RegionRow,
  SkillRow,
} from '../domain/catalogueEditor.ts';
import {
  competencyEditHref,
  jobTypeEditHref,
  packEditHref,
  packHref,
  platformCompetencyEditHref,
  skillEditHref,
  type MasterListModel,
} from '../domain/masterData.ts';
import { keyText, ListRowActions, MasterList, statusAndActions, strong } from './MasterList.tsx';

/*
 * Each master data list in the shared list layout (MasterList.tsx, AIV-P1-683): its own columns, Edit and the ⋯ menu.
 * Columns follow the owner's mockup (name, the list's facts, Key, Status, Actions); "Used by" counts of jobs stay on each
 * record's page and in its Change state dialog.
 * shortcut: names stay on one line and are not cut, so one far longer than today's 54 characters would make its table
 * scroll sideways; cut it with its full name in a tooltip when such a name is added.
 */

type T = ReturnType<typeof useTranslations<'ops.catalogue'>>;
type Props<Row> = { draft: DraftModel; view: EditorViewModel; list: MasterListModel<Row> };

const live = (rows: readonly { status: EntryStatus }[]) => rows.filter((r) => r.status !== 'archived').length;
/** Cut in a table narrower than its columns, so the ⋯ menu stays in the panel; the tooltip and Copy key hold it whole. */
const cutKey = (key: string) => (
  <span title={key} className="block md:max-w-28 md:truncate 2xl:max-w-none">
    {keyText(key)}
  </span>
);
const count = (n: number) => <span className="tabular-nums">{n}</span>;

export function JobTypesList({ draft, view, list }: Props<JobTypeRow>) {
  const t = useTranslations('ops.catalogue');
  const family = (key: string | null) =>
    key === null ? (
      <span className="text-text-2">{t('list.noFamily')}</span>
    ) : (
      (draft.familyOptions.find((f) => f.key === key)?.label ?? key)
    );
  const columns: DataTableColumn<JobTypeRow>[] = [
    { id: 'name', header: t('columns.jobType'), nowrap: true, cell: (row) => strong(row.label) },
    { id: 'family', header: t('list.columns.family'), nowrap: true, cell: (row) => family(row.family) },
    {
      id: 'competencies',
      header: t('columns.competencies'),
      numeric: true,
      nowrap: true,
      cell: (row) => count(row.defaults.length),
    },
    { id: 'key', header: t('editor.fields.key'), nowrap: true, cell: (row) => cutKey(row.key) },
    ...statusAndActions<JobTypeRow>(t, (row) => (
      <ListRowActions
        name={row.label}
        entryKey={row.key}
        edit={{ href: jobTypeEditHref(row.key) }}
        onState={() => view.onChangeState({ entry: 'jobType', jobTypeKey: row.key }, row.label, row.status)}
        view={view}
      />
    )),
  ];
  return (
    <MasterList
      fill
      kind="job-types"
      caption={t('lists.names.job-types')}
      columns={columns}
      list={list}
      getRowId={(row) => row.key}
    />
  );
}

export function CompetenciesList({ view, list }: Omit<Props<PlatformCompetencyRow>, 'draft'>) {
  const t = useTranslations('ops.catalogue');
  const columns: DataTableColumn<PlatformCompetencyRow>[] = [
    { id: 'name', header: t('columns.competency'), nowrap: true, cell: (row) => strong(row.name) },
    {
      id: 'usedBy',
      header: t('list.columns.usedBy'),
      cell: (row) => t('list.jobTypeCount', { count: row.jobTypes.length }),
    },
    {
      id: 'skills',
      header: t('list.columns.skills'),
      numeric: true,
      nowrap: true,
      cell: (row) => count(row.skills.length),
    },
    { id: 'key', header: t('editor.fields.key'), nowrap: true, cell: (row) => keyText(row.key) },
    ...statusAndActions<PlatformCompetencyRow>(t, (row) => (
      <ListRowActions
        name={row.name}
        entryKey={row.key}
        edit={{ href: platformCompetencyEditHref(row.key) }}
        onState={() => view.onChangeState({ entry: 'platformCompetency', competency: row.key }, row.name, row.status)}
        view={view}
      />
    )),
  ];
  return (
    <MasterList
      fill
      kind="competencies"
      caption={t('list.nouns.competencies', { count: 2 })}
      columns={columns}
      list={list}
      getRowId={(row) => row.key}
    />
  );
}

export function SkillsList({ view, list }: Omit<Props<SkillRow>, 'draft'>) {
  const t = useTranslations('ops.catalogue');
  const category = (c: SkillRow['category']) => t(`skills.form.categories.${c}`);
  const columns: DataTableColumn<SkillRow>[] = [
    { id: 'name', header: t('skills.columns.skill'), nowrap: true, cell: (row) => strong(row.name) },
    { id: 'category', header: t('skills.columns.category'), cell: (row) => category(row.category) },
    { id: 'key', header: t('editor.fields.key'), nowrap: true, cell: (row) => keyText(row.key) },
    ...statusAndActions<SkillRow>(t, (row) => (
      <ListRowActions
        name={row.name}
        entryKey={row.key}
        edit={{ href: skillEditHref(row.key) }}
        onState={() => view.onChangeState({ entry: 'skill', skill: row.key }, row.name, row.status)}
        view={view}
      />
    )),
  ];
  return (
    <MasterList
      fill
      kind="skills"
      caption={t('lists.names.skills')}
      columns={columns}
      list={list}
      getRowId={(row) => row.key}
      filter={{
        label: t('list.category'),
        all: t('list.allCategories'),
        options: SKILL_CATEGORIES.map((c) => ({ value: c, label: category(c) })),
      }}
    />
  );
}

const packLink = (row: PackRow) => (
  <Link
    href={packHref(row.key) as Route}
    className="text-body font-bold text-text underline underline-offset-2 hover:text-action-text"
  >
    {row.label}
  </Link>
);

export function PacksList({ view, list }: Omit<Props<PackRow>, 'draft'>) {
  const t = useTranslations('ops.catalogue');
  const columns: DataTableColumn<PackRow>[] = [
    { id: 'name', header: t('columns.pack'), cell: packLink },
    {
      id: 'competencies',
      header: t('columns.competencies'),
      numeric: true,
      cell: (row) => count(live(row.competencies)),
    },
    { id: 'key', header: t('editor.fields.key'), nowrap: true, cell: (row) => keyText(row.key) },
    ...statusAndActions<PackRow>(t, (row) => (
      <ListRowActions
        name={row.label}
        entryKey={row.key}
        edit={{ href: packEditHref(row.key) }}
        onState={() => view.onChangeState({ entry: 'pack', packKey: row.key }, row.label, row.status)}
        view={view}
      />
    )),
  ];
  return (
    <MasterList
      fill
      kind="industry-packs"
      caption={t('lists.names.industry-packs')}
      columns={columns}
      list={list}
      getRowId={(row) => row.key}
    />
  );
}

/** One industry kit's competencies; an archived kit's are read-only. */
export function KitCompetenciesList({ pack, view, list }: Omit<Props<CompetencyRow>, 'draft'> & { pack: PackRow }) {
  const t = useTranslations('ops.catalogue');
  const tp = useTranslations('proficiency');
  const columns: DataTableColumn<CompetencyRow>[] = [
    { id: 'name', header: t('columns.competency'), cell: (row) => strong(row.name) },
    {
      id: 'level',
      header: t('editor.fields.levelNeeded'),
      cell: (row) => tp('level', { level: row.levelNeeded }),
    },
    {
      id: 'appliesTo',
      header: t('list.columns.appliesTo'),
      cell: (row) => t('list.jobTypeCount', { count: row.appliesTo.length }),
    },
    ...statusAndActions<CompetencyRow>(
      t,
      pack.status === 'archived'
        ? undefined
        : (row) => (
            <ListRowActions
              name={row.name}
              edit={{ href: competencyEditHref(pack.key, row.position) }}
              onState={() =>
                view.onChangeState(
                  { entry: 'competency', packKey: pack.key, position: row.position },
                  row.name,
                  row.status,
                )
              }
              view={view}
            />
          ),
    ),
  ];
  return (
    <MasterList
      fill
      kind="kit"
      caption={t('columns.competencies')}
      columns={columns}
      list={list}
      getRowId={(row) => String(row.position)}
    />
  );
}

/** The regions, each with Change state in its ⋯ menu, and below them the regional hints (AIV-P1-568). */
export function RegionsList({ draft, view, list }: Props<RegionRow>) {
  const t = useTranslations('ops.catalogue');
  const columns: DataTableColumn<RegionRow>[] = [
    { id: 'name', header: t('columns.region'), cell: (row) => strong(row.label) },
    { id: 'key', header: t('editor.fields.key'), nowrap: true, cell: (row) => keyText(row.key) },
    ...statusAndActions<RegionRow>(t, (row) => (
      <ListRowActions
        name={row.label}
        entryKey={row.key}
        onState={() => view.onChangeState({ entry: 'region', region: row.key }, row.label, row.status)}
        view={view}
      />
    )),
  ];
  return (
    <div className="flex flex-col gap-6">
      <MasterList
        kind="regions"
        caption={t('lists.names.regions')}
        columns={columns}
        list={list}
        getRowId={(row) => row.key}
      />
      <HintsTable draft={draft} view={view} t={t} />
    </div>
  );
}

function HintsTable({ draft, view, t }: { draft: DraftModel; view: EditorViewModel; t: T }) {
  const tc = useTranslations('tableCards');
  const columns: DataTableColumn<HintRow>[] = [
    { id: 'name', header: t('columns.hint'), cell: (row) => strong(row.name) },
    { id: 'pack', header: t('columns.pack'), cell: (row) => row.packLabel },
    { id: 'region', header: t('columns.region'), cell: (row) => row.regionLabel },
    ...statusAndActions<HintRow>(t, (row) => (
      <div className="flex justify-end">
        <IconButton
          variant="ghost"
          label={t('editor.state.changeNamed', { name: row.name })}
          icon={<ArrowRightLeft aria-hidden="true" className="size-4" />}
          onClick={() =>
            view.onChangeState(
              { entry: 'regionalHint', packKey: row.packKey, region: row.region, position: row.position },
              row.name,
              row.status,
            )
          }
        />
      </div>
    )),
  ];
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-section text-text">{t('editor.regionalHints')}</h2>
      <DataTable
        caption={t('editor.regionalHints')}
        columns={columns}
        stackBelow={{
          title: 'name',
          action: 'actions',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        rows={draft.hintEntries}
        getRowId={(row) => `${row.packKey}:${row.region}:${row.position}`}
        emptyMessage={t('empty')}
      />
    </section>
  );
}
