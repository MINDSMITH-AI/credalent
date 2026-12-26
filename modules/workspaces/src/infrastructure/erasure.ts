import type { ErasureParticipant } from '@credalent/db/consumer';
import { and, eq, sql } from 'drizzle-orm';
import { connectorConfirmation } from './schema.ts';

/**
 * Workspaces' erasure participant (AIV-P1-548): the prepared connector changes about the person, which hold their id
 * and the recruiter's typed reason (ADR-025).
 */
export const workspacesErasure: ErasureParticipant = {
  name: 'workspaces',
  async erase(tx, workspaceId, personId) {
    const gone = await tx
      .delete(connectorConfirmation)
      .where(
        and(
          eq(connectorConfirmation.workspaceId, workspaceId),
          sql`${connectorConfirmation.input} -> 'fields' ->> 'candidateId' = ${personId}`,
        ),
      )
      .returning({ id: connectorConfirmation.id });
    return { connector_confirmations: gone.length };
  },
};
