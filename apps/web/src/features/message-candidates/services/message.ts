'use server';

import { DbQueryError } from '@credalent/db/client';
import { log } from '@credalent/observability';
import type { WorkspaceContext } from '@credalent/workspaces';
import { forbidden, unstable_rethrow } from 'next/navigation';
import type { z } from 'zod';
import { inActiveWorkspace } from '@/server/workspace';
import { oneSchema, sendSchema, type MessageError, type OneResult, type SendResult } from '../domain/message.ts';
import { MessageRefused } from './recipients.ts';
import { copyIn, previewIn, sendIn } from './send.ts';

// The server actions of Message candidates (AIV-P2-073, AIV-P2-074). Each validates its input (AGENTS.md 3.7) and runs
// in the member's active workspace; `recipientsOf` authorises `candidate.message` on the job (403 for anyone else).

type Refusal = { status: 'error'; error: MessageError | 'sentAlready' };

async function run<S extends z.ZodType, T>(
  schema: S,
  input: unknown,
  work: (ctx: WorkspaceContext, input: z.infer<S>) => Promise<T>,
  message: string,
): Promise<T | Refusal> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { status: 'error', error: 'failed' };
  let result;
  try {
    result = await inActiveWorkspace((ctx) => work(ctx, parsed.data));
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof MessageRefused) return { status: 'error', error: error.error };
    // Another "Send" of the same emails committed first: the one-per-person key refused this one, so each went once.
    if (error instanceof DbQueryError && error.code === '23505') return { status: 'error', error: 'sentAlready' };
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
  if (typeof sent === 'number') return { status: 'sent', count: sent };
  return sent.error === 'sentAlready' ? { status: 'sent', count: 0 } : { status: 'error', error: sent.error };
}

/** "Preview as": one person's email as it would go, written nowhere. */
export async function previewMessage(input: unknown): Promise<OneResult> {
  const one = await run(oneSchema, input, previewIn, 'message preview failed');
  return 'error' in one
    ? { status: 'error', error: one.error === 'sentAlready' ? 'failed' : one.error }
    : { status: 'ready', ...one };
}

/** "Copy email" where sending is off: one person's subject and text, audited as copied. */
export async function copyMessage(input: unknown): Promise<OneResult> {
  const one = await run(oneSchema, input, copyIn, 'message copy failed');
  return 'error' in one
    ? { status: 'error', error: one.error === 'sentAlready' ? 'failed' : one.error }
    : { status: 'ready', ...one };
}
