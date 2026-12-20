import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import { contactableAsSystem, displayNamesInWorkspace, readPersonAsSystem } from '@credalent/candidates/composition';
import type { Tx } from '@credalent/db';
import { hiredAsSystem } from '@credalent/decisions/composition';
import type { Invitee, InvitationPage } from '@credalent/intake';
import { createInvitationPage } from '@credalent/intake/composition';
import { readJobAsSystem } from '@credalent/jobs/composition';
import { workspaceActiveAsSystem, workspaceNameAsSystem } from '@credalent/workspaces/composition';
import { getDb } from './db';

/**
 * Who may be written to about another job (AIV-P2-023): on file under this record, not archived, hired or asking to be
 * deleted. shortcut: a person merged into another since reads as gone; follow the merge if a pilot link ever dies to one.
 */
export async function invitee(
  { tx, workspaceId }: { tx: Tx; workspaceId: string },
  personId: string,
): Promise<Invitee | null> {
  const person = await readPersonAsSystem(tx, workspaceId, personId);
  if (!person || person.mergedIntoId) return null;
  const [listed] = await displayNamesInWorkspace(tx, workspaceId, [personId]);
  if (listed?.archivedAt) return null;
  if (!(await contactableAsSystem(tx, workspaceId, personId))) return null;
  if (await hiredAsSystem(tx, workspaceId, personId)) return null;
  return { displayName: person.unnamed ? '' : person.displayName, email: person.emails[0] ?? null };
}

let page: InvitationPage | undefined;
/** The page behind an invitation to a job: no session; the link's token is the only credential. */
export const getInvitationPage = (): InvitationPage =>
  (page ??= createInvitationPage({
    db: getDb(),
    readJob: readJobAsSystem,
    workspace: async ({ tx, workspaceId }) => {
      const active = await workspaceActiveAsSystem(tx, workspaceId);
      return { active, name: (await workspaceNameAsSystem(tx, workspaceId)) ?? 'Credalent' };
    },
    invitee,
    audit: createAudit(getDb()),
  }));
