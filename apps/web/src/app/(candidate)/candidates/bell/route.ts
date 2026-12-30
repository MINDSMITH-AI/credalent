import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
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
    try {
      // The header's number (layout.tsx): what needs the candidate.
      // shortcut: the whole list is read and brought up to date for one number, once a minute per open tab; give the
      // inbox a count-only read when signed-in candidates on dev or the pilot make this load show.
      const waiting = (await readMyNotifications(userId)).items.filter((i) => i.needsYou).length;
      return Response.json({ waiting }, { headers: { 'cache-control': 'private, no-store' } });
    } catch (error) {
      unstable_rethrow(error);
      // The error's type alone (AGENTS.md 1.2): the browser keeps the number it has.
      log.warn(
        { area: 'candidate-notifications', 'error.type': error instanceof Error ? error.name : 'unknown' },
        'count',
      );
      return Response.json({ error: 'failed' }, { status: 500 });
    }
  },
);
