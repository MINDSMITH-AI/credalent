'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { RoleTemplate } from '@credalent/jobs';
import { Button, Card, ToolbarSearch, buttonClassName, type DataTableColumn } from '@credalent/ui';
import type { Route } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import { newDefinitionHref, templateHref, LIBRARY_HREF } from '../domain/definitionForm.ts';
import { SEARCH_MAX, type LibraryPages } from '../domain/libraryPages.ts';
import type { PolicyView, RemoveView } from '../domain/policy.ts';
import { EntryList } from './EntryList.tsx';
import { LibraryTable, rowName } from './LibraryTable.tsx';
import { PolicySection } from './PolicySection.tsx';
import { RemoveDialog } from './RemoveDialog.tsx';

// The workspace library (AIV-P1-559, `/app/settings/library`): the platform catalogue with the workspace's own
// competencies, skills, role templates and evidence policy on top. No artboard draws it as a page yet (ArchIntelligence
// board 8 and ALibrary are lists), so nothing is ported from one; deviations: a private skill is chosen on a job through the library read (AIV-P1-560 puts skills on the rubric).

function useTemplateColumns(
  canManage: boolean,
  onRemove: (id: string, name: string) => void,
): DataTableColumn<RoleTemplate>[] {
  const t = useTranslations('workspaceLibrary');
  return [
    { id: 'name', header: t('list.columns.name'), cell: (template) => rowName(template.name) },
    {
      id: 'counts',
      header: t('templates.holds'),
      nowrap: true,
      cell: (template) =>
        t('templates.counts', { competencies: template.competencies.length, skills: template.skills.length }),
    },
    ...(canManage
      ? [
          {
            id: 'actions',
            header: t('list.columns.actions'),
            actions: true,
            cell: (template: RoleTemplate) => (
              <span className="flex justify-end gap-2">
                <Link
                  href={templateHref(template.id) as Route}
                  className={buttonClassName('secondary', 'compact')}
                  aria-label={t('templates.edit', { name: template.name })}
                >
                  {t('list.editLabel')}
                </Link>
                <Button
                  size="compact"
                  aria-label={t('list.remove', { name: template.name })}
                  onClick={() => onRemove(template.id, template.name)}
                >
                  {t('list.removeLabel')}
                </Button>
              </span>
            ),
          },
        ]
      : []),
  ];
}

export function LibraryOverview({
  library,
  canManage,
  remove,
  policy,
}: {
  library: LibraryPages;
  canManage: boolean;
  remove: RemoveView;
  policy: PolicyView;
}) {
  const t = useTranslations('workspaceLibrary');
  const ask = (kind: 'definition' | 'template') => (id: string, name: string) => remove.onAsk({ kind, id, name });
  const templateColumns = useTemplateColumns(canManage, ask('template'));
  return (
    <div className="flex flex-col gap-6">
      <p className="text-meta text-text-2">
        {t('basis', { catalogue: library.catalogueVersion, revision: library.revision ?? 0 })}
      </p>
      {!canManage && <p className="text-body text-text-2">{t('readOnly')}</p>}
      <search>
        {/* A GET: the URL holds the words and the server searches. A new search starts every list at its first page. */}
        <Form action={LIBRARY_HREF as Route} className="flex flex-wrap items-center gap-2">
          <ToolbarSearch
            // Keyed on the words: a navigation keeps this input, so its value must follow them.
            key={library.query.q}
            label={t('search.label')}
            name="q"
            defaultValue={library.query.q}
            maxLength={SEARCH_MAX}
          />
          <Button type="submit">{t('search.submit')}</Button>
        </Form>
      </search>
      <Card as="section" level={2} title={t('skills.title')} contentClassName="flex flex-col gap-3">
        <p className="-mt-2 text-body text-text-2">{t('skills.lead')}</p>
        {canManage && (
          <div>
            <Link href={newDefinitionHref('skill') as Route} className={buttonClassName('primary')}>
              {t('skills.add')}
            </Link>
          </div>
        )}
        <EntryList
          list="skills"
          entries={library.skills}
          query={library.query}
          canManage={canManage}
          onRemove={ask('definition')}
        />
      </Card>
      <Card as="section" level={2} title={t('competencies.title')} contentClassName="flex flex-col gap-3">
        <p className="-mt-2 text-body text-text-2">{t('competencies.lead')}</p>
        {canManage && (
          <div>
            <Link href={newDefinitionHref('competency') as Route} className={buttonClassName('secondary')}>
              {t('competencies.add')}
            </Link>
          </div>
        )}
        <EntryList
          list="competencies"
          entries={library.competencies}
          query={library.query}
          canManage={canManage}
          onRemove={ask('definition')}
        />
      </Card>
      <Card as="section" level={2} title={t('templates.title')} contentClassName="flex flex-col gap-3">
        <p className="-mt-2 text-body text-text-2">{t('templates.lead')}</p>
        {canManage && (
          <div>
            <Link href={`${LIBRARY_HREF}/templates/new` as Route} className={buttonClassName('secondary')}>
              {t('templates.add')}
            </Link>
          </div>
        )}
        <LibraryTable
          list="templates"
          caption={t('templates.title')}
          columns={templateColumns}
          data={library.templates}
          query={library.query}
          empty={t('templates.empty')}
          getRowId={(template) => template.id}
        />
      </Card>
      <PolicySection policy={library.policy} canManage={canManage} controller={policy} />
      <RemoveDialog view={remove} />
    </div>
  );
}
