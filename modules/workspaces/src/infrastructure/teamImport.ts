import type { Tx } from '@credalent/db/client';
import { and, asc, eq, inArray, lt } from 'drizzle-orm';
import type { TeamImportStore } from '../application/teamImport.ts';
import { teamImport, teamImportRow } from './schema.ts';

const listOf = (workspaceId: string) => eq(teamImport.workspaceId, workspaceId);
const rowsOf = (workspaceId: string) => eq(teamImportRow.workspaceId, workspaceId);

/** The list of new people over a workspace-scoped transaction: the filter here, row-level security behind it. */
export function teamImportStore(tx: Tx): TeamImportStore {
  return {
    async find(workspaceId, lock) {
      const query = tx.select().from(teamImport).where(listOf(workspaceId));
      const [list] = await (lock ? query.for('update') : query);
      if (!list) return null;
      const rows = await tx
        .select({
          id: teamImportRow.id,
          name: teamImportRow.name,
          email: teamImportRow.email,
          role: teamImportRow.role,
          groupName: teamImportRow.groupName,
          sending: teamImportRow.sending,
          notSent: teamImportRow.notSent,
        })
        .from(teamImportRow)
        .where(rowsOf(workspaceId))
        .orderBy(asc(teamImportRow.position));
      return { list, rows };
    },
    async replace(workspaceId, list, rows) {
      await tx.delete(teamImport).where(listOf(workspaceId));
      await tx.insert(teamImport).values({ workspaceId, ...list });
      await tx.insert(teamImportRow).values(rows.map((row, position) => ({ ...row, workspaceId, position })));
    },
    async update(workspaceId, change) {
      await tx.update(teamImport).set(change).where(listOf(workspaceId));
    },
    async updateRows(workspaceId, rowIds, change) {
      await tx
        .update(teamImportRow)
        .set(change)
        .where(and(rowsOf(workspaceId), inArray(teamImportRow.id, [...rowIds])));
    },
    async deleteRow(workspaceId, rowId) {
      await tx.delete(teamImportRow).where(and(rowsOf(workspaceId), eq(teamImportRow.id, rowId)));
    },
  };
}

/** Deletes the workspace's list, its rows with it, when it was last touched before `before`. Whether there was one. */
export async function deleteTeamImportBefore(tx: Tx, workspaceId: string, before: Date): Promise<boolean> {
  const gone = await tx
    .delete(teamImport)
    .where(and(listOf(workspaceId), lt(teamImport.keptSince, before)))
    .returning({ id: teamImport.id });
  return gone.length > 0;
}
