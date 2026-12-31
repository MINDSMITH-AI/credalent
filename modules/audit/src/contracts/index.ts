// The only public surface of @credalent/audit (ADR-002).
import type { Tx } from '@credalent/db';
import type { AuditContext } from '../application/audit.ts';
import type {
  Action,
  AuditEntry,
  JobTrailEntry,
  NewEntry,
  NewPlatformEntry,
  PlatformEntryPage,
  PlatformNews,
  PlatformEntryQuery,
  Subject,
} from '../domain/entry.ts';

export { AuditError, auditReasonSchema, JOB_TRAIL_ACTIONS, PLATFORM_ACTIONS, REASON_MAX } from '../domain/entry.ts';
export type {
  Action,
  Actor,
  ActorType,
  AuditEntry,
  AuditErrorCode,
  JobTrailAction,
  JobTrailEntry,
  NewEntry,
  NewPlatformEntry,
  PlatformAction,
  PlatformEntry,
  PlatformEntryPage,
  PlatformNews,
  PlatformEntryQuery,
  Subject,
  Values,
} from '../domain/entry.ts';
export type { AuditContext } from '../application/audit.ts';

/** Workspace ids and actors come from the request context, never from client input (ADR-005). */
export interface AuditContract {
  /**
   * Appends an entry inside the caller's `withWorkspace` transaction (`ctx.tx`), so it commits or rolls back with the
   * change it records. Make it the last statement before commit (AGENTS.md 3.6). Throws `AuditError`
   * (`unknown_action`, `note_required`, `personal_data`). `before` and `after` hold opaque ids, field names, enum
   * values and numbers, never names, contact details or free text about a candidate (AGENTS.md 1.2).
   */
  record(ctx: AuditContext, entry: NewEntry): Promise<void>;
  /**
   * Every entry about `subject` in the workspace, oldest first. With `within`, read in the caller's `withWorkspace`
   * transaction for `workspaceId` (no second connection); otherwise in a transaction of its own.
   */
  listFor(workspaceId: string, subject: Subject, within?: { tx: Tx }): Promise<AuditEntry[]>;
  /**
   * The last `limit` things this member did in the workspace (AIV-P2-212), newest first, read in the caller's
   * `withWorkspace` transaction. Authorises nothing: the caller checks that it may read about the member first.
   */
  listByActor(workspaceId: string, userId: string, limit: number, within: { tx: Tx }): Promise<AuditEntry[]>;
  /**
   * One job's audit trail (AIV-P2-133): its `JOB_TRAIL_ACTIONS` entries, oldest first, read in the caller's
   * `withWorkspace` transaction. A score change names no job, only its stored result, so pass every result id of the job
   * (`AssessmentContract.resultIdsForJob`); one left out leaves its score changes out. Authorises nothing: the caller
   * checks `audit.export` on the job first.
   */
  listForJob(
    workspaceId: string,
    job: { jobId: string; resultIds: readonly string[] },
    within: { tx: Tx },
  ): Promise<JobTrailEntry[]>;
  /**
   * The operator console's history of one workspace (ADR-012 points 6 and 8): only entries about the workspace itself
   * whose actor is an operator, oldest first, read inside that workspace's scope. Never a member's entry.
   */
  listOperatorEntries(workspaceId: string): Promise<AuditEntry[]>;
  /**
   * What one action was recorded about in a workspace, and when (AIV-P2-252): opaque subject ids and times only, never
   * an actor, a value or a note. For the operator console's counts (ADR-012 point 6), in the workspace's own scope.
   */
  listSubjectsOf(workspaceId: string, action: Action): Promise<{ subjectId: string; occurredAt: Date }[]>;
  /**
   * Which stored result each `score.changed` entry of one cause recorded, with the cause's id (AIV-P2-252): for cause
   * `evidence`, the mapping run that led to the result, or the source, job or application another evidence event named.
   * Two opaque ids an entry; never a score, a level, an actor or a note. For the operator console's counts, in the
   * workspace's own scope.
   */
  listScoreCauses(workspaceId: string, cause: string): Promise<{ resultId: string; causeId: string }[]>;
  /**
   * Appends an operator's action to the platform audit log (ADR-012): no workspace id, its own transaction. Throws
   * `AuditError('unknown_action')`. The actor is the operator's identity user id from the session, never client input.
   * An action on a workspace is also recorded there with `record`, inside `withWorkspace(<that workspace>)`: pass that
   * transaction as `tx` so both entries commit or roll back with the change. Also throws `note_required` and
   * `personal_data`, as `record` does.
   */
  recordPlatform(entry: NewPlatformEntry, tx?: Tx): Promise<void>;
  /**
   * The platform audit log for the operator console (ADR-012 point 8, AIV-P2-053): opaque ids, action, reason, time and
   * platform values, newest first, at most 50 a page. Filters by action, operator, target id and a time range (`from`
   * inclusive, `to` exclusive); the target matches an entry's subject or the `workspaceId` in its values, so a
   * company's id finds what is filed under an invoice, subscription or support request too (AIV-P2-245); pass the
   * previous page's `nextCursor` as `cursor`. Reads through the database function `audit.list_platform_entries`, so
   * `aivera_app` still has no privilege on the table. Throws a `ZodError` for invalid input before any query. Console
   * code only (architecture rule `platform-audit-read-console-only`).
   */
  listPlatformEntries(query?: PlatformEntryQuery): Promise<PlatformEntryPage>;
  /**
   * The newest entries of these actions since a time (at most 50 of each), for the operator bell (AIV-P2-230): never a
   * note. Through the same database function. The caller decides who may see each action; console code and the worker's
   * operator emails only (`platform-audit-read-console-only`).
   */
  listPlatformNews(actions: readonly string[], since: Date): Promise<PlatformNews[]>;
}
