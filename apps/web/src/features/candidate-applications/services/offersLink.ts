import { getMyRequest } from '@/server/candidateApplications';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { pilotMode } from '@/server/flags';
import { getPortal } from '@/server/portal';

/**
 * Whether an emailed link's page asks to link the answer to the visitor's account (AIV-P3-013): a candidate is signed in
 * and the request is not in their My applications already. Never while the candidate site is closed.
 */
export async function offersLink(token: string): Promise<boolean> {
  const userId = pilotMode() ? null : await getCandidateSessionUserId();
  if (!userId) return false;
  const opened = await getPortal().withToken(token, async ({ request }) => request.id);
  return opened !== null && (await getMyRequest(userId, opened.value)) === null;
}
