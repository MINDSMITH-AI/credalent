import { needsSecondPerson, operatorMay, type OperatorRole } from '@credalent/ops';
import { notFound } from 'next/navigation';
import { MasterDataHub, MasterListFrame } from '@/features/ops/components/MasterDataFrame.tsx';
import { evalView } from '@/features/ops/domain/catalogueEval.ts';
import { listed } from '@/features/ops/domain/countries.ts';
import {
  hubCounts,
  tablesModel,
  type BillingCounts,
  type MasterDataSection,
} from '@/features/ops/domain/masterData.ts';
import {
  billingScreens,
  catalogueDraftEval,
  catalogueEditorView,
  catalogueEvalRuns,
  catalogueUsage,
  countriesAndVat,
  listFeatureMaster,
  pendingSkillProposals,
  platformOperator,
} from '@/server/operator';
import { MasterDataClient } from './MasterDataClient.tsx';

// Only for who may open the two pages, and only while they exist (ADR-023 point 1): anyone else gets no card for them.
async function billingCounts(role: OperatorRole): Promise<BillingCounts | undefined> {
  if (!billingScreens() || !operatorMay(role, 'plans.manage')) return undefined;
  const [features, { countries }] = await Promise.all([listFeatureMaster(), countriesAndVat()]);
  return { features: features.length, countries: listed(countries).filter((c) => c.changeable).length };
}

// Every master data page (ADR-013, AIV-P1-683): the hub, or a list in the shared frame with its Add in the footer bar.
// Loading and error: loading.tsx and error.tsx in this folder.
export async function MasterDataScreen({ section }: { section: MasterDataSection }) {
  const { role } = await platformOperator('master_data.view');
  // Only what the role may do is offered (AIV-P2-201); the server refuses the rest whatever the page shows.
  const readOnly = !operatorMay(role, 'master_data.edit');
  const { name } = section;
  const [view, draftEval, usage, runs, proposals, billing] = await Promise.all([
    catalogueEditorView(),
    name === 'evaluations' ? catalogueDraftEval() : undefined,
    // For "Used by N jobs" in Change state. A failed read leaves the page working; the dialog then shows no count.
    name === 'overview' ? undefined : catalogueUsage().catch(() => undefined),
    name === 'evaluations' || name === 'overview' ? catalogueEvalRuns() : undefined,
    name === 'skills' || name === 'overview' ? pendingSkillProposals() : undefined,
    name === 'overview' ? billingCounts(role) : undefined,
  ]);
  const model = tablesModel(view, usage, needsSecondPerson(role, 'master_data.publish'));
  const pending = proposals?.length ?? 0;
  if (name === 'overview') {
    const counts = { ...hubCounts(model, runs?.length ?? 0), ...billing };
    return <MasterDataHub counts={counts} pendingSkills={pending} readOnly={readOnly} />;
  }

  const pack = name === 'pack' ? model.packs.find((p) => p.key === section.key) : undefined;
  if (name === 'pack' && !pack) notFound();
  return (
    <MasterListFrame list={name === 'pack' ? 'kit' : name} pack={pack} pendingSkills={pending} readOnly={readOnly}>
      <MasterDataClient
        section={section}
        draft={model}
        evalView={evalView(draftEval ?? null) ?? { status: 'not_run' }}
        runs={runs}
        readOnly={readOnly}
      />
    </MasterListFrame>
  );
}
