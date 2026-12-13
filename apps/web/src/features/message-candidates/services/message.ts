'use server';

import { DbQueryError } from '@credalent/db/client';
import { log } from '@credalent/observability';
import type { WorkspaceContext } from '@credalent/workspaces';
import { forbidden, unstable_rethrow } from 'next/navigation';
import type { z } from 'zod';
import { inActiveWorkspace } from '@/server/workspace';
import {
  oneSchema,
  sendAllSchema,
  sendSchema,
  type MessageError,
  type OneResult,
  type SendResult,
} from '../domain/message.ts';
import { MessageRefused } from './recipients.ts';
import { copyIn, previewIn, sendAllIn, sendIn } from './send.ts';

// The server actions of Message candidates (AIV-P2-073, AIV-P2-074). Each validates its input (AGENTS.md 3.7) and runs
// in the member's active workspace; `recipientsOf` authorises `candidate.message` on the job (403 for anyone else).

type Refusal = { status: 'error'; error: MessageError };

/** Another "Send" of the same message committed first, and the one-per-person key refused this one. */
const raced = (error: unknown) => error instanceof DbQueryError && error.constraint === 'message_candidate_message_key';

async function run<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  work: (ctx: WorkspaceContext, input: z.infer<S>) => Promise<T>,
  message: string,
): Promise<T | Refusal> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { status: 'error', error: 'failed' };
  const attempt = () => inActiveWorkspace((ctx) => work(ctx, parsed.data));
  let result;
  try {
    // Once more after a race: that run skips the people the other send emailed and queues the rest, so nobody is told
    // "Sent" with nothing queued for them.
    result = await attempt().catch((error: unknown) => (raced(error) ? attempt() : Promise.reject(error)));
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof MessageRefused) return { status: 'error', error: error.error };
    // The error's class only: its text could hold what was being sent (AGENTS.md 1.2).
    log.error({ area: 'message-candidates', 'error.type': error instanceof Error ? error.name : 'unknown' }, message);
    return { status: 'error', error: 'failed' };
  }
  if (!result) forbidden();
  return result.value;
}

/** "Send" in the confirm card: one email per person, audited last (`sendIn`). */
export async function sendMessage(input: unknown): Promise<SendResult> {
  const sent = await run(sendSchema, input, sendIn, 'message send failed');
  return typeof sent === 'number' ? { status: 'sent', count: sent } : sent;
}

/**
 * "Send all N" in its confirm card (AIV-P1-515): every decision group's emails in one transaction. `confirmed` only marks
 * the request as coming from the confirm card (the schema refuses one without it); the server re-checks every
 * recipient (each must hold that recorded decision on the pack), the job and the member's authorisation, and the
 * OUTBOUND gate, as for one send.
 */
export async function sendAllMessages(input: unknown): Promise<SendResult> {
  const sent = await run(sendAllSchema, input, sendAllIn, 'message send all failed');
  return typeof sent === 'number' ? { status: 'sent', count: sent } : sent;
}

/** "Preview as": one person's email as it would go, written nowhere. */
export async function previewMessage(input: unknown): Promise<OneResult> {
  const one = await run(oneSchema, input, previewIn, 'message preview failed');
  return 'error' in one ? one : { status: 'ready', ...one };
}

/** "Copy email" where sending is off: one person's subject and text, audited as copied. */
export async function copyMessage(input: unknown): Promise<OneResult> {
  const one = await run(oneSchema, input, copyIn, 'message copy failed');
  return 'error' in one ? one : { status: 'ready', ...one };
}
