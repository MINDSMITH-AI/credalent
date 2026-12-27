'use server';

import { IntakeError } from '@credalent/intake';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { unstable_rethrow } from 'next/navigation';
import { RIGHT_TO_PROCESS_KEY } from '@/features/add-applicants/domain/addApplicants.ts';
import { getIntake } from '@/server/intake';
import { jobAddedTo } from '@/server/reachJob';
import { workspaceAction } from '@/server/workspace';
import {
  addToJobSchema,
  previewAddToJobSchema,
  type AddToJobError,
  type AddToJobInput,
  type AddToJobResult,
  type PreviewAddToJobInput,
  type PreviewAddToJobResult,
} from '../domain/addToJob.ts';

/**
 * "Add to job" (AIV-P2-156): admins and recruiters (`candidate.create`); anyone else gets the 403 page. The preview
 * writes nothing; the confirm checks everything again in intake. Nobody is contacted.
 */
const preview = workspaceAction(
  'candidate.create',
  async (ctx, input: PreviewAddToJobInput) => getIntake().previewAddExisting(ctx, input),
  { input: previewAddToJobSchema, resource: jobAddedTo },
);

const add = workspaceAction(
  'candidate.create',
  async (ctx, input: AddToJobInput) =>
    getIntake().addExistingToJob(ctx, { ...input, wordingKey: RIGHT_TO_PROCESS_KEY }),
  { input: addToJobSchema, resource: jobAddedTo },
);

const REFUSALS: Partial<Record<IntakeError['code'], AddToJobError>> = {
  confirmation_required: 'confirmationRequired',
  job_not_found: 'jobNotFound',
  batch_already_added: 'alreadyAdded',
};

/** A refusal as the card shows it; a 403 and a redirect (a closed job's page, AIV-P1-517) are thrown on. The error's name only, never a person's value. */
function refusal(error: unknown): { ok: false; error: AddToJobError } {
  unstable_rethrow(error);
  const refused = error instanceof IntakeError ? REFUSALS[error.code] : undefined;
  if (refused) return { ok: false, error: refused };
  log.error({ area: 'intake', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'add to job failed');
  return { ok: false, error: 'failed' };
}

export async function previewAddToJob(input: PreviewAddToJobInput): Promise<PreviewAddToJobResult> {
  if (!previewAddToJobSchema.safeParse(input).success) return { ok: false, error: 'invalid' };
  try {
    return { ok: true, ...(await preview(input)) };
  } catch (error) {
    return refusal(error);
  }
}

export async function addToJob(input: AddToJobInput): Promise<AddToJobResult> {
  const parsed = addToJobSchema.safeParse(input);
  if (!parsed.success) {
    const unticked = parsed.error.issues.some((i) => i.path[0] === 'rightToProcessConfirmed');
    return { ok: false, error: unticked ? 'confirmationRequired' : 'invalid' };
  }
  let result;
  try {
    result = await add(parsed.data);
  } catch (error) {
    return refusal(error);
  }
  revalidatePath('/app', 'layout');
  return { ok: true, added: result.added.length, notAdded: result.refused.length };
}
