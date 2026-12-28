'use server';

import { ApprovalError } from '@credalent/ops';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { forbidden, unstable_rethrow } from 'next/navigation';
import { agreeRequest, platformOperator, previewRequest, refuseRequest, withdrawRequest } from '@/server/operator';
import { decideRequestSchema, type DecideResult, type RequestPreview } from '../domain/secondPerson.ts';

// "Agree" and "Refuse" on a request waiting for a second person (AIV-P2-200, ADR-029 point 8). The person who asked, and
// a role that may not do the request's action, get a 403 and nothing changes; a request that can no longer be used, or a
// change its own rules refuse, comes back as a value so the preview can say that nothing changed.

async function decide(input: unknown, decision: (requestId: string) => Promise<void>): Promise<DecideResult> {
  const { requestId } = decideRequestSchema.parse(input);
  try {
    await decision(requestId);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ApprovalError) {
      if (error.code === 'same_person' || error.code === 'role_refused' || error.code === 'not_asker') forbidden();
      return { ok: false, error: error.code };
    }
    // The name only: an error can quote the request's input (AGENTS.md 1.2).
    log.warn({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'agreed change refused');
    return { ok: false, error: 'failed' };
  }
  // 'layout': the home lists the request, and the page of what it changed shows the change.
  revalidatePath('/ops', 'layout');
  return { ok: true };
}

/** What agreeing would change, for the preview: read on the server from the stored request. Changes nothing. */
export async function previewRequestAction(input: unknown): Promise<RequestPreview> {
  await platformOperator('console.open');
  const { requestId } = decideRequestSchema.parse(input);
  try {
    return await previewRequest(requestId);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ApprovalError) return { changes: null, refused: true };
    throw error;
  }
}

/** "Agree": applies exactly what was asked, once, as the person who asked, with both people in the audit log. */
export async function agreeRequestAction(input: unknown): Promise<DecideResult> {
  await platformOperator('console.open');
  return decide(input, agreeRequest);
}

/** "Refuse": nothing changes and the request can no longer be agreed. */
export async function refuseRequestAction(input: unknown): Promise<DecideResult> {
  await platformOperator('console.open');
  return decide(input, refuseRequest);
}

/** "Take back" (AIV-P2-227): the person who asked closes their own request; anyone else gets a 403. */
export async function withdrawRequestAction(input: unknown): Promise<DecideResult> {
  await platformOperator('console.open');
  return decide(input, withdrawRequest);
}
