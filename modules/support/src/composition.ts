// Builds the support module for an app (ADR-002: only apps and tests import this).
import type { AuditContract } from '@credalent/audit';
import type { Db, Tx } from '@credalent/db/client';
import { withCandidateAccount, withWorkspace } from '@credalent/db/with-workspace';
import type { WorkspacesContract } from '@credalent/workspaces';
import { insertExampleRequest, type ExampleRequest } from './infrastructure/exampleSeed.ts';
import { sql } from 'drizzle-orm';
import { candidateUseCases } from './application/candidate.ts';
import { consoleUseCases, type CandidateReply, type ProblemFixed, type TeamReply } from './application/console.ts';
import { memberUseCases } from './application/member.ts';
import { purgeRequests } from './application/purge.ts';
import type { SupportConsole, SupportContract } from './contracts/index.ts';
import type { Owner } from './domain/request.ts';
import {
  answerStore,
  candidateQuestions,
  problemStore,
  supportIndex,
  supportStore,
} from './infrastructure/repository.ts';

export { supportErasure as personErasure } from './infrastructure/erasure.ts';
export type { ExampleRequest } from './infrastructure/exampleSeed.ts';

/**
 * One of the business seed's requests (AIV-P2-225), for `tools/seed` only. Its mark is its synthetic workspace, so any
 * other is refused.
 */
export async function seedExampleRequest(
  db: Db,
  isSynthetic: (workspaceId: string) => Promise<boolean>,
  request: ExampleRequest,
): Promise<void> {
  if (!(await isSynthetic(request.workspaceId))) throw new Error('support examples go to synthetic workspaces only');
  await withWorkspace(db, request.workspaceId, (tx) => insertExampleRequest(tx, request));
}
export type { CandidateReply, TeamReply } from './application/console.ts';
export type { CandidateQuestion, CandidateQuestions } from './application/candidate.ts';
export { QUESTIONS_PER_DAY, SupportError } from './domain/request.ts';

/**
 * A candidate's own questions (AIV-P2-194), in `tx`, a transaction scoped to their account (`withCandidateAccount`);
 * the account id comes from the candidate's session only.
 */
export const createCandidateQuestions = (tx: Tx, accountId: string, now: () => Date = () => new Date()) =>
  candidateUseCases({
    store: supportStore(tx, { accountId }),
    questions: candidateQuestions(tx, accountId),
    accountId,
    now,
  });

/** A member's requests. Every call runs in the request's `withWorkspace` transaction (`ctx.tx`). */
export function createSupport(
  workspaces: Pick<WorkspacesContract, 'authorize'>,
  audit: Pick<AuditContract, 'record'>,
  now: () => Date = () => new Date(),
): SupportContract {
  return memberUseCases({
    authorize: (ctx, action) => workspaces.authorize(ctx, action),
    storeFor: (ctx) => supportStore(ctx.tx, { workspaceId: ctx.workspaceId }),
    problemsFor: (ctx) => problemStore(ctx.tx),
    audit,
    now,
  });
}

/** The platform index, outside any workspace. */
const indexOn = (db: Db) => supportIndex((work) => db.transaction(work));

/** Every open request as the operator bell counts it (AIV-P2-230), from the index alone. */
export const openSupportRequests = (db: Db) => indexOn(db).open();

const scoped =
  (db: Db) =>
  <T>(owner: Owner, work: (store: ReturnType<typeof supportStore>, tx: Tx) => Promise<T>) => {
    const inScope = (tx: Tx) => work(supportStore(tx, owner), tx);
    return 'accountId' in owner
      ? withCandidateAccount(db, owner.accountId, inScope)
      : withWorkspace(db, owner.workspaceId, inScope);
  };

/** The operator team's side. Build it only behind `platformOperator()`: it checks no role itself. */
export function createSupportConsole(
  db: Db,
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>,
  config: {
    /** Workspaces' `activeMemberAsSystem`: whom a request written for a customer may name. */
    isActiveMember(tx: Tx, workspaceId: string, userId: string): Promise<boolean>;
    /** Stores the asker's notification in the reply's transaction. */
    onTeamReply?(tx: Tx, reply: TeamReply): Promise<void>;
    /**
     * Required: queues the candidate's one "your question has an answer" email in the reply's transaction (AIV-P2-194;
     * the web app's `supportAnswerEmail`).
     */
    onCandidateReply(tx: Tx, reply: CandidateReply): Promise<void>;
    /** Stores the followers' notification in the transaction that stops them following. */
    onProblemFixed?(tx: Tx, fixed: ProblemFixed): Promise<void>;
    now?: () => Date;
  },
): SupportConsole {
  return consoleUseCases({
    ...config,
    inOwner: scoped(db),
    index: indexOn(db),
    onTx: (tx) => {
      // Transaction-local, as withWorkspace sets them; '' is no scope (the policies read it as null).
      const scope = (workspace: string, account: string) =>
        tx.execute(
          sql`select set_config('app.workspace_id', ${workspace}, true), set_config('app.candidate_account_id', ${account}, true)`,
        );
      return {
        index: supportIndex((work) => work(tx)),
        async scoped(owner) {
          await ('accountId' in owner ? scope('', owner.accountId) : scope(owner.workspaceId, ''));
          return supportStore(tx, owner);
        },
        unscoped: async () => void (await scope('', '')),
      };
    },
    answers: (work) => db.transaction((tx) => work(answerStore(tx), tx)),
    problems: (work) => db.transaction((tx) => work(problemStore(tx), tx)),
    audit,
    now: config.now ?? (() => new Date()),
  });
}

/**
 * The worker's daily retention pass, each request in its own workspace's transaction: closes those left "fixed" for 14
 * days and deletes those closed for 24 months.
 */
export function createSupportPurge(
  db: Db,
  audit: Pick<AuditContract, 'record'>,
  now: () => Date = () => new Date(),
): () => Promise<{ closed: number; requests: number; failed: number }> {
  return purgeRequests({
    index: indexOn(db),
    inOwner: scoped(db),
    audit: async (tx, { owner, requestId }, action) => {
      if ('workspaceId' in owner)
        await audit.record(
          { tx, workspaceId: owner.workspaceId, actor: { type: 'system' } },
          {
            action,
            subject: { type: 'support_request', id: requestId },
            ...(action === 'support.request_closed' && { after: { status: 'closed' } }),
          },
        );
    },
    now,
  });
}

/** Read only while a workspace's admin allows support in (AIV-P5-083): called only from server/operator.ts. */
export { problemWorkspaces, supportErrorContextAsSystem } from './infrastructure/supportReads.ts';
