'use server';

import type { FileStatus } from '@credalent/files';
import { unstable_rethrow } from 'next/navigation';
import type { RequestUploadResult } from '@/features/files/domain/files.ts';
import { getPortal } from '@/server/portal';
import { publicEntry } from '@/server/publicEntry';
import { portalToken, saveInput, type DeleteResult, type SaveResult } from '../domain/portal.ts';
import { portalAllowed } from './limit.ts';
import { completeUpload, failed, requestUpload, saveAnswers, uploadStatus } from './steps.ts';

// The upload portal's actions (AIV-P1-041). No session: the link's token is the only credential, and it opens only its
// own request, read and written in that request's workspace under row-level security. Nothing about the candidate,
// the answers or the token reaches a log (AGENTS.md 1.2).

/** "Save and finish later" keeps the answers against the link; "Send to the hiring team" sends them. */
export const savePortalAnswers = publicEntry(
  "the link's token is the only credential: it saves only its own request's answers, in its own workspace",
  async (input: unknown): Promise<SaveResult> => {
    if (!(await portalAllowed())) return 'limited';
    const parsed = saveInput.safeParse(input);
    if (!parsed.success) return 'invalid';
    const { token, ...answers } = parsed.data;
    return saveAnswers(token, answers);
  },
);

/**
 * "Delete what I sent" (AIV-P1-042): the candidate's deletion request through the link of a request already answered.
 * `gone` for any other link, with nothing about why.
 */
export const deletePortalSubmission = publicEntry(
  "the link's token is the only credential: it deletes only what its own request's candidate sent, in its own workspace",
  async (token: unknown): Promise<DeleteResult> => {
    if (!(await portalAllowed())) return 'limited';
    const parsed = portalToken.safeParse(token);
    if (!parsed.success) return 'gone';
    try {
      return (await getPortal().deleteSubmission(parsed.data)) ?? 'gone';
    } catch (error) {
      unstable_rethrow(error);
      failed('portal submission not deleted', error);
      return 'failed';
    }
  },
);

const keyOf = (token: unknown) => portalToken.safeParse(token).data ?? null;

/** Checks the limits and returns the SAS URL the browser PUTs the file to (AIV-P0-016), as a `portal` file. */
export const requestPortalUpload = publicEntry(
  "the link's token is the only credential: it uploads only as its own request, in its own workspace",
  async (token: unknown, input: unknown): Promise<RequestUploadResult> => requestUpload(() => keyOf(token), input),
);

/** The browser finished its PUT: settled here where scanning is off (dev only), otherwise the scan's status so far. */
export const completePortalUpload = publicEntry(
  "the link's token is the only credential: it settles only its own request's upload",
  async (token: unknown, fileId: unknown): Promise<FileStatus | null> => completeUpload(() => keyOf(token), fileId),
);

/** This link's own upload's status, while the scan runs. */
export const portalUploadStatus = publicEntry(
  "the link's token is the only credential: it reads only its own request's upload status",
  async (token: unknown, fileId: unknown): Promise<FileStatus | null> => uploadStatus(() => keyOf(token), fileId),
);
