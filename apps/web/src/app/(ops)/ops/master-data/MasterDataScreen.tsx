import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import { ListChecks, Network, Pencil } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { EntryStatusBadge } from '@/features/ops/components/CatalogueEditor.tsx';
import {
  AddLink,
  MasterDataFooter,
  MasterDataHeader,
  MasterDataHub,
} from '@/features/ops/components/MasterDataFrame.tsx';
import { evalView } from '@/features/ops/domain/catalogueEval.ts';
import {
  competencyNewHref,
  hubCounts,
  masterDataHref,
  packEditHref,
  platformCompetencyNewHref,
  skillNewHref,
  skillReviewHref,
  tablesModel,
  type MasterDataSection,
} from '@/features/ops/domain/masterData.ts';
import {
  catalogueDraftEval,
  catalogueEditorView,
  catalogueEvalRuns,
  catalogueUsage,
  pendingSkillProposals,
  platformOperator,
} from '@/server/operator';
import { MasterDataClient } from './MasterDataClient.tsx';

// Every master data page (ADR-013, AIV-P1-683): the hub, or a list in the shared frame with its Add in the footer bar.
// Loading and error: loading.tsx and error.tsx in this folder.
export async function MasterDataScreen({ section }: { section: MasterDataSection }) {
  await platformOperator();
  const { name } = section;
  const [t, view, draftEval, usage, runs, proposals] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    catalogueEditorView(),
    name === 'evaluations' ? catalogueDraftEval() : undefined,
    // For "Used by N jobs" in Change state. A failed read leaves the page working; the dialog then shows no count.
    name === 'overview' ? undefined : catalogueUsage().catch(() => undefined),
    name === 'evaluations' || name === 'overview' ? catalogueEvalRuns() : undefined,
    name === 'skills' || name === 'overview' ? pendingSkillProposals() : undefined,
  ]);
  const model = tablesModel(view, usage);
  const pending = proposals?.length ?? 0;
  if (name === 'overview')
    return <MasterDataHub counts={hubCounts(model, runs?.length ?? 0)} pendingSkills={pending} />;

  const pack = name === 'pack' ? model.packs.find((p) => p.key === section.key) : undefined;
  if (name === 'pack' && !pack) notFound();
  const list = name === 'pack' ? 'kit' : name;
  const kits = { href: masterDataHref('industry-packs'), label: t('ops.catalogue.lists.names.industry-packs') };
  const open = pack?.status !== 'archived';
  const adds = {
    'job-types': `${masterDataHref('job-types')}/new`,
    competencies: platformCompetencyNewHref,
    skills: skillNewHref,
    'industry-packs': `${masterDataHref('industry-packs')}/new`,
    kit: pack && open ? competencyNewHref(pack.key) : undefined,
  };
  const addKey = list in adds ? (list as keyof typeof adds) : undefined;
  const add = addKey && adds[addKey];
  const secondary: Partial<Record<typeof list, ReactNode>> = {
    'job-types': (
      <Link href={masterDataHref('families') as Route} className={buttonClassName('secondary')}>
        <Network aria-hidden="true" className="size-4" />
        {t('ops.catalogue.lists.names.families')}
      </Link>
    ),
    skills: pending > 0 && (
      <Link href={skillReviewHref as Route} className={buttonClassName('secondary')}>
        <ListChecks aria-hidden="true" className="size-4" />
        {t('ops.catalogue.list.review', { count: pending })}
      </Link>
    ),
    kit: pack && open && (
      <Link href={packEditHref(pack.key) as Route} className={buttonClassName('secondary')}>
        <Pencil aria-hidden="true" className="size-4" />
        {t('ops.catalogue.editor.editPack')}
      </Link>
    ),
  };
  return (
    <>
      {name === 'pack' ? (
        pack && (
          <MasterDataHeader
            page="kit"
            title={pack.label}
            trail={[kits]}
            back={kits}
            subtitle={
              <span className="flex flex-wrap items-center gap-3">
                <EntryStatusBadge status={pack.status} />
                {t('ops.catalogue.list.subtitles.kit')}
              </span>
            }
            actions={secondary[list]}
          />
        )
      ) : (
        <MasterDataHeader
          page={name}
          title={t(`ops.catalogue.lists.names.${name}`)}
          subtitle={t(`ops.catalogue.list.subtitles.${name}`)}
          actions={secondary[list]}
        />
      )}
      <MasterDataClient
        section={section}
        draft={model}
        evalView={evalView(draftEval ?? null) ?? { status: 'not_run' }}
        runs={runs}
      />
      {addKey && add && (
        <MasterDataFooter>
          <AddLink href={add} label={t(`ops.catalogue.list.add.${addKey}`)} />
        </MasterDataFooter>
      )}
    </>
  );
}
