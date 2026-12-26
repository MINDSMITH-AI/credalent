// Builds the support module for an app (ADR-002: only apps and tests import this).
import type { AuditContract } from '@credalent/audit';
import type { Db, Tx } from '@credalent/db/client';
import { withWorkspace } from '@credalent/db/with-workspace';
import type { WorkspacesContract } from '@credalent/workspaces';
import { consoleUseCases, type ProblemFixed, type TeamReply } from './application/console.ts';
import { memberUseCases } from './application/member.ts';
import { purgeRequests } from './application/purge.ts';
import type { SupportConsole, SupportContract } from './contracts/index.ts';
import { answerStore, problemStore, supportIndex, supportStore } from './infrastructure/repository.ts';

export { supportErasure as personErasure } from './infrastructure/erasure.ts';

/** A member's requests. Every call runs in the request's `withWorkspace` transaction (`ctx.tx`). */
export function createSupport(
  workspaces: Pick<WorkspacesContract, 'authorize'>,
  audit: Pick<AuditContract, 'record'>,
  now: () => Date = () => new Date(),
): SupportContract {
  return memberUseCases({
    authorize: (ctx, action) => workspaces.authorize(ctx, action),
    storeFor: (ctx) => supportStore(ctx.tx, ctx.workspaceId),
    problemsFor: (ctx) => problemStore(ctx.tx),
    audit,
    now,
  });
}

/** The platform index, outside any workspace. */
const indexOn = (db: Db) => supportIndex((work) => db.transaction(work));

const scoped =
  (db: Db) =>
  <T>(workspaceId: string, work: (store: ReturnType<typeof supportStore>, tx: Tx) => Promise<T>) =>
    withWorkspace(db, workspaceId, (tx) => work(supportStore(tx, workspaceId), tx));

/** The operator team's side. Build it only behind `platformOperator()`: it checks no role itself. */
export function createSupportConsole(
  db: Db,
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>,
  config: {
    /** Workspaces' `activeMemberAsSystem`: whom a request written for a customer may name. */
    isActiveMember(tx: Tx, workspaceId: string, userId: string): Promise<boolean>;
    /** Stores the asker's notification in the reply's transaction. */
    onTeamReply?(tx: Tx, reply: TeamReply): Promise<void>;
    /** Stores the followers' notification in the transaction that stops them following. */
    onProblemFixed?(tx: Tx, fixed: ProblemFixed): Promise<void>;
    now?: () => Date;
  },
): SupportConsole {
  return consoleUseCases({
    ...config,
    inWorkspace: scoped(db),
    index: indexOn(db),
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
    inWorkspace: scoped(db),
    audit: (tx, { workspaceId, requestId }, action) =>
      audit.record(
        { tx, workspaceId, actor: { type: 'system' } },
        {
          action,
          subject: { type: 'support_request', id: requestId },
          ...(action === 'support.request_closed' && { after: { status: 'closed' } }),
        },
      ),
    now,
  });
}
