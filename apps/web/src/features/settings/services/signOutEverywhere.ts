'use server';

import { endOwnSession, getIdentity, getSessionUserId } from '@/server/auth';
import { sessionEntry } from '@/server/publicEntry';

/**
 * "Sign out everywhere" (AIV-P1-398): every session of the signed-in person, in any browser and this one, is refused
 * from its next request (`identity.user.sessions_valid_after`); this browser then lands on the sign-in page.
 */
export const signOutEverywhere = sessionEntry(
  "ends every session of the signed-in person's own; acts on no workspace",
  async (): Promise<void> => {
    const userId = await getSessionUserId();
    await endOwnSession('/sign-in', true, async () => {
      if (userId) await getIdentity().revokeSessions(userId);
    });
  },
);
