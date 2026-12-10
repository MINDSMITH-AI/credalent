'use server';

import { JobError } from '@credalent/jobs';
import { log } from '@credalent/observability';
import type { WorkspaceContext } from '@credalent/workspaces';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { queueApprovalRequest } from '@/features/rubric/server.ts';
import { getAssessment } from '@/server/assessment';
import { getIdentity } from '@/server/auth';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace, workspaceSteps } from '@/server/workspace';
import {
  keepSchema,
  proposeSchema,
  suggestionView,
  type Failure,
  type KeepResult,
  type ProposeResult,
  type SuggestionView,
} from '../domain/suggestion.ts';

// "Suggested scoring guide change" on Calibrate (AIV-P2-072). The assessment module authorises the job before anything
// is read or asked: `calibration.record` for the suggestion, and `rubric.edit` too for "Propose" and "Keep" (admins and
// recruiters); anyone else gets the 403 page. Logs ids and error names only, never a reason, a name or a weight.

/** The job's hiring owner as the sent line names them, or null when the job has none. */
async function ownerOf(ctx: WorkspaceContext, jobId: string) {
  const ownerId = (await getJobs().getJob(ctx, jobId))?.hiringOwnerUserId;
  const user = ownerId ? await getIdentity().getUser(ownerId) : null;
  return user ? (user.displayName ?? user.email) : null;
}

/**
 * The suggestion for the job's calibration: one model call on the reasons (none when nobody gave one, or a person has
 * already chosen), read in one short transaction, asked with none open (AIV-P1-169). A model that cannot answer, or an
 * answer that does not hold, is "No scoring guide change suggested." Changes no score or rank.
 */
export async function suggestRubricChange(jobId: unknown): Promise<SuggestionView> {
  const parsedId = z.uuid().safeParse(jobId);
  if (!parsedId.success) notFound();
  const id = parsedId.data;
  try {
    const step = workspaceSteps();
    const suggestion = await getAssessment().suggestRubricChange(step, id);
    if (!suggestion) return { status: 'none' };
    // Read only after the assessment module authorised the job.
    return await step(async (ctx) =>
      suggestionView(
        suggestion,
        new Map((await getIntake().listApplicationsForJob(ctx, id)).map((a) => [a.personId, a.displayName])),
        suggestion.status === 'proposed' ? await ownerOf(ctx, id) : null,
      ),
    );
  } catch (error) {
    unstable_rethrow(error);
    log.warn(
      { area: 'calibrate', 'error.type': error instanceof Error ? error.name : 'unknown' },
      'rubric suggestion failed',
    );
    return { status: 'none' };
  }
}

const failed = (error: unknown): Failure => {
  if (error instanceof JobError && error.code === 'stale') return { ok: false, error: 'stale' };
  log.error(
    {
      area: 'calibrate',
      'error.type': error instanceof Error ? error.name : 'unknown',
      'error.code': error instanceof JobError ? error.code : undefined,
    },
    'rubric choice not recorded',
  );
  return { ok: false, error: 'failed' };
};

/**
 * "Propose as scoring guide version N": the draft version, sent to the hiring owner with the approval email
 * (AIV-P1-014), and its audit entry, in one transaction. The version in force stays until the draft is approved.
 */
export async function proposeRubricChange(input: unknown): Promise<ProposeResult> {
  const parsed = proposeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'failed' };
  let result;
  try {
    result = await inActiveWorkspace(async (ctx) => {
      // Read first: the email is queued, and the module's audit write is the last statement (AGENTS.md 3.6).
      const owner = await ownerOf(ctx, parsed.data.jobId);
      const { version } = await getAssessment().proposeRubricChange(ctx, parsed.data, async (sent) => {
        await queueApprovalRequest(ctx, sent);
      });
      return { version, owner };
    });
  } catch (error) {
    unstable_rethrow(error);
    return failed(error);
  }
  if (!result) forbidden();
  log.info({ area: 'calibrate', jobId: parsed.data.jobId, version: result.value.version }, 'rubric change proposed');
  return { ok: true, ...result.value };
}

/** "Keep version N": records the choice and changes nothing else. */
export async function keepRubricVersion(input: unknown): Promise<KeepResult> {
  const parsed = keepSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'failed' };
  const { jobId, rubricVersionId } = parsed.data;
  let result;
  try {
    result = await inActiveWorkspace((ctx) => getAssessment().keepRubricVersion(ctx, jobId, rubricVersionId));
  } catch (error) {
    unstable_rethrow(error);
    return failed(error);
  }
  if (!result) forbidden();
  log.info({ area: 'calibrate', jobId }, 'rubric version kept');
  return { ok: true };
}
