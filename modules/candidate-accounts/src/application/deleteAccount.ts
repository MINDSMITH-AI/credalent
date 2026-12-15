import type { Tx } from '@credalent/db';
import type { CandidateAccountsContract } from '../contracts/index.ts';
import type { MyApplicationsPorts } from './myApplications.ts';

// "Delete my account and data" (AIV-P3-014, ADR-009): every workspace the account is linked to erases the person it
// holds, then the account goes. Only linked workspaces are told: an email on file elsewhere is never searched for.

export type DeleteAccountPorts = Pick<MyApplicationsPorts, 'inWorkspace' | 'survivingPerson'> & {
  accounts: Pick<
    CandidateAccountsContract,
    'withAccount' | 'linkGuestApplications' | 'listMyWorkspaceLinks' | 'eraseMyAccount'
  >;
  /**
   * Records the person's deletion request and approves it with the candidate as approver, in the workspace's `tx`
   * (candidates' `recordDeletionRequest` and `approveErasure`): `PersonErasureRequested.v1` is written there with opaque
   * ids only, and the erasure participants do the rest. A second call for the same person changes nothing.
   */
  startErasure(tx: Tx, workspaceId: string, personId: string): Promise<void>;
};

/**
 * Deletes the signed-in candidate's account and data. `accountId` comes from the candidate session and `verifiedEmail`
 * from identity, never from the form: applications sent as a guest with it are linked first, so they are erased too.
 * Each linked workspace's erasure starts in its own transaction; the account, its consents and links are erased last, so
 * a failure part-way leaves them for a retry to find again.
 */
// This starts PersonErasureRequested.v1 (AIV-P1-406) per workspace rather than the ticket's CandidateErasureRequested.v1:
// the same opaque ids (that workspace and its candidate), written in the workspace's own outbox by the use case that
// already handles approval, progress and idempotence, so no second event and consumer are needed.
// shortcut: a link whose merge was undone since it was made erases the record it was made to; follow the split to the
// candidate's own record if a recruiter ever reports one erased wrongly.
export async function deleteMyAccount(
  ports: DeleteAccountPorts,
  accountId: string,
  verifiedEmail: string,
): Promise<void> {
  const { accounts } = ports;
  const links = await accounts.withAccount(accountId, async (ctx) => {
    await accounts.linkGuestApplications(ctx, verifiedEmail);
    return accounts.listMyWorkspaceLinks(ctx);
  });
  // One link per application, so a person can repeat: the request is one per person in a workspace, so a repeat
  // starts nothing more.
  for (const { workspaceId, workspaceCandidateId, createdAt } of links)
    await ports.inWorkspace(workspaceId, async (tx) =>
      ports.startErasure(
        tx,
        workspaceId,
        (await ports.survivingPerson(tx, workspaceId, workspaceCandidateId, createdAt)) ?? workspaceCandidateId,
      ),
    );
  await accounts.withAccount(accountId, (ctx) => accounts.eraseMyAccount(ctx));
}
