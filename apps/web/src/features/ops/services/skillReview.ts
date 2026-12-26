'use server';

import { ProposalError, rejectProposalSchema } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { platformOperator, rejectSkillProposal } from '@/server/operator';
import { invalidResult, type CatalogueSaveResult } from '../domain/catalogueEditor.ts';

// The skills review queue's reject action (AIV-P1-558). Operators only: anyone else gets a 403 and nothing changes.
// Approving and merging are master data saves (`saveDraftSkillAction`, `mergeSkillProposalAction`).

/** Rejects a proposal with the operator's reason. A proposal already decided or gone is `not_found`. */
export async function rejectSkillProposalAction(input: unknown): Promise<CatalogueSaveResult> {
  await platformOperator('master_data.edit');
  const parsed = rejectProposalSchema.safeParse(input);
  if (!parsed.success) return invalidResult(parsed.error);
  try {
    await rejectSkillProposal(parsed.data);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ProposalError) return { ok: false, error: 'not_found' };
    // The name only: a database error can quote the refused text (AGENTS.md 1.2).
    log.error(
      { area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'skill proposal reject failed',
    );
    return { ok: false, error: 'failed' };
  }
  revalidatePath('/ops/master-data', 'layout');
  return { ok: true };
}
