import 'server-only';
import { candidateAccountsIn } from '@credalent/candidate-accounts/composition';
import { survivingPersonAsSystem } from '@credalent/candidates/composition';
import type { Tx } from '@credalent/db/client';
import { lockInTransaction, scopeToWorkspace, withCandidateAccount } from '@credalent/db/with-workspace';
import {
  createCandidateInbox,
  DEFAULT_CHOICES,
  mirrorEmailChoices,
  SWITCHABLE,
  type SwitchableSubject,
} from '@credalent/notifications/composition';
import { getDb } from './db';

// The account's email switches, and their copy on each linked candidate record that the worker reads when an email goes
// (AIV-P2-193). The copy is written in the transaction that changes a switch or makes a link, never by a page load.
// The copy sits on the link's own record only: the send check reads every record that is now one person, so an undone
// merge leaves nothing on the other person.

/**
 * One account's writes take turns until commit: a switch change, a new link, the list's sync and the account's deletion.
 * Without it a page load that read before a deletion could store rows that outlive the account.
 */
export const lockAccount = (tx: Tx, accountId: string) => lockInTransaction(tx, `candidate-account:${accountId}`);

export const switchedOff = (choices: Partial<Record<SwitchableSubject, boolean>>) =>
  SWITCHABLE.filter((s) => !(choices[s] ?? DEFAULT_CHOICES[s]));

/** `lockAccount`, refused when the account is gone: a write that waited behind its deletion stores nothing. */
export async function lockLiveAccount(tx: Tx, accountId: string): Promise<void> {
  await lockAccount(tx, accountId);
  // Read without `withAccount`, which would create the deleted account again.
  await candidateAccountsIn(tx).getMyAccount({ accountId, tx });
}

/** From an account-scoped transaction into one linked workspace's scope; the id comes from the account's own link. */
async function mirrorIn(tx: Tx, workspaceId: string, candidateId: string, off: SwitchableSubject[]) {
  await scopeToWorkspace(tx, workspaceId);
  await mirrorEmailChoices(tx, workspaceId, candidateId, off);
}

/** A record linked in `tx`, the workspace's transaction (applying, or answering a request). */
export async function muteNewLink(tx: Tx, accountId: string, workspaceId: string, candidateId: string): Promise<void> {
  await lockAccount(tx, accountId);
  const choices = await candidateAccountsIn(tx).withAccount(accountId, () =>
    createCandidateInbox(tx, accountId).choices(),
  );
  await mirrorEmailChoices(tx, workspaceId, candidateId, switchedOff(choices));
}

/** Applications sent as a guest with this email join the account (AIV-P3-009), with its switches. */
export const claimGuestApplications = (userId: string, verifiedEmail: string): Promise<void> =>
  withCandidateAccount(getDb(), userId, async (tx) => {
    await lockAccount(tx, userId);
    const accounts = candidateAccountsIn(tx);
    const claimed = await accounts.withAccount(userId, (ctx) => accounts.linkGuestApplications(ctx, verifiedEmail));
    if (!claimed.length) return;
    const off = switchedOff(await createCandidateInbox(tx, userId).choices());
    for (const { workspaceId, workspaceCandidateId } of claimed)
      await mirrorIn(tx, workspaceId, workspaceCandidateId, off);
  });

/** One switch, saved and copied to every linked record at once. */
export const setMyEmailChoice = (userId: string, subject: SwitchableSubject, email: boolean): Promise<void> =>
  withCandidateAccount(getDb(), userId, async (tx) => {
    await lockLiveAccount(tx, userId);
    const inbox = createCandidateInbox(tx, userId);
    await inbox.setChoice(subject, email);
    const off = switchedOff(await inbox.choices());
    const accounts = candidateAccountsIn(tx);
    const links = await accounts.listMyApplicationTargets({ accountId: userId, tx });
    for (const { workspaceId, workspaceCandidateId, grantedAt } of links) {
      await scopeToWorkspace(tx, workspaceId);
      const person = await survivingPersonAsSystem(tx, workspaceId, workspaceCandidateId, grantedAt);
      // shortcut: after an undone merge the link is skipped, so a later switch change does not reach that record; record
      // the person each arrival matched (as `survivingPersonAsSystem`'s own shortcut says) to reach it again.
      if (person) await mirrorIn(tx, workspaceId, workspaceCandidateId, off);
    }
  });
