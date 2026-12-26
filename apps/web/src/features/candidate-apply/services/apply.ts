'use server';

import { createHash } from 'node:crypto';
import { createAudit } from '@credalent/audit/composition';
import { isSignedUp } from '@credalent/candidate-accounts';
import { candidateAccountsIn, CvNotAccepted, submitApplication } from '@credalent/candidate-accounts/composition';
import { recordCandidateFactsAsSystem } from '@credalent/intake/composition';
import { FileError, type FileStatus } from '@credalent/files';
import { IntakeError, normalizeApplySource } from '@credalent/intake';
import { log } from '@credalent/observability';
import { ForbiddenError, WorkspacePausedError } from '@credalent/workspaces';
import { unstable_rethrow } from 'next/navigation';
import { fileIdSchema, uploadRequestSchema, type RequestUploadResult } from '@/features/files/domain/files.ts';
import { getApplyReads, getApplyUploads, getCandidateSite } from '@/server/apply';
import { getCandidateAccounts, identityEmail } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { getDb } from '@/server/db';
import { lockAccount, muteNewLink } from '@/server/candidateMutes';
import { getEmailsOff } from '@/server/candidateNotifications';
import { candidateSite } from '@/server/flags';
import { getIntake } from '@/server/intake';
import { sessionEntry } from '@/server/publicEntry';
import { applyInput, filledLinks, type SendResult } from '../domain/apply.ts';
import { confirmApplication } from './confirmation.ts';
import { applyAllowed } from './limit.ts';

// The apply form's actions (AIV-P3-008). Applying needs a completed candidate account (AIV-P3-016), which comes from the
// candidate session only; the job is named by its public slug, never an id. Nothing about the candidate, their files or
// links reaches a log (AGENTS.md 1.2): error types only.
const failed = (area: string, error: unknown) =>
  log.warn({ area: 'apply', 'error.type': error instanceof Error ? error.name : 'unknown' }, area);

/** The session user's account once sign-up is complete (full name and kind of work), else null: a guest is refused here. */
async function applicantAccount(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const accounts = getCandidateAccounts();
  return isSignedUp(await accounts.withAccount(userId, (ctx) => accounts.getMyAccount(ctx))) ? userId : null;
}

/**
 * The form's key as the server stores it, on the uploads and on the application: bound to the account, so another
 * account holding the browser's key reaches nothing. A hash (UUID version 8), because the workspace must not learn the
 * account id (ADR-009).
 */
const ownKey = (accountId: string, applyKey: string): string =>
  createHash('sha256')
    .update(`apply:${accountId}:${applyKey}`)
    .digest('hex')
    .replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-8$3-8$4-$5');

/** "Send application": one application, its consent and workspace link in one transaction. */
export const sendApplication = sessionEntry(
  "applies as the signed-in candidate's own account, with its verified email, to the open job its public slug finds",
  async (input: unknown): Promise<SendResult> => {
    // Closed while the recruiter pilot runs, before any input is read (AIV-P2-094).
    candidateSite();
    if (!(await applyAllowed('write'))) return { ok: false, error: 'limited' };
    try {
      const accountId = await applicantAccount(await getCandidateSessionUserId());
      if (!accountId) return { ok: false, error: 'accountNeeded' };
      const parsed = applyInput.safeParse(input);
      if (!parsed.success) return { ok: false, error: 'invalid' };
      const {
        slug,
        shownEmail,
        applyKey: formKey,
        workLinks,
        fullName,
        location,
        cvFileId,
        source,
        facts,
      } = parsed.data;
      // Read again now, not when the form opened: a form opened before the close day is refused after it (AIV-P3-017).
      const target = await getApplyReads().findApplyTarget(slug);
      if (!target) return { ok: false, error: 'gone' };
      if ('closedOn' in target) return { ok: false, error: 'closed', closedOn: target.closedOn };
      // The identity user's verified email, never one from the browser: the account is linked to the record it finds.
      const verifiedEmail = await identityEmail(accountId);
      if (!verifiedEmail) return { ok: false, error: 'failed' };
      // Another tab signed in as someone else since the form opened.
      if (shownEmail !== verifiedEmail) return { ok: false, error: 'accountChanged' };
      const intake = getIntake();
      const uploads = getApplyUploads();
      const audit = createAudit(getDb());
      const emailOff = await getEmailsOff(accountId);
      await submitApplication(
        {
          site: getCandidateSite(),
          intake,
          accountsIn: (tx) => candidateAccountsIn(tx),
          lockAccount,
          linked: muteNewLink,
          isOwnCleanCv: async (ctx, applyKey, fileId) =>
            ((await uploads?.cleanCvHash({ tx: ctx.tx, workspaceId: ctx.workspaceId, userId: applyKey }, fileId)) ??
              null) !== null,
          confirm: (ctx, sent) => confirmApplication(ctx, target, sent, emailOff),
          notConfirmed: (error) => failed('application confirmation not queued', error),
          // SAFETY: "From the candidate" only here, from her own signed-in apply form (AIV-P2-163).
          recordFacts: async (ctx, { personId }) =>
            facts &&
            recordCandidateFactsAsSystem(ctx.tx, ctx.workspaceId, { personId, jobId: target.jobId }, facts, audit),
          audit,
        },
        target,
        {
          applyKey: ownKey(accountId, formKey),
          fullName,
          location,
          cvFileId,
          links: filledLinks(workLinks),
          source: normalizeApplySource(source),
        },
        { accountId, verifiedEmail },
      );
      return { ok: true };
    } catch (error) {
      unstable_rethrow(error);
      if (error instanceof CvNotAccepted) return { ok: false, error: 'cvNotAccepted' };
      if (error instanceof IntakeError && error.code === 'already_applied')
        return { ok: false, error: 'alreadyApplied' };
      // A workspace that takes no new work reads as a job that is no longer open.
      if (error instanceof WorkspacePausedError || error instanceof ForbiddenError) return { ok: false, error: 'gone' };
      failed('application not sent', error);
      return { ok: false, error: 'failed' };
    }
  },
);

