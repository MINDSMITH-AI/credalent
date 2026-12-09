import 'server-only';
import { getDeleteLinks } from '@/server/notifications';
import { openCandidateDeletion } from '@/server/people';
import { deleteToken, type DeleteOpenResult } from '../domain/deleteData.ts';

/**
 * The ids a delete-data link was signed for (AIV-P2-090, AIV-P1-408), or null for a malformed, changed, expired or
 * old-format link, or where no email key is set.
 */
export function verifyDeleteLink(token: unknown): { workspaceId: string; candidateId: string } | null {
  const parsed = deleteToken.safeParse(token);
  return (parsed.success && getDeleteLinks()?.verify(parsed.data)) || null;
}

/**
 * Opening a verified link (AIV-P1-408): emails the candidate a one-time code, unless one is live, the confirmation is
 * locked or a request is already recorded. Records no request: only the code does.
 */
export const openDeleteLink = (ids: { workspaceId: string; candidateId: string }): Promise<DeleteOpenResult> =>
  openCandidateDeletion(ids.workspaceId, ids.candidateId);
