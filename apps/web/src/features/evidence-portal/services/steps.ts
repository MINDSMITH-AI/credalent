import 'server-only';
import type { PortalAnswer, PortalKey, PortalScope, QuestionAnswer } from '@credalent/evidence';
import { createAudit } from '@credalent/audit/composition';
import { FileError, type FileStatus } from '@credalent/files';
import type { PracticalFacts } from '@credalent/intake';
import { recordCandidateFactsAsSystem } from '@credalent/intake/composition';
import { log } from '@credalent/observability';
import type { Route } from 'next';
import { refresh } from 'next/cache';
import { redirect, unstable_rethrow } from 'next/navigation';
import { fileIdSchema, uploadRequestSchema, type RequestUploadResult } from '@/features/files/domain/files.ts';
import { authorizeGitHub, githubSettings } from '@/server/githubProof';
import { getDb } from '@/server/db';
import { getPortal, getPortalUploads } from '@/server/portal';
import { onlyAsked, PORTAL_FILES_PER_ITEM, type SaveResult } from '../domain/portal.ts';
import { portalAllowed } from './limit.ts';

// The portal's steps for a request already resolved on the server: by the emailed link's token (portal.ts, AIV-P1-041), or
// through the signed-in candidate's own account (candidate-applications, AIV-P3-013). Not entry points: the actions
// that call them check the credential. Nothing about the candidate, the answers or the token reaches a log.
export const failed = (area: string, error: unknown) =>
  log.warn({ area: 'evidence-portal', 'error.type': error instanceof Error ? error.name : 'unknown' }, area);

/** Sends the browser to GitHub for the request `resolve` finds; `returnKey` is what brings it back (AIV-P2-111). */
export async function beginGitHubProof(resolve: Resolve, returnKey: string) {
  const settings = githubSettings();
  if (!settings) return 'unavailable' as const;
  const key = await resolve();
  const state = key && (await getPortal().startGitHubProof(key));
  if (!state) return 'gone' as const;
  redirect((await authorizeGitHub(settings, state, returnKey)) as Route);
}

type Answers = {
  answers: PortalAnswer[];
  send: boolean;
  questions?: QuestionAnswer[];
  facts?: PracticalFacts | undefined;
};

/**
 * `onSent` runs in the transaction that records the send, so it commits with it or not at all. So do the "Practical
 * facts" block's answers (AIV-P2-163): written to her application as her own, only the parts the request asks, after
 * `onSent`, so their audit entry is the last write (AGENTS.md 3.6); the evidence module never sees them.
 */
export async function saveAnswers(
  key: PortalKey,
  { answers, send, questions = [], facts }: Answers,
  onSent?: (scope: PortalScope) => Promise<void>,
): Promise<SaveResult> {
  const withFacts = async (scope: PortalScope) => {
    await onSent?.(scope);
    const asked = scope.request.factsAsked ?? [];
    // SAFETY: "From the candidate" only here, through the link's own request (AIV-P2-163).
    // shortcut: the request's person id is used as it is; after a duplicate merge it may name the merged-away record,
    // whose application is gone, and the facts are then not written. Resolve the surviving person if pilots merge
    // people with a request waiting.
    if (facts && asked.length > 0)
      await recordCandidateFactsAsSystem(
        scope.tx,
        scope.workspaceId,
        { personId: scope.request.candidateId, jobId: scope.request.jobId },
        onlyAsked(facts, asked),
        createAudit(getDb()),
      );
  };
  try {
    const result = (await getPortal().saveAnswers(key, answers, send, withFacts, questions)) ?? 'gone';
    // AIV-P1-777: or Back shows the page as it was before this save, and a send from there erases what was saved (each
    // save replaces every answer). Not after a send, which would swap her thanks for the sent link's page.
    if (result === 'saved' && !send) refresh();
    return result;
  } catch (error) {
    unstable_rethrow(error);
    failed('portal answers not saved', error);
    return 'failed';
  }
}

/** Finds the request, or null; run only once the caller's address is within its limit. */
type Resolve = () => PortalKey | null | Promise<PortalKey | null>;

type Uploads = NonNullable<ReturnType<typeof getPortalUploads>>;
/** Runs `work` as the request's uploader, or null for a dead key or an environment with no storage. */
async function asUploader<T>(
  resolve: Resolve,
  work: (uploads: Uploads, u: Parameters<Uploads['getStatus']>[0], scope: PortalScope) => Promise<T>,
): Promise<T | null> {
  const uploads = getPortalUploads();
  if (!uploads || !(await portalAllowed())) return null;
  const key = await resolve();
  if (!key) return null;
  const done = await getPortal().withToken(key, (scope) =>
    work(uploads, { tx: scope.tx, workspaceId: scope.workspaceId, userId: scope.request.id }, scope),
  );
  return done?.value ?? null;
}

export async function requestUpload(resolve: Resolve, input: unknown): Promise<RequestUploadResult> {
  const request = uploadRequestSchema.safeParse(input);
  if (!request.success) return { ok: false, error: 'failed' };
  try {
    // Its items' and its file questions' (AIV-P2-163), two files each.
    const ticket = await asUploader(resolve, async (uploads, u, scope) =>
      uploads.requestUpload(u, request.data, (await getPortal().fileSlots(scope)) * PORTAL_FILES_PER_ITEM),
    );
    return ticket ? { ok: true, fileId: ticket.fileId, uploadUrl: ticket.uploadUrl } : { ok: false, error: 'failed' };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof FileError && (error.code === 'limits.evidence' || error.code === 'too_many'))
      return { ok: false, error: error.code === 'too_many' ? 'tooMany' : error.code };
    failed('portal upload request failed', error);
    return { ok: false, error: 'failed' };
  }
}

export async function completeUpload(resolve: Resolve, fileId: unknown): Promise<FileStatus | null> {
  const id = fileIdSchema.safeParse(fileId);
  return id.success ? asUploader(resolve, (uploads, u) => uploads.complete(u, id.data)) : null;
}

export async function uploadStatus(resolve: Resolve, fileId: unknown): Promise<FileStatus | null> {
  const id = fileIdSchema.safeParse(fileId);
  return id.success ? asUploader(resolve, (uploads, u) => uploads.getStatus(u, id.data)) : null;
}