type Uploads = NonNullable<ReturnType<typeof getApplyUploads>>;
/** The refusal of a guest, and of an account with sign-up not finished: trying again cannot help, signing in can. */
type AccountNeeded = 'accountNeeded';
/** Runs `work` as this account's form; null for a closed job (or one past its close day), a bad key, a spent budget or no storage. */
async function asUploader<T>(
  userId: string | null,
  slug: unknown,
  applyKey: unknown,
  work: (uploads: Uploads, u: Parameters<Uploads['getStatus']>[0]) => Promise<T>,
  kind: 'write' | 'step' = 'step',
): Promise<T | AccountNeeded | null> {
  const key = applyInput.shape.applyKey.safeParse(applyKey);
  const where = applyInput.shape.slug.safeParse(slug);
  if (!key.success || !where.success || !(await applyAllowed(kind))) return null;
  const accountId = await applicantAccount(userId);
  if (!accountId) return 'accountNeeded';
  const uploads = getApplyUploads();
  if (!uploads) return null;
  // A job past its close day takes no upload either (AIV-P3-017).
  const target = await getApplyReads().findApplyTarget(where.data);
  return target && !('closedOn' in target)
    ? uploads.inUploader(target.workspaceId, ownKey(accountId, key.data), (u) => work(uploads, u))
    : null;
}

/** Checks the limits and returns the SAS URL the browser PUTs the CV to (AIV-P0-016), as a `cv` file of this form's key. */
export const requestApplyUpload = sessionEntry(
  "uploads only as the signed-in candidate's own form, in the open job's workspace",
  async (
    slug: unknown,
    applyKey: unknown,
    input: unknown,
  ): Promise<RequestUploadResult | { ok: false; error: AccountNeeded }> => {
    // Closed while the recruiter pilot runs, before any input is read (AIV-P2-094).
    candidateSite();
    const request = uploadRequestSchema.safeParse(input);
    // Only a CV: the browser's `purpose` is checked, never trusted to choose another.
    if (!request.success || request.data.purpose !== 'cv') return { ok: false, error: 'failed' };
    const { purpose: _cv, ...file } = request.data;
    try {
      const userId = await getCandidateSessionUserId();
      const ticket = await asUploader(userId, slug, applyKey, (uploads, u) => uploads.requestUpload(u, file), 'write');
      if (ticket === 'accountNeeded') return { ok: false, error: ticket };
      return ticket ? { ok: true, fileId: ticket.fileId, uploadUrl: ticket.uploadUrl } : { ok: false, error: 'failed' };
    } catch (error) {
      unstable_rethrow(error);
      if (error instanceof FileError && (error.code === 'limits.cv' || error.code === 'too_many'))
        return { ok: false, error: error.code === 'too_many' ? 'tooMany' : error.code };
      failed('apply upload request failed', error);
      return { ok: false, error: 'failed' };
    }
  },
);

/** The browser finished its PUT: settled here where scanning is off (dev only), otherwise the scan's status so far. */
export const completeApplyUpload = sessionEntry(
  "settles only an upload of the signed-in candidate's own form",
  async (slug: unknown, applyKey: unknown, fileId: unknown): Promise<FileStatus | AccountNeeded | null> => {
    // Closed while the recruiter pilot runs, before any input is read (AIV-P2-094).
    candidateSite();
    const id = fileIdSchema.safeParse(fileId);
    const userId = await getCandidateSessionUserId();
    return id.success ? asUploader(userId, slug, applyKey, (uploads, u) => uploads.complete(u, id.data)) : null;
  },
);

/** This form's own upload's status, while the scan runs. */
export const applyUploadStatus = sessionEntry(
  "reads only the status of an upload of the signed-in candidate's own form",
  async (slug: unknown, applyKey: unknown, fileId: unknown): Promise<FileStatus | AccountNeeded | null> => {
    // Closed while the recruiter pilot runs, before any input is read (AIV-P2-094).
    candidateSite();
    const id = fileIdSchema.safeParse(fileId);
    const userId = await getCandidateSessionUserId();
    return id.success ? asUploader(userId, slug, applyKey, (uploads, u) => uploads.getStatus(u, id.data)) : null;
  },
);
