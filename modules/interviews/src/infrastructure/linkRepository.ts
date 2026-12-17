import type { Tx } from '@credalent/db/client';
import { and, asc, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { LinkStore } from '../application/candidateLinks.ts';
import { candidateLinks, interview } from './schema.ts';

/** Candidate links (AIV-P1-199) over a workspace-scoped transaction: the workspace filter, then row-level security. */
export function linkStore(tx: Tx): LinkStore {
  return {
    async issue(link, at, scheduledAt) {
      // The round's rows are locked first (in id order), so two links issued for it at once queue and the second revokes the first.
      const rows = await tx
        .select({ id: interview.id, status: interview.status, scheduledAt: interview.scheduledAt })
        .from(interview)
        .where(
          and(
            eq(interview.workspaceId, link.workspaceId),
            eq(interview.applicationId, link.applicationId),
            eq(interview.round, link.round),
          ),
        )
        .orderBy(asc(interview.id))
        .for('update');
      const locked = rows.find((row) => row.id === link.interviewId);
      if (!locked || locked.status !== 'scheduled' || locked.scheduledAt?.getTime() !== scheduledAt.getTime())
        return null;
      // One open link per round: a new one revokes the old.
      const revoked = await tx
        .update(candidateLinks)
        .set({ revokedAt: at })
        .where(
          and(
            eq(candidateLinks.workspaceId, link.workspaceId),
            eq(candidateLinks.applicationId, link.applicationId),
            eq(candidateLinks.round, link.round),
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
        .selectDistinct({ interviewId: interview.id })
        .from(interview)
        .innerJoin(
          candidateLinks,
          and(
            eq(candidateLinks.workspaceId, interview.workspaceId),
            eq(candidateLinks.applicationId, interview.applicationId),
            eq(candidateLinks.round, interview.round),
          ),
        )
        .where(
          and(
            eq(interview.workspaceId, workspaceId),
            inArray(interview.id, interviewIds),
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
    async markSeen(workspaceId, linkId, at) {
      await tx
        .update(candidateLinks)
        .set({ seenAt: at })
        .where(and(eq(candidateLinks.workspaceId, workspaceId), eq(candidateLinks.id, linkId)));
    },
    async seenAt(workspaceId, interviewId, at) {
      const [row] = await tx
        .select({ seenAt: candidateLinks.seenAt })
        .from(interview)
        .innerJoin(
          candidateLinks,
          and(
            eq(candidateLinks.workspaceId, interview.workspaceId),
            eq(candidateLinks.applicationId, interview.applicationId),
            eq(candidateLinks.round, interview.round),
          ),
        )
        .where(
          and(
            eq(interview.workspaceId, workspaceId),
            eq(interview.id, interviewId),
            isNull(candidateLinks.revokedAt),
            gt(candidateLinks.expiresAt, at),
          ),
        );
      return row?.seenAt;
    },
  };
}
