import type { Tx } from '@credalent/db';
import { myApplicationSchema, type CandidateAccountsContract, type MyApplication } from '../contracts/index.ts';
import type { LinkMethod } from '../domain/linkCode.ts';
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
  application: Read<{
    id: string;
    stage: RecruiterStage;
    receivedAt: Date;
    removedAt?: Date | null | undefined;
  } | null>;
  /** The application's interviews, and how many rounds the job's plan has. */
  interviews: (
    tx: Tx,
    workspaceId: string,
    application: { id: string; jobId: string },
  ) => Promise<{ interviews: InterviewState[]; rounds: number }>;
  /** True while the workspace is suspended (AIV-P2-037). */
  paused: (tx: Tx, workspaceId: string) => Promise<boolean>;
  /** The evidence portal's `requestFor`: the request waiting for the candidate, or the one they sent. */
  request: Read<MyApplication['request']>;
  listing: (
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ) => Promise<{ title: string; descriptor: string | null; location: string | null; slug: string | null } | null>;
};

/** One of the account's applications as the module may hand it on: the candidate's view, and the ids behind it. */
export type LinkedApplication = {
  workspaceId: string;
  candidateId: string;
  view: MyApplication;
  receivedAt: Date;
  interviews: InterviewState[];
  /** When a person last decided on it, when `decidedAt` was asked for. */
  decidedAt: Date | null;
};

// shortcut: a few small queries per application, one workspace at a time; batch them per workspace if a candidate's list
// grows past a few dozen.
// shortcut: when both merged records had applied to the job, the survivor's application stands and the other's interviews
// stay on the emptied one (interviews schema.ts), so the stage can step back; it follows once a merge moves interviews.
/** Newest first. `decidedAt` (AIV-P2-193) is the one read My applications does not need. */
export async function readLinkedApplications(
  ports: MyApplicationsPorts & {
    decidedAt?: Read<Date | null>;
  },
  accountId: string,
): Promise<LinkedApplication[]> {
  const targets = await ports.accounts.withAccount(accountId, (ctx) => ports.accounts.listMyApplicationTargets(ctx));
  // By application: two linked records merged into one person are one application.
  const found = new Map<string, LinkedApplication>();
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
      const paused = await ports.paused(tx, workspaceId);
      const view = myApplicationSchema.parse({ id: application.id, ...listing, ...stage, request, paused });
      // Only a person's decision dates it: a stage a scoring run moved never does.
      const decided = ['not_advanced', 'round2_shortlist', 'removed'].includes(application.stage);
      const decidedAt = decided
        ? (application.removedAt ?? (await ports.decidedAt?.(tx, workspaceId, candidateId, jobId)) ?? null)
        : null;
      found.set(application.id, {
        workspaceId,
        candidateId,
        view,
        receivedAt: application.receivedAt,
        interviews,
        decidedAt,
      });
    });
  }
  return [...found.values()].toSorted((a, b) => +b.receivedAt - +a.receivedAt);
}

/**
 * The signed-in candidate's applications, newest first. `accountId` is the candidate session's user. Only a workspace
 * the account is linked to, and only a job it consented to there, is ever read.
 */
export const listMyApplications = async (ports: MyApplicationsPorts, accountId: string): Promise<MyApplication[]> =>
  (await readLinkedApplications(ports, accountId)).map(({ view }) => view);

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

/**
 * The candidate withdraws one of their own applications (AIV-P3-014): `withdrawn`, `already` when it had ended or was
 * withdrawn before (nothing changes), or `gone` for any id that is not one of theirs. `applicationId` comes from the
 * browser, so it is only ever compared with the account's own applications. The consent stays open, so My applications
 * keeps showing the application, as "Withdrawn".
 */
