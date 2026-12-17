import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, PageHeader } from '@credalent/ui';
import { History } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { MasterDataTabs } from '@/features/ops/components/CatalogueEditor.tsx';
import { evalView } from '@/features/ops/domain/catalogueEval.ts';
import { masterDataHref, tablesModel, type MasterDataSection } from '@/features/ops/domain/masterData.ts';
import {
  catalogueDraftEval,
  catalogueEditorView,
  catalogueEvalRuns,
  catalogueUsage,
  pendingSkillProposals,
  platformOperator,
} from '@/server/operator';
import { MasterDataClient } from './MasterDataClient.tsx';

// Every master data page (ADR-013): the same reads and header, then its section. Loading and error: loading.tsx and
// error.tsx in this folder.
export async function MasterDataScreen({ section }: { section: MasterDataSection }) {
  await platformOperator();
  const [t, view, draftEval, usage, runs, proposals] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    catalogueEditorView(),
    catalogueDraftEval(),
    // A failed usage read leaves the editor working; the column then shows no counts rather than a wrong zero.
    catalogueUsage().catch(() => undefined),
    section.name === 'evaluations' || section.name === 'overview' ? catalogueEvalRuns() : undefined,
    section.name === 'skills' ? pendingSkillProposals() : undefined,
  ]);
  const model = tablesModel(view, usage);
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
        actions={
          <Link href="/ops/master-data/versions" className={buttonClassName('secondary')}>
            <History aria-hidden="true" className="size-4" />
            {t('ops.catalogue.historyLink')}
          </Link>
        }
      />
      <div className="flex flex-col gap-6">
        {/* The landing's table lists the same three lists, so only a list's own pages show the tabs (D-24). */}
        {list && <MasterDataTabs current={list} />}
        <MasterDataClient
          section={section}
          draft={model}
          evalView={evalView(draftEval) ?? { status: 'not_run' }}
          runs={runs}
          pendingSkills={proposals?.length}
        />
      </div>
    </>
  );
}
