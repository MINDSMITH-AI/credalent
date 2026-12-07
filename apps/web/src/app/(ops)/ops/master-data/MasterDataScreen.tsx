import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MasterDataTabs } from '@/features/ops/components/CatalogueEditor.tsx';
import { evalView } from '@/features/ops/domain/catalogueEval.ts';
import { masterDataHref, tablesModel, type MasterDataSection } from '@/features/ops/domain/masterData.ts';
import { PageHeader } from '@/features/shell/components/PageHeader.tsx';
import { catalogueDraftEval, catalogueEditorView, catalogueEvalRuns, platformOperator } from '@/server/operator';
import { MasterDataClient } from './MasterDataClient.tsx';

// Every master data page (ADR-013): the same reads and header, then its section. Loading and error: loading.tsx and
// error.tsx in this folder.
export async function MasterDataScreen({ section }: { section: MasterDataSection }) {
  await platformOperator();
  const [t, view, draftEval, runs] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    catalogueEditorView(),
    catalogueDraftEval(),
    section.name === 'evaluations' || section.name === 'overview' ? catalogueEvalRuns() : undefined,
  ]);
  const { editing, model } = tablesModel(view);
  const pack = section.name === 'pack' ? model.packs.find((p) => p.key === section.key) : undefined;
  if (section.name === 'pack' && !pack) notFound();
  const list = section.name === 'pack' ? 'industry-packs' : section.name === 'overview' ? undefined : section.name;
  return (
    <>
      <PageHeader
        {...(pack && {
          breadcrumb: (
            <nav aria-label={t('ops.workspaces.detail.breadcrumb')} className="text-meta text-text-2">
              <Link href="/ops/master-data" className="underline underline-offset-2 hover:text-text">
                {t('ops.catalogue.title')}
              </Link>
              {' / '}
              <Link href={masterDataHref('industry-packs')} className="underline underline-offset-2 hover:text-text">
                {t('ops.catalogue.lists.names.industry-packs')}
              </Link>
            </nav>
          ),
        })}
        title={pack?.label ?? t('ops.catalogue.title')}
        description={t('ops.catalogue.description')}
        actions={
          <Link href="/ops/master-data/versions" className={buttonClassName('secondary')}>
            {t('ops.catalogue.historyLink')}
          </Link>
        }
      />
      <div className="flex flex-col gap-6">
        <MasterDataTabs {...(list && { current: list })} />
        <MasterDataClient
          editing={editing}
          section={section}
          publishedVersion={view.published.version}
          draft={model}
          // Its own snapshot: a draft opened after the editor read has no eval yet. Publish re-checks it (AIV-P2-049).
          evalView={evalView(draftEval) ?? { status: 'not_run' }}
          runs={runs}
        />
      </div>
    </>
  );
}
