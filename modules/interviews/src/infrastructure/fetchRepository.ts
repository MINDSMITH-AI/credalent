import type { Tx } from '@credalent/db/client';
import { and, eq, ne } from 'drizzle-orm';
import type { FetchStore } from '../application/teamsTranscripts.ts';
import { teamsFetches } from './schema.ts';

/** Teams transcript fetches (AIV-P2-100) over a workspace-scoped transaction: the workspace filter, then row-level security. */
export function fetchStore(tx: Tx): FetchStore {
  return {
    async find(workspaceId, interviewId) {
      const [row] = await tx
        .select({ status: teamsFetches.status, at: teamsFetches.at })
        .from(teamsFetches)
        .where(and(eq(teamsFetches.workspaceId, workspaceId), eq(teamsFetches.interviewId, interviewId)));
      return row ?? null;
    },
    async set(row) {
      await tx
        .insert(teamsFetches)
        .values(row)
        .onConflictDoUpdate({
          target: [teamsFetches.workspaceId, teamsFetches.interviewId],
          set: { status: row.status, at: row.at },
          setWhere: ne(teamsFetches.status, 'received'),
        });
    },
  };
}
