// Builds the candidate-accounts module for an app (ADR-002: only apps import this).
import { randomInt } from 'node:crypto';
// Not the @credalent/db index: it also exports the migrator, whose module paths do not resolve inside a Next.js bundle.
import type { Db, Tx } from '@credalent/db/client';
import { enqueue } from '@credalent/db/outbox';
import { uuidv7 } from '@credalent/db/uuidv7';
import { withCandidateAccount } from '@credalent/db/with-workspace';
import { sql } from 'drizzle-orm';
import { accountsUseCases, type Ports } from './application/accounts.ts';

export { CONSENT_TEXT_VERSION, CvNotAccepted, submitApplication } from './application/applyToJob.ts';
export type { ApplyForm, ApplyPorts, SignedIn } from './application/applyToJob.ts';
export {
  ANSWER_CONSENT_TEXT_VERSION,
  confirmLinkCode,
  findMyRequest,
  linkAnsweredRequest,
  listMyApplications,
  readLinkedApplications,
  type LinkedApplication,
  withdrawMyApplication,
  type LinkAudit,
  type LinkOutcome,
  type LinkPorts,
  type MyApplicationsPorts,
} from './application/myApplications.ts';
export { deleteMyAccount, type DeleteAccountPorts } from './application/deleteAccount.ts';
import {
  ConsentWithdrawnV1,
  type CandidateAccountsContract,
  type CvCheckResult,
  type CvJob,
} from './contracts/index.ts';
import { checkInThread } from './infrastructure/cvThread.ts';
import { guestKey } from './infrastructure/guestKey.ts';
import { accountStore } from './infrastructure/repository.ts';

export { clearCorrectionTexts, saveCorrectionText, takeCorrectionText } from './infrastructure/repository.ts';
import { outbox } from './infrastructure/schema.ts';

const publishConsentWithdrawn: Ports['publishConsentWithdrawn'] = (tx, consent, withdrawnAt) =>
  enqueue(tx, outbox, ConsentWithdrawnV1, {
    workspaceId: consent.workspaceId,
    payload: { consentId: consent.id, jobId: consent.jobId },
    dedupeKey: `consent-withdrawn:${consent.id}`,
    occurredAt: withdrawnAt,
  });

/**
 * The free CV check (AIV-P3-010): read in memory in a worker thread, answered, and gone. With a published job's public
 * words, the match against it too (AIV-P3-011). Throws `CvUnreadable`.
 */
export const checkCvFile = (bytes: Uint8Array, job?: CvJob): Promise<CvCheckResult> => checkInThread(bytes, job);

const newCode = () => String(randomInt(1_000_000)).padStart(6, '0');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const scopedIn: Ports['scopedIn'] = async (tx, accountId, work) => {
  if (!UUID.test(accountId)) throw new Error('candidateAccountsIn needs a candidate account id (uuid)');
  // Put back what the transaction had after the work, so a workspace transaction never keeps the account's scope
  // (the files policies show an account's files to whoever holds its setting).
  const [before] = await tx.execute<{ account: string | null }>(
    sql`select current_setting('app.candidate_account_id', true) as account`,
  );
  await tx.execute(sql`select set_config('app.candidate_account_id', ${accountId}, true)`);
  // Not in a `finally`: after a failed statement the transaction is aborted and rolls back anyway.
  const result = await work(tx);
  await tx.execute(sql`select set_config('app.candidate_account_id', ${before?.account ?? ''}, true)`);
  return result;
};

/** `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one. */
export function createCandidateAccounts(db: Db, now: () => Date = () => new Date()): CandidateAccountsContract {
  return accountsUseCases({
    storeFor: accountStore,
    inAccount: (accountId, work) => withCandidateAccount(db, accountId, work),
    scopedIn,
    guestKey,
    publishConsentWithdrawn,
    newId: () => uuidv7(),
    newCode,
    now,
  });
}

/**
 * The same module over a transaction the caller already holds (AIV-P3-008): an application from a signed-in candidate
 * records the consent and the workspace link in the workspace transaction that writes the application and its outbox
 * event, so all commit or roll back together. `withAccount` here only sets the account's row-level security setting in
 * that transaction and ensures the account; `identityUserId` comes from the server-side candidate session only.
 */
export function candidateAccountsIn(tx: Tx, now: () => Date = () => new Date()): CandidateAccountsContract {
  return accountsUseCases({
    storeFor: accountStore,
    inAccount: (accountId, work) => scopedIn(tx, accountId, work),
    scopedIn,
    guestKey,
    publishConsentWithdrawn,
    newId: () => uuidv7(),
    newCode,
    now,
  });
}
