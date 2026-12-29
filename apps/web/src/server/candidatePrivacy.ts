import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import { candidateAccountsIn } from '@credalent/candidate-accounts/composition';
import {
  confirmPrivacyRequest,
  createPrivacyRequest,
  openPrivacyRequest,
  holdPersonAsSystem,
  personHasEmailAsSystem,
  readPrivacyLink,
  replacePrivacyToken,
  saveCorrectionText,
  takeCorrectionText,
  survivingPersonAsSystem,
  type Holder,
  type PrivacyLink,
} from '@credalent/candidates/composition';
import type { Tx } from '@credalent/db/client';
import { uuidv7 } from '@credalent/db/uuidv7';
import { scopeToWorkspace, withCandidateAccount } from '@credalent/db/with-workspace';
import { queueAccountEmail } from '@credalent/notifications/composition';
import { randomBytes } from 'node:crypto';
import { getIdentity } from './auth';
import { lockLiveAccount } from './candidateMutes';
import { getDb } from './db';
import { getNotifications } from './notifications';

// "Correct my data" (AIV-P5-061): the candidate's side. The account id comes from the candidate
// session, or from the request a single-use emailed link names, never from the client.

/**
 * Who holds the candidate now: each linked workspace with the record their link leads to. As account deletion does
 * (AIV-P3-014), after an undone merge the linked record counts only when their verified email is on it; and an erased
 * record holds nothing. Leaves the transaction scoped to the last workspace read.
 */
async function holdersOf(tx: Tx, accountId: string, email: string): Promise<Holder[]> {
  const links = await candidateAccountsIn(tx).listMyWorkspaceLinks({ accountId, tx });
  const holders = new Map<string, Set<string>>();
  for (const { workspaceId, workspaceCandidateId, createdAt } of links) {
    await scopeToWorkspace(tx, workspaceId);
    const survivor = await survivingPersonAsSystem(tx, workspaceId, workspaceCandidateId, createdAt);
    const id =
      survivor ??
      ((await personHasEmailAsSystem(tx, workspaceId, workspaceCandidateId, email)) ? workspaceCandidateId : null);
    if (id && (await holdPersonAsSystem(tx, workspaceId, id)))
      holders.set(workspaceId, (holders.get(workspaceId) ?? new Set()).add(id));
  }
  return [...holders].map(([workspaceId, ids]) => ({ workspaceId, candidateIds: [...ids] }));
}

export type RequestOutcome = 'sent' | 'already' | 'nothing_held' | 'unavailable';

/**
 * Records the request and emails the link that confirms it, or sends a new link for one still waiting; one already
 * confirmed is left as it is. `description` is a correction's, and reaches no log, audit value or URL.
 */
export async function requestMyData(
  userId: string,
  email: string,
  input: { kind: 'correct'; description: string },
): Promise<RequestOutcome> {
  // No export, whatever a caller sends: nothing makes the file (#1391, closed as not planned). Until it is reopened a
  // copy is made by hand when someone asks through the Contact page.
  // SAFETY: mutation check: removed this refusal -> "a request for an export sent to the server directly is refused" failed
  if ((input.kind as string) !== 'correct') throw new Error('privacy request kind not offered');
  const outbound = getNotifications();
  // No email, no identity check: nothing is stored.
  if (!outbound) return 'unavailable';
  const db = getDb();
  const audit = createAudit(db);
  return withCandidateAccount(db, userId, async (tx) => {
    await lockLiveAccount(tx, userId);
    const holders = await holdersOf(tx, userId, email);
    if (!holders.length) return 'nothing_held';
    const now = new Date();
    const open = await openPrivacyRequest(tx, userId, input.kind, now);
    if (open && open.status !== 'waiting') return 'already';
    const id = open?.id ?? uuidv7();
    const token = randomBytes(32).toString('base64url');
    await saveCorrectionText(tx, userId, id, input.description);
    const send = () =>
      queueAccountEmail(outbound.notifications, tx, {
        template: 'privacy-check',
        accountId: userId,
        to: email,
        causedBy: id,
        link: `${outbound.origin}/candidates/data-request/${token}`,
      });
    if (open) {
      await replacePrivacyToken(tx, id, token, now);
      await send();
    } else {
      const workspaceIds = holders.map((h) => h.workspaceId);
      await createPrivacyRequest(
        tx,
        { id, accountId: userId, kind: input.kind, workspaceIds, token },
        audit,
        now,
        send,
      );
    }
    return 'sent';
  });
}

/** What a link opens, without using it up. */
export const readIdentityLink = (token: string): Promise<PrivacyLink> =>
  getDb().transaction((tx) => readPrivacyLink(tx, token, new Date()));

/** Uses the link up: the identity check (the link reached the account's verified email, and someone pressed confirm). */
export function confirmIdentity(token: string): Promise<PrivacyLink> {
  const db = getDb();
  return db.transaction((tx) =>
    confirmPrivacyRequest(tx, token, createAudit(db), new Date(), async ({ id, accountId }) => {
      const email = (await getIdentity().getUser(accountId, { tx }))?.email;
      if (!email) throw new Error('privacy request without an account email');
      const accounts = candidateAccountsIn(tx);
      return accounts.withAccount(accountId, async () => {
        const holders = await holdersOf(tx, accountId, email);
        const description = await takeCorrectionText(tx, accountId, id);
        if (description === undefined) throw new Error('correction without its description');
        return { holders, description };
      });
    }),
  );
}
