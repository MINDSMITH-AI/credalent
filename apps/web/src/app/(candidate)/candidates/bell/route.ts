import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { readMyNotifications } from '@/server/candidateNotifications';
import { candidateSite } from '@/server/flags';
import { sessionEntry } from '@/server/publicEntry';

// AIV-P2-247: the candidate bell's number, polled while a tab is visible. The signed-in candidate's own count, a number
// and nothing else. Outside the proxy's protected paths (not under /candidates/me), as the recruiter bell's (AIV-P1-398):
// a signed-out read gets a 401, never a redirect, and a poll is no activity on the session.
export const GET = sessionEntry(
  "counts only the signed-in candidate's own notifications",
  async (): Promise<Response> => {
    candidateSite();
    const userId = await getCandidateSessionUserId();
    if (!userId) return Response.json({ error: 'unauthorised' }, { status: 401 });
    return Response.json(
      // The header's number (layout.tsx): what needs the candidate.
      { waiting: (await readMyNotifications(userId)).items.filter((i) => i.needsYou).length },
      { headers: { 'cache-control': 'private, no-store' } },
    );
  },
);
