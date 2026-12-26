import { needsSecondPerson, operatorMay } from '@credalent/ops';
import { notFound } from 'next/navigation';
import { MasterDataHub, MasterListFrame } from '@/features/ops/components/MasterDataFrame.tsx';
import { evalView } from '@/features/ops/domain/catalogueEval.ts';
import { hubCounts, tablesModel, type MasterDataSection } from '@/features/ops/domain/masterData.ts';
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
  const { role } = await platformOperator('master_data.view');
  // Only what the role may do is offered (AIV-P2-201); the server refuses the rest whatever the page shows.
  const readOnly = !operatorMay(role, 'master_data.edit');
  const { name } = section;
  const [view, draftEval, usage, runs, proposals] = await Promise.all([
    catalogueEditorView(),
    name === 'evaluations' ? catalogueDraftEval() : undefined,
    // For "Used by N jobs" in Change state. A failed read leaves the page working; the dialog then shows no count.
    name === 'overview' ? undefined : catalogueUsage().catch(() => undefined),
    name === 'evaluations' || name === 'overview' ? catalogueEvalRuns() : undefined,
    name === 'skills' || name === 'overview' ? pendingSkillProposals() : undefined,
  ]);
  const model = tablesModel(view, usage, needsSecondPerson(role, 'master_data.publish'));
  const pending = proposals?.length ?? 0;
  if (name === 'overview')
    return <MasterDataHub counts={hubCounts(model, runs?.length ?? 0)} pendingSkills={pending} readOnly={readOnly} />;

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