export async function withdrawMyApplication(
  ports: Pick<MyApplicationsPorts, 'accounts' | 'inWorkspace' | 'survivingPerson' | 'application'> & {
    /** Intake's `withdrawApplicationAsSystem`, audited by the candidate's record in that workspace; false when ended. */
    withdraw: (tx: Tx, workspaceId: string, applicationId: string, candidateId: string) => Promise<boolean>;
  },
  accountId: string,
  applicationId: string,
): Promise<'withdrawn' | 'already' | 'gone'> {
  const targets = await ports.accounts.withAccount(accountId, (ctx) => ports.accounts.listMyApplicationTargets(ctx));
  for (const { workspaceId, jobId, workspaceCandidateId, grantedAt } of targets) {
    const outcome = await ports.inWorkspace(workspaceId, async (tx) => {
      const candidateId = await ports.survivingPerson(tx, workspaceId, workspaceCandidateId, grantedAt);
      if (!candidateId) return null;
      const application = await ports.application(tx, workspaceId, candidateId, jobId);
      if (application?.id !== applicationId) return null;
      return (await ports.withdraw(tx, workspaceId, applicationId, candidateId)) ? 'withdrawn' : 'already';
    });
    if (outcome) return outcome;
  }
  return 'gone';
}

/** The consent text's version, stored with the consent; bump it when `portal.linkConsent` changes. */
export const ANSWER_CONSENT_TEXT_VERSION = 'answer-evidence-request-v1';

/**
 * Appends the link's entry to the workspace's audit log (`AuditContract.record` fits): the link's id and the method,
 * never the account id, an email or a name (ADR-009).
 */
export type LinkAudit = {
  record(
    ctx: { tx: Tx; workspaceId: string; actor: { type: 'candidate'; id: string } },
    entry: {
      action: 'candidate_accounts.application_linked';
      subject: { type: 'candidate'; id: string };
      after: { link: string; method: LinkMethod };
    },
  ): Promise<void>;
};

/** What linking an answered request needs (AIV-P3-013, AIV-P1-409); the app wires the other modules' parts. */
export type LinkPorts = Pick<MyApplicationsPorts, 'survivingPerson'> & {
  accounts: CandidateAccountsContract;
  /** Whether the verified email is one of the person's email identifiers (candidates' `personHasEmailAsSystem`). */
  emailOnFile: (tx: Tx, workspaceId: string, personId: string, email: string) => Promise<boolean>;
  /**
   * Queues the code's email to the person's address on file in `tx`; false when they have none. Null where no email
   * can be sent (OUTBOUND off): then no code is issued.
   */
  sendCode:
    ((tx: Tx, workspaceId: string, personId: string, code: { id: string; code: string }) => Promise<boolean>) | null;
  audit: LinkAudit;
  /** As in applying: the account's turn, taken before any write under it. */
  lockAccount: (tx: Tx, accountId: string) => Promise<unknown>;
  /** As in applying: the record just linked takes the account's email switches, in `tx`. */
  linked: (tx: Tx, accountId: string, workspaceId: string, candidateId: string) => Promise<void>;
};

/**
 * `linked` at once (the verified email is on file), `codeSent` (a code went to the address on file; the link waits for
 * it) or `refused` (no code could be sent). The answer is sent in every case.
 */
export type LinkOutcome = 'linked' | 'codeSent' | 'refused';

/**
 * Links the account to the candidate record whose emailed request it just answered, with the consent they ticked, over the
 * transaction that recorded the answer (`candidateAccountsIn`), when the account's verified email is on that record
 * (AIV-P1-409); otherwise emails a code to the address on file and links only once it is entered (`confirmLinkCode`).
 * The request is the opened one, never client input. Throws, so nothing is sent, when the request was sent during a
 * merge that has since been undone: its email may have gone to the other person. The page does not offer the link then
 * (`offersLink`), so only an undo meanwhile gets here.
 */
