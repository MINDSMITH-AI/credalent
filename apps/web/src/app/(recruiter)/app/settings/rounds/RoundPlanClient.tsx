'use client';

import { RoundPlanEditor } from '@/features/round-plan/components/RoundPlanEditor.tsx';
import { RoundPlanSummary } from '@/features/round-plan/components/RoundPlanSummary.tsx';
import type { RoundPlanData } from '@/features/round-plan/domain/roundPlan.ts';
import { useRoundPlanController } from '@/features/round-plan/hooks/useRoundPlanController.ts';
import { useRoundsDisclosure } from '@/features/round-plan/hooks/useRoundsDisclosure.ts';

/** The round plan editor (AIV-P2-096), on a job's Interviews tab and on Settings for the workspace default. */
export function RoundPlanClient(data: RoundPlanData) {
  return <RoundPlanEditor view={useRoundPlanController(data)} />;
}

/** A job's rounds on its Interviews tab, folded to one line under the interviews until "Edit rounds" (AIV-P1-292). */
export function JobRoundPlanClient(data: RoundPlanData) {
  const disclosure = useRoundsDisclosure(data.rounds.length);
  return (
    <RoundPlanSummary rounds={data.rounds} canEdit={data.canEdit} {...disclosure}>
      <RoundPlanClient {...data} />
    </RoundPlanSummary>
  );
}
