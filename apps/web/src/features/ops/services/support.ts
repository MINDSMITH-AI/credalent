'use server';

import { messageSchema, savedAnswerSchema, SupportError, teamReplySchema } from '@credalent/support';
import { log } from '@credalent/observability';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  answerSupportProblem,
  assignSupportRequest,
  createSupportRequestFor,
  fixSupportProblem,
  groupSupportRequest,
  noteOnSupportRequest,
  openSupportProblem,
  platformOperator,
  removeSupportAnswer,
  replyToSupportRequest,
  saveSupportAnswer,
  solveSupportRequest,
  supportWorkspaces,
  takeSupportRequest,
} from '@/server/operator';
import {
  answerProblemSchema,
  assignSchema,
  customerRequestSchema,
  groupSchema,
  problemInputSchema,
  type AnswerProblemInput,
  type AnswerResult,
  type CustomerRequest,
  type ProblemInput,
  type SupportResult,
} from '../domain/support.ts';

// Every change on /ops/support (AIV-P2-187, AIV-P2-188). Only operators whose role answers
// support (ADR-029 point 6): anyone else gets a 403 and nothing changes.
// The operator comes from the session, never from the caller, and every input is checked here again.

/**
 * `work`, with a refusal as its code. The page is read again only on success: a refused send keeps the typed text on
 * screen, which a re-read of a now closed request would take away with its box.
 */
async function change(work: () => Promise<SupportResult | void>): Promise<SupportResult> {
  try {
    const result = await work();
    if (result?.error) return result;
  } catch (error) {
    if (error instanceof SupportError) return { error: error.code };
    // The error type only: a database error can quote what somebody typed (AGENTS.md 1.2).
    log.warn({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'support change failed');
    return { error: 'failed' };
  }
  revalidatePath('/ops', 'layout');
  return {};
}

export async function takeRequest(requestId: string): Promise<SupportResult & { takenBy?: string | null }> {
  await platformOperator('support.answer');
  let takenBy: string | null | undefined;
  const result = await change(async () => {
    const outcome = await takeSupportRequest(z.uuid().parse(requestId));
    if (!outcome.taken) takenBy = outcome.takenBy;
  });
  return { ...result, ...(takenBy !== undefined && { takenBy }) };
}

export async function assignRequest(input: z.infer<typeof assignSchema>): Promise<SupportResult> {
  await platformOperator('support.answer');
  return change(async () => {
    const { requestId, assigneeUserId } = assignSchema.parse(input);
    if (!(await assignSupportRequest(requestId, assigneeUserId))) return { error: 'not_operator' };
    return {};
  });
}

export async function createCustomerRequest(input: CustomerRequest): Promise<SupportResult> {
  await platformOperator('support.answer');
  const parsed = customerRequestSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalid_input' };
  return change(() => createSupportRequestFor(parsed.data));
}

export async function sendReply(requestId: string, input: z.infer<typeof teamReplySchema>): Promise<SupportResult> {
  await platformOperator('support.answer');
  const parsed = teamReplySchema.safeParse(input);
  if (!parsed.success) return { error: 'invalid_input' };
  return change(() => replyToSupportRequest(requestId, parsed.data));
}

export async function saveNote(requestId: string, input: z.infer<typeof messageSchema>): Promise<SupportResult> {
  await platformOperator('support.answer');
  const parsed = messageSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalid_input' };
  return change(() => noteOnSupportRequest(requestId, parsed.data));
}

export async function markSolved(requestId: string): Promise<SupportResult> {
  await platformOperator('support.answer');
  return change(() => solveSupportRequest(requestId));
}

export async function saveAnswer(input: z.infer<typeof savedAnswerSchema>): Promise<SupportResult> {
  await platformOperator('support.answer');
  const parsed = savedAnswerSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalid_input' };
  return change(() => saveSupportAnswer(parsed.data));
}

export async function removeAnswer(answerId: string): Promise<SupportResult> {
  await platformOperator('support.answer');
  return change(() => removeSupportAnswer(answerId));
}

/** The workspaces to choose from, read when "New request for a customer" opens. */
export async function listCustomerWorkspaces(): Promise<{ id: string; name: string }[]> {
  await platformOperator('support.answer');
  return supportWorkspaces();
}

export async function openProblem(input: ProblemInput): Promise<SupportResult> {
  await platformOperator('support.answer');
  const parsed = problemInputSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalid_input' };
  return change(() => openSupportProblem(parsed.data));
}

export async function groupRequest(input: z.infer<typeof groupSchema>): Promise<SupportResult> {
  await platformOperator('support.answer');
  const parsed = groupSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalid_input' };
  return change(() => groupSupportRequest(parsed.data.requestId, parsed.data.problemId));
}

export async function answerProblem(input: AnswerProblemInput): Promise<AnswerResult> {
  await platformOperator('support.answer');
  const parsed = answerProblemSchema.safeParse(input);
  if (!parsed.success) return { error: 'invalid_input' };
  const { problemId, ...answer } = parsed.data;
  let outcome: Pick<AnswerResult, 'answered' | 'refused'> = {};
  const result = await change(async () => {
    outcome = await answerSupportProblem(problemId, answer);
  });
  return { ...result, ...outcome };
}

export async function fixProblem(problemId: string): Promise<SupportResult> {
  await platformOperator('support.answer');
  return change(async () => {
    const { failed } = await fixSupportProblem(z.uuid().parse(problemId));
    // Some followers are not told yet: the page is read again and offers to tell the rest.
    if (failed) revalidatePath('/ops', 'layout');
    return failed ? { error: 'failed' as const } : {};
  });
}
