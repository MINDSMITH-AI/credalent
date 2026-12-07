import type { Tx } from '@credalent/db/client';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { LinkStore } from '../application/candidateLinks.ts';
import { candidateLinks, interview } from './schema.ts';

/** Candidate links (AIV-P1-199) over a workspace-scoped transaction: the workspace filter, then row-level security. */
export function linkStore(tx: Tx): LinkStore {
  return {
    async issue(link, at, scheduledAt) {
      // The interview's row is locked first, so two links issued at once queue and the second revokes the first.
      const [locked] = await tx
        .select({ id: interview.id })
        .from(interview)
        .where(
          and(
            eq(interview.workspaceId, link.workspaceId),
            eq(interview.id, link.interviewId),
            eq(interview.status, 'scheduled'),
            eq(interview.scheduledAt, scheduledAt),
          ),
        )
        .for('update');
      if (!locked) return null;
      // One open link per interview: a new one revokes the old.
      const revoked = await tx
        .update(candidateLinks)
        .set({ revokedAt: at })
        .where(
          and(
            eq(candidateLinks.workspaceId, link.workspaceId),
            eq(candidateLinks.interviewId, link.interviewId),
            isNull(candidateLinks.revokedAt),
          ),
        )
        .returning({ expiresAt: candidateLinks.expiresAt });
      await tx.insert(candidateLinks).values(link);
      // One that had already expired was not open to replace.
      return revoked.some((old) => old.expiresAt > at);
    },
    async openFor(workspaceId, interviewIds, at) {
      if (interviewIds.length === 0) return [];
      const rows = await tx
        .selectDistinct({ interviewId: candidateLinks.interviewId })
        .from(candidateLinks)
        .where(
          and(
            eq(candidateLinks.workspaceId, workspaceId),
            inArray(candidateLinks.interviewId, interviewIds),
            isNull(candidateLinks.revokedAt),
            gt(candidateLinks.expiresAt, at),
          ),
        );
      return rows.map((row) => row.interviewId);
    },
    async findByHash(workspaceId, tokenHash) {
      const [row] = await tx
        .select()
        .from(candidateLinks)
        .where(and(eq(candidateLinks.workspaceId, workspaceId), eq(candidateLinks.tokenHash, tokenHash)));
      return row ?? null;
    },
    async markRead(workspaceId, linkId, at, version) {
      const marked = await tx
        .update(candidateLinks)
        .set({ guidelinesReadAt: at, guidelinesVersion: version })
        .where(
          and(
            eq(candidateLinks.workspaceId, workspaceId),
            eq(candidateLinks.id, linkId),
            isNull(candidateLinks.guidelinesReadAt),
          ),
        )
        .returning({ id: candidateLinks.id });
      return marked.length === 1;
    },
  };
}
