import type { Tx } from '@credalent/db';
import { and, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { GitHubProof } from '../contracts/index.ts';
import { githubProof, githubProofState as state, request } from './schema.ts';

/** The candidate's proofs, newest first: one per sign-in, so an account can appear more than once. */
export function proofsFor(tx: Tx, workspaceId: string, candidateId: string): Promise<GitHubProof[]> {
  return tx
    .select({
      accountId: githubProof.accountId,
      login: githubProof.login,
      requestId: githubProof.requestId,
      provenAt: githubProof.provenAt,
    })
    .from(githubProof)
    .where(and(eq(githubProof.workspaceId, workspaceId), eq(githubProof.candidateId, candidateId)))
    .orderBy(desc(githubProof.provenAt));
}

export function proofStore(tx: Tx, workspaceId: string, requestId: string) {
  const own = and(eq(state.workspaceId, workspaceId), eq(state.requestId, requestId));
  return {
    async issue(stateHash: string, expiresAt: Date) {
      await tx
        .insert(state)
        .values({ workspaceId, requestId, stateHash, expiresAt })
        .onConflictDoUpdate({
          target: [state.workspaceId, state.requestId],
          set: { stateHash, expiresAt, usedAt: null },
        });
    },
    async consume(stateHash: string, now: Date) {
      const rows = await tx
        .update(state)
        .set({ usedAt: now })
        .where(and(own, eq(state.stateHash, stateHash), gt(state.expiresAt, now), isNull(state.usedAt)))
        .returning({ id: state.requestId });
      return rows.length === 1;
    },
    async current(stateHash: string, now: Date) {
      const [row] = await tx
        .select({ used: state.usedAt })
        .from(state)
        .where(and(own, eq(state.stateHash, stateHash), gt(state.expiresAt, now)));
      return !!row?.used;
    },
    /**
     * Drops this request's sign-in and every proof of the account it proved, however it was proven: deleting what she
     * sent leaves no proof of that account behind. Returns the jobs of the other requests that lose theirs.
     */
    async remove() {
      const [mine] = await tx
        .select({ candidateId: githubProof.candidateId, accountId: githubProof.accountId })
        .from(githubProof)
        .where(and(eq(githubProof.workspaceId, workspaceId), eq(githubProof.requestId, requestId)));
      const others = mine
        ? (await proofsFor(tx, workspaceId, mine.candidateId))
            .filter((p) => p.accountId === mine.accountId && p.requestId !== requestId)
            .map((p) => p.requestId)
        : [];
      await tx
        .delete(state)
        .where(and(eq(state.workspaceId, workspaceId), inArray(state.requestId, [requestId, ...others])));
      if (!others.length) return [];
      const changed = await tx
        .update(request)
        .set({ confirmedLogin: null })
        .where(and(eq(request.workspaceId, workspaceId), inArray(request.id, others)))
        .returning({ jobId: request.jobId });
      return changed.map((r) => r.jobId);
    },
    async record(candidateId: string, accountId: number, login: string, provenAt: Date) {
      await tx
        .insert(githubProof)
        .values({ workspaceId, requestId, candidateId, accountId, login, provenAt })
        .onConflictDoNothing();
      return (await proofsFor(tx, workspaceId, candidateId)).some(
        (p) => p.requestId === requestId && p.accountId === accountId && p.login === login,
      );
    },
  };
}
