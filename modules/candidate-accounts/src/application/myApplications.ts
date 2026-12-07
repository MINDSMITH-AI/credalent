import type { Tx } from '@credalent/db';
import { myApplicationSchema, type CandidateAccountsContract, type MyApplication } from '../contracts/index.ts';
import { candidateStage, type InterviewState, type RecruiterStage } from '../domain/stage.ts';

// My applications (AIV-P3-012): the account's own consented applications, each read in its workspace's own scoped
// transaction (ADR-005 point 4). The other modules' reads come in as ports, as in applyToJob.ts; the app wires them.

type Read<T> = (tx: Tx, workspaceId: string, candidateId: string, jobId: string) => Promise<T>;

export type MyApplicationsPorts = {
  accounts: Pick<CandidateAccountsContract, 'withAccount' | 'listMyApplicationTargets'>;
  /** `withWorkspace`: the workspace comes from the account's own link, never from the request. */
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  /**
   * The person a duplicate merge left standing (AIV-P1-018), whose application it now is; null when the link was made
   * during a merge that has since been undone, so it may name someone else.
   */
  survivingPerson: (tx: Tx, workspaceId: string, candidateId: string, linkedAt: Date) => Promise<string | null>;
  application: Read<{ id: string; stage: RecruiterStage; receivedAt: Date } | null>;
  /** The application's interviews, and how many rounds the job's plan has. */
  interviews: (
    tx: Tx,
    workspaceId: string,
    application: { id: string; jobId: string },
  ) => Promise<{ interviews: InterviewState[]; rounds: number }>;
  /** The evidence portal's `requestFor`: the request waiting for the candidate, or the one they sent. */
  request: Read<MyApplication['request']>;
  listing: (
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ) => Promise<{ title: string; descriptor: string | null; location: string | null; slug: string | null } | null>;
};

/**
 * The signed-in candidate's applications, newest first. `accountId` is the candidate session's user. Only a workspace
 * the account is linked to, and only a job it consented to there, is ever read.
 */
// shortcut: a few small queries per application, one workspace at a time; batch them per workspace if a candidate's list
// grows past a few dozen.
// shortcut: when both merged records had applied to the job, the survivor's application stands and the other's interviews
// stay on the emptied one (interviews schema.ts), so the stage can step back; it follows once a merge moves interviews.
export async function listMyApplications(ports: MyApplicationsPorts, accountId: string): Promise<MyApplication[]> {
  const targets = await ports.accounts.withAccount(accountId, (ctx) => ports.accounts.listMyApplicationTargets(ctx));
  // By application: two linked records merged into one person are one application.
  const found = new Map<string, { receivedAt: Date; view: MyApplication }>();
  for (const { workspaceId, jobId, workspaceCandidateId, grantedAt } of targets) {
    await ports.inWorkspace(workspaceId, async (tx) => {
      const candidateId = await ports.survivingPerson(tx, workspaceId, workspaceCandidateId, grantedAt);
      if (!candidateId) return;
      const application = await ports.application(tx, workspaceId, candidateId, jobId);
      const listing = await ports.listing(tx, workspaceId, jobId);
      if (!application || !listing) return;
      const request = await ports.request(tx, workspaceId, candidateId, jobId);
      const { interviews, rounds } = await ports.interviews(tx, workspaceId, { id: application.id, jobId });
      const stage = candidateStage(application.stage, interviews, rounds, request?.state === 'waiting');
      // Strict: a field the contract does not name is refused, never sent on.
      const view = myApplicationSchema.parse({ id: application.id, ...listing, ...stage, request });
      found.set(application.id, { receivedAt: application.receivedAt, view });
    });
  }
  return [...found.values()].toSorted((a, b) => +b.receivedAt - +a.receivedAt).map(({ view }) => view);
}

/**
 * The request `requestId` when it is one the account's own links lead to, for answering it signed in (AIV-P3-013); null
 * for any other, another candidate's among them. `requestId` comes from the browser, so it is only ever compared.
 */
export async function findMyRequest(
  ports: Pick<MyApplicationsPorts, 'accounts' | 'inWorkspace' | 'survivingPerson' | 'request'>,
  accountId: string,
  requestId: string,
): Promise<{ workspaceId: string; requestId: string } | null> {
  const targets = await ports.accounts.withAccount(accountId, (ctx) => ports.accounts.listMyApplicationTargets(ctx));
  for (const { workspaceId, jobId, workspaceCandidateId, grantedAt } of targets) {
    const request = await ports.inWorkspace(workspaceId, async (tx) => {
      const candidateId = await ports.survivingPerson(tx, workspaceId, workspaceCandidateId, grantedAt);
      return candidateId && ports.request(tx, workspaceId, candidateId, jobId);
    });
    if (request && request.id === requestId) return { workspaceId, requestId };
  }
  return null;
}

/** The consent text's version, stored with the consent; bump it when `portal.linkConsent` changes. */
export const ANSWER_CONSENT_TEXT_VERSION = 'answer-evidence-request-v1';

/**
 * Links the account to the candidate record whose emailed request it just answered, with the consent they ticked, over the
 * transaction that recorded the answer (`candidateAccountsIn`). Writes no audit entry: the workspace's log would tell
 * the hiring team that the candidate has an account (ADR-009). The request is the opened one, never client input.
 * Throws, so nothing is sent, when the request was sent during a merge that has since been undone: its email may have
 * gone to the other person. The page does not offer the link then (`offersLink`), so only an undo meanwhile gets here.
 */
export async function linkAnsweredRequest(
  { accounts, survivingPerson }: Pick<MyApplicationsPorts, 'survivingPerson'> & { accounts: CandidateAccountsContract },
  accountId: string,
  { tx, workspaceId, request }: AnsweredRequest,
): Promise<void> {
  const { jobId, candidateId, sentAt } = request;
  // SAFETY: the account must never be linked to someone the recruiter has split from the person who got the email.
  if (!sentAt || !(await survivingPerson(tx, workspaceId, candidateId, sentAt)))
    throw new Error('request not linkable');
  await accounts.withAccount(accountId, async (account) => {
    const consent = await accounts.recordConsent(account, {
      purpose: 'answer_evidence_request',
      workspaceId,
      jobId,
      textVersion: ANSWER_CONSENT_TEXT_VERSION,
    });
    await accounts.linkToWorkspace(account, {
      consentId: consent.id,
      workspaceId,
      workspaceCandidateId: candidateId,
      reason: 'answered_evidence_request',
    });
  });
}

type AnsweredRequest = {
  tx: Tx;
  workspaceId: string;
  request: { jobId: string; candidateId: string; sentAt: Date | null };
};
