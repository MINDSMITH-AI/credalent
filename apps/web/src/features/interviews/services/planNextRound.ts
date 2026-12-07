'use server';

import { InterviewError } from '@credalent/interviews';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { notFound, redirect, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getInterviews } from '@/server/interviews';
import { refusedToNoAccess } from '@/server/noAccess';
import { inActiveWorkspace } from '@/server/workspace';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import type { PlanNextOutcome } from '../domain/interviews.ts';

/**
 * "Plan the next round" (AIV-P2-096): the round after a completed interview on its job's plan, for the same candidate,
 * with no time yet; the Schedule dialog gives it a time and interviewer. The interviews module authorises it (admins
 * and recruiters on the job) and plans it once; a second click finds it planned and changes nothing. It contacts nobody
 * and changes no stage (AGENTS.md 1.5). A member who may not plan it gets the 403 page; any other refusal comes
 * back as what the list says. Logs opaque ids only.
 */
export async function planNextRound(interviewId: unknown): Promise<PlanNextOutcome> {
  const id = z.uuid().safeParse(interviewId);
  if (!id.success) notFound();
  try {
    const result = await inActiveWorkspace((ctx) => getInterviews().planNextRound(ctx, id.data));
    if (!result) redirect(NO_ACCESS);
    log.info({ area: 'interviews', interviewId: id.data, planned: result.value.interviewId }, 'next round planned');
    revalidatePath('/app', 'layout');
    return 'planned';
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    // Row-level security hides a job the member is not granted, so a refusal can read as not found (AIV-P1-302).
    if (error instanceof InterviewError && error.code === 'interview_not_found') redirect(NO_ACCESS);
    if (!(error instanceof InterviewError)) throw error;
    revalidatePath('/app', 'layout');
    return error.code === 'next_round_planned' ||
      error.code === 'round_not_in_plan' ||
      error.code === 'rubric_not_approved'
      ? error.code
      : 'refused';
  }
}
