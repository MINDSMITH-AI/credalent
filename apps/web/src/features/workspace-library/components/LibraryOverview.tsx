'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { Library } from '@credalent/jobs';
import { Button, Card, Chip, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { newDefinitionHref, templateHref, LIBRARY_HREF } from '../domain/definitionForm.ts';
import type { PolicyView, RemoveView } from '../domain/policy.ts';
import { EntryList } from './EntryList.tsx';
import { PolicySection } from './PolicySection.tsx';
import { RemoveDialog } from './RemoveDialog.tsx';

// The workspace library (AIV-P1-559, `/app/settings/library`): the platform catalogue with the workspace's own
// competencies, skills, role templates and evidence policy on top. No artboard draws it as a page yet (ArchIntelligence
// board 8 and ALibrary are lists), so nothing is ported from one; deviations: the platform lists are not filterable,
// and a private skill is chosen on a job through the library read (AIV-P1-560 puts skills on the rubric).

export function LibraryOverview({
  library,
  canManage,
  remove,
  policy,
}: {
  library: Library;
  canManage: boolean;
  remove: RemoveView;
  policy: PolicyView;
}) {
  const t = useTranslations('workspaceLibrary');
  const ask = (kind: 'definition' | 'template') => (id: string, name: string) => remove.onAsk({ kind, id, name });
  return (
    <div className="flex flex-col gap-6">
      <p className="text-meta text-text-2">
        {t('basis', { catalogue: library.catalogueVersion, revision: library.revision ?? 0 })}
      </p>
      {!canManage && <p className="text-body text-text-2">{t('readOnly')}</p>}
      <Card as="section" level={2} title={t('skills.title')} contentClassName="flex flex-col gap-3">
        <p className="-mt-2 text-body text-text-2">{t('skills.lead')}</p>
        {canManage && (
          <div>
            <Link href={newDefinitionHref('skill') as Route} className={buttonClassName('primary')}>
              {t('skills.add')}
            </Link>
          </div>
        )}
        <EntryList entries={library.skills} canManage={canManage} onRemove={ask('definition')} />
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
        <EntryList entries={library.competencies} canManage={canManage} onRemove={ask('definition')} />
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
        {library.templates.length === 0 ? (
          <p className="text-body text-text-2">{t('templates.empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {library.templates.map((template) => (
              <li key={template.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-body font-bold text-text">{template.name}</span>
                  <span className="text-meta text-text-2">
                    {t('templates.counts', {
                      competencies: template.competencies.length,
                      skills: template.skills.length,
                    })}
                  </span>
                </div>
                <Chip>{t('templates.chip')}</Chip>
                {canManage && (
                  <div className="flex flex-wrap gap-2">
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
                      onClick={() => ask('template')(template.id, template.name)}
                    >
                      {t('list.removeLabel')}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <PolicySection policy={library.policy} canManage={canManage} controller={policy} />
      <RemoveDialog view={remove} />
    </div>
  );
}