export async function linkAnsweredRequest(
  ports: LinkPorts,
  account: { id: string; verifiedEmail: string },
  { tx, workspaceId, request }: AnsweredRequest,
): Promise<LinkOutcome> {
  const { jobId, candidateId, sentAt } = request;
  // SAFETY: the account must never be linked to someone the recruiter has split from the person who got the email.
  const person = sentAt && (await ports.survivingPerson(tx, workspaceId, candidateId, sentAt));
  if (!sentAt || !person) throw new Error('request not linkable');
  const target = { workspaceId, workspaceCandidateId: candidateId, jobId };
  // SAFETY: a forwarded link or a shared device must not bind another account to the person: only a verified email on
  // file links at once; anyone else proves the address with the code sent there.
  if (await ports.emailOnFile(tx, workspaceId, person, account.verifiedEmail)) {
    await linkAndAudit(ports, tx, account.id, target, 'email-match');
    return 'linked';
  }
  const { sendCode } = ports;
  if (!sendCode) return 'refused';
  await ports.lockAccount(tx, account.id);
  const code = await ports.accounts.withAccount(account.id, (ctx) =>
    ports.accounts.issueLinkCode(ctx, { ...target, sentAt }),
  );
  return (await sendCode(tx, workspaceId, person, code)) ? 'codeSent' : 'refused';
}

/**
 * The code a different account typed (AIV-P1-409): links the answered request it was sent for, in that workspace's
 * transaction, or says why not. `accounts` runs its own account transaction; `accountsIn` joins the workspace's.
 */
export async function confirmLinkCode(
  ports: Pick<LinkPorts, 'survivingPerson' | 'audit' | 'lockAccount' | 'linked'> &
    Pick<MyApplicationsPorts, 'inWorkspace'> & {
      accounts: CandidateAccountsContract;
      accountsIn: (tx: Tx) => CandidateAccountsContract;
    },
  accountId: string,
  code: string,
): Promise<'linked' | 'wrong' | 'expired'> {
  const checked = await ports.accounts.withAccount(accountId, (ctx) => ports.accounts.checkLinkCode(ctx, code));
  if (typeof checked === 'string') return checked;
  const { workspaceId } = checked;
  return ports.inWorkspace(workspaceId, async (tx) => {
    // Before the code's row is touched: deleting the account deletes it.
    await ports.lockAccount(tx, accountId);
    const accounts = ports.accountsIn(tx);
    const target = await accounts.withAccount(accountId, (ctx) => accounts.useLinkCode(ctx, code, workspaceId));
    // The same merge check as at sending: a split since then leads the code to nobody.
    if (!target || !(await ports.survivingPerson(tx, workspaceId, target.workspaceCandidateId, target.sentAt)))
      return 'expired';
    await linkAndAudit({ ...ports, accounts }, tx, accountId, target, 'code');
    return 'linked';
  });
}

async function linkAndAudit(
  { accounts, audit, lockAccount, linked }: Pick<LinkPorts, 'accounts' | 'audit' | 'lockAccount' | 'linked'>,
  tx: Tx,
  accountId: string,
  { workspaceId, workspaceCandidateId, jobId }: { workspaceId: string; workspaceCandidateId: string; jobId: string },
  method: LinkMethod,
): Promise<void> {
  await lockAccount(tx, accountId);
  const link = await accounts.withAccount(accountId, async (account) => {
    const consent = await accounts.recordConsent(account, {
      purpose: 'answer_evidence_request',
      workspaceId,
      jobId,
      textVersion: ANSWER_CONSENT_TEXT_VERSION,
    });
    return accounts.linkToWorkspace(account, {
      consentId: consent.id,
      workspaceId,
      workspaceCandidateId,
      reason: 'answered_evidence_request',
    });
  });
  await linked(tx, accountId, workspaceId, workspaceCandidateId);
  // Last before commit (AGENTS.md 3.6). The link's id, never the account's: the workspace never holds that (ADR-009).
  await audit.record(
    { tx, workspaceId, actor: { type: 'candidate', id: workspaceCandidateId } },
    {
      action: 'candidate_accounts.application_linked',
      subject: { type: 'candidate', id: workspaceCandidateId },
      after: { link: link.id, method },
    },
  );
}

type AnsweredRequest = {
  tx: Tx;
  workspaceId: string;
  request: { jobId: string; candidateId: string; sentAt: Date | null };
};
