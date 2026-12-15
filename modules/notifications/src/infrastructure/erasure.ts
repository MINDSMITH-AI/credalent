import type { ErasureParticipant } from '@credalent/db/consumer';
import { and, eq } from 'drizzle-orm';
import { message } from './schema.ts';

/** Notifications' erasure participant (AIV-P1-406): the sealed emails to the person that name them as the candidate. */
// shortcut: an email to the candidate stored without `candidate_id` (an evidence request, an interview invitation) keeps
// its sealed copy; tag those sends with the candidate, or delete by recipient hash, before the pilot takes erasures.
export const notificationsErasure: ErasureParticipant = {
  name: 'notifications',
  async erase(tx, workspaceId, personId) {
    const gone = await tx
      .delete(message)
      .where(and(eq(message.workspaceId, workspaceId), eq(message.candidateId, personId)))
      .returning({ id: message.id });
    return { message: gone.length };
  },
};
