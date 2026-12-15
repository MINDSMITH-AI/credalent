import type { ErasureParticipant } from '@credalent/db/consumer';
import { sql } from 'drizzle-orm';

/**
 * Decisions' erasure participant (AIV-P1-406): the person's pack memberships, summaries, facts, decisions, hires and
 * client responses, and their place in each client link's stored view, through `decisions.erase_candidate` (migration
 * 0019): the app role may not delete those rows itself. The packs and their other members stay.
 */
// shortcut: a client link's view is stripped of the person's `members` entry and `recommended` id only; any other part
// of the stored view that quotes them by name stays until the link expires. Store the view by member id if that grows.
export const decisionsErasure: ErasureParticipant = {
  name: 'decisions',
  async erase(tx, workspaceId, personId) {
    const [row] = await tx.execute<{ counts: Record<string, number> }>(
      sql`select "decisions"."erase_candidate"(${workspaceId}::uuid, ${personId}::uuid) as counts`,
    );
    return row?.counts ?? {};
  },
};
