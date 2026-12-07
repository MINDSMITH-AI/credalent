import type { Tx } from '@credalent/db/client';
import { and, eq, isNull } from 'drizzle-orm';
import type { LinkStore } from '../application/candidateLinks.ts';
import { candidateLinks } from './schema.ts';

/** Candidate links (AIV-P1-199) over a workspace-scoped transaction: the workspace filter, then row-level security. */
export function linkStore(tx: Tx): LinkStore {
  return {
    async issue(link, at) {
      // One open link per interview: a new one revokes the old.
      await tx
        .update(candidateLinks)
        .set({ revokedAt: at })
        .where(
          and(
            eq(candidateLinks.workspaceId, link.workspaceId),
            eq(candidateLinks.interviewId, link.interviewId),
            isNull(candidateLinks.revokedAt),
          ),
        );
      await tx.insert(candidateLinks).values(link);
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
