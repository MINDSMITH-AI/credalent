'use client';

import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Chip, type DataTableColumn } from '@credalent/ui';
import { ListChecks } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { DraftModel, EditorViewModel, SkillRow } from '../domain/catalogueEditor.ts';
import { skillEditHref, skillNewHref, skillReviewHref } from '../domain/masterData.ts';
import { endColumns, keyText, List, RowActions, strong, usageColumn, type T } from './CatalogueEditor.tsx';

/*
 * The Skills library (AIV-P1-558): one list of the skills of the live version, each with its category, aliases and the
 * number of competencies it is linked to. Usage is "not yet available": no job names a skill until AIV-P1-560. From the
 * console spec's table rules (operator-console.md); ArchIntelligence board 8 names the library but draws no table.
 */

const skillColumns = (t: T, view: EditorViewModel): DataTableColumn<SkillRow>[] => [
  {
    id: 'name',
    header: t('skills.columns.skill'),
    cell: (row) => (
      <div className="flex flex-col gap-1">
        {strong(row.name)}
        <span className="text-meta text-text-2">{row.description}</span>
      </div>
    ),
  },
  { id: 'key', header: t('editor.fields.key'), cell: (row) => keyText(row.key) },
  {
    id: 'category',
    header: t('skills.columns.category'),
    cell: (row) => <Chip>{t(`skills.form.categories.${row.category}`)}</Chip>,
  },
  {
    id: 'aliases',
    header: t('skills.columns.aliases'),
    cell: (row) =>
      row.aliases.length ? (
        <ul>
          {row.aliases.map((a) => (
            <li key={a.alias}>{a.alias}</li>
          ))}
        </ul>
      ) : (
        <span className="text-text-2">{t('skills.none')}</span>
      ),
  },
  { id: 'links', header: t('skills.columns.links'), numeric: true, cell: (row) => row.links.length },
  // Observed once a job can name a skill (AIV-P1-560): until then the cell says it is not available.
  usageColumn(t, () => ({ use: null, dependents: 0 })),
  ...endColumns<SkillRow>(t, (row) => (
    <RowActions
      name={row.name}
      editHref={skillEditHref(row.key)}
      onState={() => view.onChangeState({ entry: 'skill', skill: row.key }, row.name, row.status)}
    />
  )),
];

/** The Skills list, with "Add a skill" and the review queue of proposed ones. */
export function SkillsTable({ draft, view, pending }: { draft: DraftModel; view: EditorViewModel; pending: number }) {
  const t = useTranslations('ops.catalogue');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body text-text-2">{t('skills.intro')}</p>
        <Link href={skillReviewHref as Route} className={buttonClassName('secondary')}>
          <ListChecks aria-hidden="true" className="size-4" />
          {t('skills.reviewLink', { count: pending })}
        </Link>
      </div>
      <List
        title={t('lists.names.skills')}
        add={{ label: t('skills.add'), href: skillNewHref }}
        columns={skillColumns(t, view)}
        rows={draft.skillEntries}
        getRowId={(row) => row.key}
        empty={t('skills.empty')}
      />
    </div>
  );
}
