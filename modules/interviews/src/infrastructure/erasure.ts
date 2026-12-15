import type { ErasureParticipant } from '@credalent/db/consumer';
import { and, eq } from 'drizzle-orm';
import { interview } from './schema.ts';

/**
 * Interviews' erasure participant (AIV-P1-406): the person's interviews; their scorecards, guides, meeting summaries,
 * transcripts, consents, links, offered times and live tasks cascade.
 */
export const interviewsErasure: ErasureParticipant = {
  name: 'interviews',
  async erase(tx, workspaceId, personId) {
    const gone = await tx
      .delete(interview)
      .where(and(eq(interview.workspaceId, workspaceId), eq(interview.candidateId, personId)))
      .returning({ id: interview.id });
    return { interview: gone.length };
  },
};
