'use server';

import { candidateAccountsIn, linkAnsweredRequest } from '@credalent/candidate-accounts/composition';
import { survivingPersonAsSystem } from '@credalent/candidates/composition';
import type { PortalKey } from '@credalent/evidence';
import type { FileStatus } from '@credalent/files';
import { z } from 'zod';
import { completeUpload, portalAllowed, requestUpload, saveAnswers, uploadStatus } from '@/features/evidence-portal';
import { accountSaveInput, linkingSaveInput, type SaveResult } from '@/features/evidence-portal/domain/portal.ts';
import type { RequestUploadResult } from '@/features/files/domain/files.ts';
import { getMyRequest } from '@/server/candidateApplications';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { candidateSite } from '@/server/flags';
import { sessionEntry } from '@/server/publicEntry';

// Answering evidence requests with the candidate session (AIV-P3-013). The first four have the emailed link's actions'
// names and shapes, with the request's id where the token is, so the portal's controller runs either.

/** The session user's own request, or null: an id from the browser is only ever compared with theirs. */
async function mine(userId: string | null, requestId: unknown): Promise<PortalKey | null> {
  const id = z.uuid().safeParse(requestId);
  return userId && id.success ? getMyRequest(userId, id.data) : null;
}

export const savePortalAnswers = sessionEntry(
  "saves answers only to a request the signed-in candidate's own workspace links lead to",
  async (input: unknown): Promise<SaveResult> => {
    candidateSite();
    if (!(await portalAllowed())) return 'limited';
    const parsed = accountSaveInput.safeParse(input);
    if (!parsed.success) return 'invalid';
    const { token: requestId, ...answers } = parsed.data;
    const key = await mine(await getCandidateSessionUserId(), requestId);
    return key ? saveAnswers(key, answers) : 'gone';
  },
);

export const requestPortalUpload = sessionEntry(
  "uploads only to a request the signed-in candidate's own workspace links lead to",
  async (requestId: unknown, input: unknown): Promise<RequestUploadResult> => {
    candidateSite();
    const userId = await getCandidateSessionUserId();
    return requestUpload(() => mine(userId, requestId), input);
  },
);

export const completePortalUpload = sessionEntry(
  "settles only an upload of a request the signed-in candidate's own workspace links lead to",
  async (requestId: unknown, fileId: unknown): Promise<FileStatus | null> => {
    candidateSite();
    const userId = await getCandidateSessionUserId();
    return completeUpload(() => mine(userId, requestId), fileId);
  },
);

export const portalUploadStatus = sessionEntry(
  "reads only an upload of a request the signed-in candidate's own workspace links lead to",
  async (requestId: unknown, fileId: unknown): Promise<FileStatus | null> => {
    candidateSite();
    const userId = await getCandidateSessionUserId();
    return uploadStatus(() => mine(userId, requestId), fileId);
  },
);

/**
 * "Send to the hiring team" on an emailed link, signed in and with the consent ticked: the answers are sent as the link
 * sends them, and the consent and workspace link commit with them or not at all. The workspace learns nothing of it.
 */
export const sendAndLink = sessionEntry(
  "the link's token sends only its own request's answers; the link is made for the signed-in candidate's own account",
  async (input: unknown): Promise<SaveResult> => {
    candidateSite();
    if (!(await portalAllowed())) return 'limited';
    const userId = await getCandidateSessionUserId();
    const parsed = linkingSaveInput.safeParse(input);
    if (!parsed.success) return 'invalid';
    // Signed out since the page opened: nothing is sent, so the candidate does not think it was linked.
    if (!userId) return 'failed';
    const { token, linkConsent: _agreed, ...answers } = parsed.data;
    return saveAnswers(token, answers, (scope) =>
      linkAnsweredRequest(
        { accounts: candidateAccountsIn(scope.tx), survivingPerson: survivingPersonAsSystem },
        userId,
        scope,
      ),
    );
  },
);
