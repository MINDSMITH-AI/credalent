import type { Tx } from '@credalent/db';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { GitHubProof } from '../contracts/index.ts';
import { githubProof, githubProofState as state } from './schema.ts';

export function proofsFor(tx: Tx, workspaceId: string, candidateId: string): Promise<GitHubProof[]> {
  return tx
    .select({
      accountId: githubProof.accountId,
      login: githubProof.login,
      requestId: githubProof.requestId,
      provenAt: githubProof.provenAt,
    })
    .from(githubProof)
    .where(and(eq(githubProof.workspaceId, workspaceId), eq(githubProof.candidateId, candidateId)));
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
    async remove() {
      await tx.delete(state).where(own);
    },
    async record(candidateId: string, accountId: number, login: string, provenAt: Date) {
      await tx
        .insert(githubProof)
        .values({ workspaceId, requestId, candidateId, accountId, login, provenAt })
        .onConflictDoNothing();
      return (await proofsFor(tx, workspaceId, candidateId)).some(
        (p) => p.accountId === accountId && p.login === login,
      );
    },
  };
}
