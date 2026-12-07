import type { Tx } from '@credalent/db/client';
import { and, eq, inArray } from 'drizzle-orm';
import type { ConsentStore } from '../application/consent.ts';
import { candidateConsents } from './schema.ts';

/** Candidate consent answers (AIV-P1-200) over a workspace-scoped transaction: the workspace filter, then row-level security. */
export function consentStore(tx: Tx): ConsentStore {
  return {
    async append(row) {
      await tx.insert(candidateConsents).values(row);
    },
    async forInterviews(workspaceId, interviewIds) {
      if (interviewIds.length === 0) return [];
      return tx
        .select()
        .from(candidateConsents)
        .where(
          and(eq(candidateConsents.workspaceId, workspaceId), inArray(candidateConsents.interviewId, interviewIds)),
        );
    },
  };
}
