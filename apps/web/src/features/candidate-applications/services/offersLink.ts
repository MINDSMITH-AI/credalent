import 'server-only';
import { survivingPersonAsSystem } from '@credalent/candidates/composition';
import { getMyRequest } from '@/server/candidateApplications';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { pilotMode } from '@/server/flags';
import { getPortal } from '@/server/portal';

/**
 * Whether an emailed link's page asks to link the answer to the visitor's account (AIV-P3-013): a candidate is signed in
 * and the request is not in their My applications already. Never while the candidate site is closed, nor for a request
 * sent during a merge that has since been undone: its email may have gone to the other person.
 */
export async function offersLink(token: string): Promise<boolean> {
  const userId = pilotMode() ? null : await getCandidateSessionUserId();
  if (!userId) return false;
  const opened = await getPortal().withToken(token, async ({ tx, workspaceId, request }) =>
    request.sentAt && (await survivingPersonAsSystem(tx, workspaceId, request.candidateId, request.sentAt))
      ? request.id
      : null,
  );
  return !!opened?.value && (await getMyRequest(userId, opened.value)) === null;
}
