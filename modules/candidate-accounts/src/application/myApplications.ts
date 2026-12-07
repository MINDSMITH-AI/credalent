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
  /** The person a duplicate merge left standing (AIV-P1-018), whose application it now is. */
  survivingPerson: (tx: Tx, workspaceId: string, candidateId: string) => Promise<string>;
  application: Read<{ id: string; stage: RecruiterStage; receivedAt: Date } | null>;
  interviews: (tx: Tx, workspaceId: string, applicationId: string) => Promise<InterviewState[]>;
  /** Whether a sent evidence request waits for the candidate's answer. */
  requestWaiting: Read<boolean>;
  listing: (
    tx: Tx,
    workspaceId: string,
    jobId: string,
  ) => Promise<{ title: string; descriptor: string; location: string | null; slug: string | null } | null>;
};

/**
 * The signed-in candidate's applications, newest first. `accountId` is the candidate session's user. Only a workspace
 * the account is linked to, and only a job it consented to there, is ever read.
 */
// shortcut: a few small queries per application, one workspace at a time; batch them per workspace if a candidate's list
// grows past a few dozen.
export async function listMyApplications(ports: MyApplicationsPorts, accountId: string): Promise<MyApplication[]> {
  const targets = await ports.accounts.withAccount(accountId, (ctx) => ports.accounts.listMyApplicationTargets(ctx));
  // By application: two linked records merged into one person are one application.
  const found = new Map<string, { receivedAt: Date; view: MyApplication }>();
  for (const { workspaceId, jobId, workspaceCandidateId } of targets) {
    await ports.inWorkspace(workspaceId, async (tx) => {
      const candidateId = await ports.survivingPerson(tx, workspaceId, workspaceCandidateId);
      const application = await ports.application(tx, workspaceId, candidateId, jobId);
      const listing = await ports.listing(tx, workspaceId, jobId);
      if (!application || !listing) return;
      const requestWaiting = await ports.requestWaiting(tx, workspaceId, candidateId, jobId);
      const interviews = await ports.interviews(tx, workspaceId, application.id);
      const stage = candidateStage(application.stage, interviews, requestWaiting);
      // Strict: a field the contract does not name is refused, never sent on.
      const view = myApplicationSchema.parse({ id: application.id, ...listing, ...stage, requestWaiting });
      found.set(application.id, { receivedAt: application.receivedAt, view });
    });
  }
  return [...found.values()].toSorted((a, b) => +b.receivedAt - +a.receivedAt).map(({ view }) => view);
}
