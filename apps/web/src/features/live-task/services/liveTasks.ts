'use server';

import {
  InterviewError,
  taskPath,
  type LibraryTaskView,
  type LiveTaskView,
  type OwnCodeFile,
  type TaskVariant,
} from '@credalent/interviews';
import { log } from '@credalent/observability';
import type { WorkspaceContext } from '@credalent/workspaces';
import { forbidden, notFound, unstable_rethrow } from 'next/navigation';
import { z } from 'zod';
import { getInterviews } from '@/server/interviews';
import { inActiveWorkspace } from '@/server/workspace';
import { attemptSchema, revealSchema, variantSchema, type PanelError } from '../domain/liveTask.ts';

// The interviewer's live task panel (AIV-P2-055). The interviews module authorises each action on the stored interview's
// job: who holds its scorecard (its interviewer, holding a grant on the job, or an admin); anyone else gets the 403
// page and nothing is stored. A malformed input, or an interview the workspace does not have, is not found. Nothing here
// changes a score, stage or status.

const KNOWN: readonly string[] = [
  'task_not_started',
  'task_open',
  'no_task_consent',
  'task_consent_unanswered',
  'page_not_open',
  'warm_up_only',
  'task_not_found',
  'task_closed',
  'variant_failed',
  'variant_duplicate',
  'variant_invalid',
  'own_task_invalid',
];

async function run<T>(what: string, fn: (ctx: WorkspaceContext) => Promise<T>): Promise<T | { error: PanelError }> {
  try {
    const result = await inActiveWorkspace(fn);
    if (!result) forbidden();
    return result.value;
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof InterviewError) {
      if (error.code === 'interview_not_found') notFound();
      if (KNOWN.includes(error.code)) return { error: error.code as PanelError };
    }
    // The name only: an error's detail could repeat a task or an answer (AGENTS.md 1.2).
    log.warn({ area: 'live-task', 'error.type': error instanceof Error ? error.name : 'unknown' }, `${what} failed`);
    return { error: 'failed' };
  }
}

const tasksOf = async (ctx: WorkspaceContext, interviewId: string) => ({
  tasks: await getInterviews().getLiveTasks(ctx, interviewId),
});

/**
 * "Reveal and copy link": stores the task as the preview shows it and returns its link's path (`/t/<token>`), once, for
 * the interviewer to paste into the call's chat. The scenario is the server's (the guide's, the
 * library's or the own-code list's), never the browser's.
 */
export async function revealTask(
  input: unknown,
): Promise<{ path: string; tasks: LiveTaskView[] } | { error: PanelError }> {
  const parsed = revealSchema.safeParse(input);
  if (!parsed.success) notFound();
  const { interviewId, ...task } = parsed.data;
  return run('reveal live task', async (ctx) => {
    const { token } = await getInterviews().revealLiveTask(ctx, interviewId, task);
    return { path: taskPath(token), ...(await tasksOf(ctx, interviewId)) };
  });
}

/**
 * "Send to candidate" (AIV-P2-102): stores the task as the preview shows it, bound to the candidate's interview page.
 * Nothing is copied and no link exists: the page asks for it every 5 seconds.
 */
export async function sendTask(input: unknown): Promise<{ tasks: LiveTaskView[] } | { error: PanelError }> {
  const parsed = revealSchema.safeParse(input);
  if (!parsed.success) notFound();
  const { interviewId, ...task } = parsed.data;
  return run('send live task', async (ctx) => {
    await getInterviews().sendLiveTask(ctx, interviewId, task);
    return tasksOf(ctx, interviewId);
  });
}

/**
 * "Make a variant for this candidate" and "Make another" (AIV-P2-056): a variant of the task in the preview, stored
 * nowhere; the preview shows it beside the original until the interviewer chooses.
 */
export async function draftVariant(input: unknown): Promise<{ variant: TaskVariant } | { error: PanelError }> {
  const parsed = variantSchema.safeParse(input);
  if (!parsed.success) notFound();
  const { interviewId, source } = parsed.data;
  return run('draft live task variant', async (ctx) => ({
    variant: await getInterviews().draftTaskVariant(ctx, interviewId, { source }),
  }));
}

/** The revealed tasks as they stand now: the panel asks every 5 seconds while one is open. */
export async function refreshTasks(interviewId: unknown): Promise<{ tasks: LiveTaskView[] } | { error: PanelError }> {
  const id = z.uuid().safeParse(interviewId);
  if (!id.success) notFound();
  return run('read live tasks', (ctx) => tasksOf(ctx, id.data));
}

/** "Pick from library": the library's tasks on this interview's competencies, from jobs the member reaches. */
export async function taskLibrary(
  interviewId: unknown,
): Promise<{ library: LibraryTaskView[] } | { error: PanelError }> {
  const id = z.uuid().safeParse(interviewId);
  if (!id.success) notFound();
  return run('read live task library', async (ctx) => ({
    library: await getInterviews().listTaskLibrary(ctx, id.data),
  }));
}

/** "Explain your own code" (AIV-P2-103): the lines of the candidate's own files this interview's evidence cites. */
export async function ownCodeFiles(interviewId: unknown): Promise<{ files: OwnCodeFile[] } | { error: PanelError }> {
  const id = z.uuid().safeParse(interviewId);
  if (!id.success) notFound();
  return run('read own code files', async (ctx) => ({ files: await getInterviews().listOwnCode(ctx, id.data) }));
}

/** "Save to library": the guide's task as the preview shows it. */
export async function saveToLibrary(input: unknown): Promise<{ saved: true } | { error: PanelError }> {
  const parsed = revealSchema.safeParse(input);
  if (!parsed.success || parsed.data.source.kind !== 'guide') notFound();
  const { interviewId, source, ...task } = parsed.data;
  return run('save live task to library', async (ctx) => {
    await getInterviews().saveTaskToLibrary(ctx, interviewId, { ...task, source });
    return { saved: true as const };
  });
}

/** "Give 10 more minutes", asked for or not. */
export async function extendTask(input: unknown): Promise<{ tasks: LiveTaskView[] } | { error: PanelError }> {
  const parsed = attemptSchema.safeParse(input);
  if (!parsed.success) notFound();
  const { interviewId, attemptId } = parsed.data;
  return run('extend live task', async (ctx) => {
    await getInterviews().extendLiveTask(ctx, attemptId);
    return tasksOf(ctx, interviewId);
  });
}

/** "Close task": the link stops working at once. */
export async function closeTask(input: unknown): Promise<{ tasks: LiveTaskView[] } | { error: PanelError }> {
  const parsed = attemptSchema.safeParse(input);
  if (!parsed.success) notFound();
  const { interviewId, attemptId } = parsed.data;
  return run('close live task', async (ctx) => {
    await getInterviews().closeLiveTask(ctx, attemptId);
    return tasksOf(ctx, interviewId);
  });
}
