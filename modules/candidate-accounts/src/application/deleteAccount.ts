import type { Tx } from '@credalent/db';
import type { CandidateAccountsContract } from '../contracts/index.ts';
import type { MyApplicationsPorts } from './myApplications.ts';

// "Delete my account and data" (AIV-P3-014, ADR-009): every workspace the account is linked to erases the person it
// holds, then the account goes. Only linked workspaces are told: an email on file elsewhere is never searched for.

export type DeleteAccountPorts = Pick<MyApplicationsPorts, 'inWorkspace' | 'survivingPerson'> & {
  /** Whether the verified email is one of the person's email identifiers (candidates' `personHasEmailAsSystem`). */
  emailOnFile: (tx: Tx, workspaceId: string, personId: string, email: string) => Promise<boolean>;
  accounts: Pick<
    CandidateAccountsContract,
    'withAccount' | 'linkGuestApplications' | 'listMyWorkspaceLinks' | 'eraseMyAccount'
  >;
  /**
   * Records the person's deletion request and approves it with the candidate as approver, in the workspace's `tx`
   * (candidates' `recordDeletionRequest` and `approveErasure`): `PersonErasureRequested.v1` is written there with opaque
   * ids only, and the erasure participants do the rest. A second call for the same person changes nothing.
   * `accountRequestId` is what the first call returned: one opaque id for all this deletion's requests (AIV-P5-018).
   */
  startErasure(tx: Tx, workspaceId: string, personId: string, accountRequestId?: string): Promise<string>;
  /** Deletes what other modules hold for the account, in the account's own last `tx`: all of it goes with it or none. */
  eraseAccountData(tx: Tx, accountId: string): Promise<void>;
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
// shortcut: a link whose merge was undone since it was made, to a record without her verified email, is skipped and
// returned (opaque ids) for the caller to log: that record may be someone else's, so an operator resolves it by hand.
export async function deleteMyAccount(
  ports: DeleteAccountPorts,
  accountId: string,
  verifiedEmail: string,
): Promise<{ skipped: { linkId: string; workspaceId: string }[] }> {
  const { accounts } = ports;
  const links = await accounts.withAccount(accountId, async (ctx) => {
    await accounts.linkGuestApplications(ctx, verifiedEmail);
    return accounts.listMyWorkspaceLinks(ctx);
  });
  const skipped: { linkId: string; workspaceId: string }[] = [];
  // One link per application, so a person can repeat: the request is one per person in a workspace, so a repeat
  // starts nothing more.
  // shortcut: in a retry after an erasure has run, a link to a merged-away record leads to that record again (its merge
  // went with the person), so a second, empty request is recorded for it; if that link comes first it also starts a new
  // id and the operator queue shows two rows. Store the id on the account if that is ever seen.
  let accountRequestId: string | undefined;
  for (const { id, workspaceId, workspaceCandidateId, createdAt } of links)
    await ports.inWorkspace(workspaceId, async (tx) => {
      const person = await ports.survivingPerson(tx, workspaceId, workspaceCandidateId, createdAt);
      // SAFETY: after an undone merge the linked record may be another person's: erase it only if her email is on it.
      if (person || (await ports.emailOnFile(tx, workspaceId, workspaceCandidateId, verifiedEmail)))
        accountRequestId = await ports.startErasure(tx, workspaceId, person ?? workspaceCandidateId, accountRequestId);
      else skipped.push({ linkId: id, workspaceId });
    });
  await accounts.withAccount(accountId, async (ctx) => {
    await ports.eraseAccountData(ctx.tx, accountId);
    await accounts.eraseMyAccount(ctx);
  });
  return { skipped };
}
