import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { MyApplication } from '@credalent/candidate-accounts';
import {
  candidateAccountsIn,
  confirmLinkCode,
  deleteMyAccount,
  findMyRequest,
  listMyApplications,
  readLinkedApplications,
  withdrawMyApplication,
  type LinkPorts,
  type MyApplicationsPorts,
} from '@credalent/candidate-accounts/composition';
import {
  addressOnFileAsSystem,
  approveErasure,
  groupDeletionRequest,
  personHasEmailAsSystem,
  recordDeletionRequest,
  survivingPersonAsSystem,
} from '@credalent/candidates/composition';
import type { Tx } from '@credalent/db/client';
import { latestDecisionAtAsSystem } from '@credalent/decisions/composition';
import { withWorkspace } from '@credalent/db/with-workspace';
import { log } from '@credalent/observability';
import type { PortalKey } from '@credalent/evidence';
import { credalentSender } from '@credalent/notifications';
import { readApplicationStageAsSystem, withdrawApplicationAsSystem } from '@credalent/intake/composition';
import { readInterviewStatesAsSystem } from '@credalent/interviews/composition';
import { readListingAsSystem } from '@credalent/jobs/composition';
import { workspaceSuspendedAsSystem } from '@credalent/workspaces/composition';
import { cache } from 'react';
import { getCandidateAccounts } from './candidateAccounts';
import { getDb } from './db';
import { getNotifications } from './notifications';
import { getPortal } from './portal';
import { eraseMyNotifications } from './candidateErasure';
import { lockAccount, muteNewLink } from './candidateMutes';

const ports = (): MyApplicationsPorts => ({
  accounts: getCandidateAccounts(),
  inWorkspace: (workspaceId, work) => withWorkspace(getDb(), workspaceId, work),
  survivingPerson: survivingPersonAsSystem,
  application: readApplicationStageAsSystem,
  interviews: (tx, workspaceId, application) => readInterviewStatesAsSystem(tx, workspaceId, application, new Date()),
  request: (...args) => getPortal().requestFor(...args),
  listing: readListingAsSystem,
  paused: workspaceSuspendedAsSystem,
});

/**
 * The signed-in candidate's own applications (AIV-P3-012), with the ids and times their notifications are built from
 * (AIV-P2-193). `userId` comes from the candidate session only. Read once a request, for the header's bell and the
 * notifications page.
 */
export const getLinkedApplications = cache((userId: string) =>
  readLinkedApplications({ ...ports(), decidedAt: latestDecisionAtAsSystem }, userId),
);

/**
 * My applications' own read, never the cached one above: the layout's bell starts that before the page has claimed the
 * guest applications, and they would be missing until a reload.
 */
export const getMyApplications = (userId: string): Promise<MyApplication[]> => listMyApplications(ports(), userId);

/** The portal's key for one of the candidate's own requests (AIV-P3-013), or null for any other id. */
export const getMyRequest = (userId: string, requestId: string): Promise<PortalKey | null> =>
  findMyRequest(ports(), userId, requestId);

/** The signed-in candidate withdraws one of their own applications (AIV-P3-014); any other id is `gone`. */
export const withdrawMine = (userId: string, applicationId: string) =>
  withdrawMyApplication(
    {
      ...ports(),
      withdraw: (tx, workspaceId, id, candidateId) =>
        withdrawApplicationAsSystem(tx, workspaceId, id, candidateId, createAudit(getDb())),
    },
    userId,
    applicationId,
  );

/**
 * Deletes the signed-in candidate's account and data (AIV-P3-014): each linked workspace records the request and approves
 * it with the candidate as approver, so its erasure participants run; the account goes last. `verifiedEmail` is
 * identity's, never typed.
 */
export const deleteMine = async (userId: string, verifiedEmail: string): Promise<void> => {
  const audit = createAudit(getDb());
  const { skipped } = await deleteMyAccount(
    {
      accounts: getCandidateAccounts(),
      inWorkspace: (workspaceId, work) => withWorkspace(getDb(), workspaceId, work),
      survivingPerson: survivingPersonAsSystem,
      emailOnFile: personHasEmailAsSystem,
      // Their notifications, choices, questions and answer emails (AIV-P2-193, AIV-P2-194).
      eraseAccountData: eraseMyNotifications,
      startErasure: async (tx, workspaceId, personId, accountRequestId) => {
        const now = new Date();
        await recordDeletionRequest(tx, workspaceId, personId, audit, now, 'candidate site');
        const group = await groupDeletionRequest(tx, workspaceId, personId, accountRequestId);
        await approveErasure(tx, workspaceId, personId, { type: 'candidate', id: personId }, audit, now);
        return group;
      },
    },
    userId,
    verifiedEmail,
  );
  // shortcut: an operator resolves each skipped link (a record that may be someone else's) from this log line, by ids.
  for (const { linkId, workspaceId } of skipped)
    log.warn({ area: 'candidate-delete', linkId, workspaceId }, 'erasure link skipped after an undone merge');
};

/**
 * Queues the link code's email to the person's address on file (AIV-P1-409), Credalent's own, caused by the code's row
 * in the answer's transaction; false when there is no address. Null where nothing may be sent (OUTBOUND): no code then.
 */
function linkCodeSender(): LinkPorts['sendCode'] {
  const outbound = getNotifications();
  if (!outbound) return null;
  const { notifications } = outbound;
  return async (tx, workspaceId, personId, { id, code }) => {
    const to = await addressOnFileAsSystem(tx, workspaceId, personId);
    if (!to) return false;
    await notifications.queueEmail(
      { tx, workspaceId },
      {
        template: 'link-code',
        to,
        causedBy: id,
        sender: credalentSender('Credalent'),
        data: { code, deleteUrl: notifications.deleteUrl(workspaceId, personId) },
      },
    );
    return true;
  };
}

/** Linking an answered request (AIV-P1-409) over the answer's transaction `tx`. */
export const linkPorts = (tx: Tx): LinkPorts => ({
  accounts: candidateAccountsIn(tx),
  survivingPerson: survivingPersonAsSystem,
  emailOnFile: personHasEmailAsSystem,
  sendCode: linkCodeSender(),
  audit: createAudit(getDb()),
  lockAccount,
  linked: muteNewLink,
});

/** The code the signed-in candidate typed (AIV-P1-409); `userId` comes from the candidate session only. */
export const confirmMyLinkCode = (userId: string, code: string) =>
  confirmLinkCode(
    {
      accounts: getCandidateAccounts(),
      accountsIn: (tx) => candidateAccountsIn(tx),
      inWorkspace: (workspaceId, work) => withWorkspace(getDb(), workspaceId, work),
      survivingPerson: survivingPersonAsSystem,
      lockAccount,
      linked: muteNewLink,
      audit: createAudit(getDb()),
    },
    userId,
    code,
  );
