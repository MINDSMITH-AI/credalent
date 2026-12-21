'use server';

import { InterviewError } from '@credalent/interviews';
import { log } from '@credalent/observability';
import type { Route } from 'next';
import { revalidatePath } from 'next/cache';
import { notFound, redirect, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getInterviews } from '@/server/interviews';
import { refusedToNoAccess } from '@/server/noAccess';
import { inActiveWorkspace } from '@/server/workspace';
import { NO_ACCESS } from '@/features/shell/domain/saveFailure.ts';
import { scorecardHref } from '../domain/interviews.ts';
import { encodeOrigin, parseOrigin } from '../domain/origin.ts';

/**
 * "Start interview" (AIV-P1-165 §12): marks the interview started and opens its scorecard. The interviews module
 * authorises it on the stored interview's job (`interview.conduct`; a hiring owner or interviewer only their own) and
 * refuses a move the status does not allow; an interview already started still opens its scorecard. Anyone else,
 * and another workspace's interview, gets the 403 page; a malformed id is not found. It contacts nobody and changes no
 * stage or score (AGENTS.md 1.5). Logs the opaque id only.
 */
export async function startInterview(interviewId: unknown, from?: unknown): Promise<never> {
  const id = z.uuid().safeParse(interviewId);
  if (!id.success) notFound();
  try {
    const result = await inActiveWorkspace((ctx) => getInterviews().startInterview(ctx, id.data));
    if (!result) redirect(NO_ACCESS);
    log.info({ area: 'interviews', interviewId: id.data }, 'interview started');
    // The lists and the ranking read the interview's new status.
    revalidatePath('/app', 'layout');
  } catch (error) {
    refusedToNoAccess(error);
    unstable_rethrow(error);
    // Row-level security hides a job the member is not granted, so a refusal can read as not found (AIV-P1-302).
    if (error instanceof InterviewError && error.code === 'interview_not_found') redirect(NO_ACCESS);
    // Already started, completed or cancelled (`status_move`): its scorecard says which.
    if (!(error instanceof InterviewError)) throw error;
  }
  // scorecardHref builds the path from the interview id, which typed routes cannot check.
  // The origin is parsed and re-encoded, never passed on as given (AIV-P1-710).
  const origin = parseOrigin(from);
  redirect(scorecardHref(id.data, origin ? encodeOrigin(origin) : undefined) as Route);
}
