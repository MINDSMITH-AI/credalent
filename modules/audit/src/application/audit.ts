import type { Tx } from '@credalent/db';
import {
  type Action,
  assertValidEntry,
  assertValidPlatformEntry,
  type Actor,
  type AuditEntry,
  type JobTrailEntry,
  type NewEntry,
  type NewPlatformEntry,
  personOf,
  type PlatformEntry,
  type PlatformEntryFilter,
  type PlatformEntryPage,
  type PlatformEntryQuery,
  type PlatformNews,
  platformEntryQuerySchema,
  type Subject,
} from '../domain/entry.ts';

/** The store over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type AuditStore = {
  /** With `personNote`, the note is stored in `audit.note` under that id and person, and the entry references it. */
  insert(entry: AuditEntry, personNote?: { id: string; personId: string }): Promise<void>;
  listFor(workspaceId: string, subject: Subject): Promise<AuditEntry[]>;
  /** What this user did, newest first. */
  listByActor(workspaceId: string, userId: string, limit: number): Promise<AuditEntry[]>;
  /** The job's trail (`JOB_TRAIL_ACTIONS`), oldest first. */
  listForJob(workspaceId: string, job: { jobId: string; resultIds: readonly string[] }): Promise<JobTrailEntry[]>;
  /** Entries about the workspace itself written by an operator, oldest first. */
  listOperatorEntries(workspaceId: string): Promise<AuditEntry[]>;
  /** What one action was recorded about, and when: ids and times only. */
  listSubjectsOf(workspaceId: string, action: Action): Promise<{ subjectId: string; occurredAt: Date }[]>;
  /** The stored result and the cause id of each `score.changed` entry with this cause. */
  listScoreCauses(workspaceId: string, cause: string): Promise<{ resultId: string; causeId: string }[]>;
};

export type Ports = {
  storeFor(tx: Tx): AuditStore;
  /** Runs `work` in one transaction scoped to `workspaceId` (row-level security, ADR-005). */
  inWorkspace<T>(workspaceId: string, work: (store: AuditStore) => Promise<T>): Promise<T>;
  /** Appends one platform entry in `tx`, or in its own transaction: it belongs to no workspace (ADR-012). */
  insertPlatform(entry: PlatformEntry, tx?: Tx): Promise<void>;
  /** One page of the platform log through its named read function (ADR-012 point 8), newest first. */
  readPlatform(filter: PlatformEntryFilter): Promise<PlatformEntry[]>;
  readPlatformNews(actions: readonly string[], since: Date): Promise<PlatformNews[]>;
  newId(): string;
  now(): Date;
};

/**
 * Who is writing, from the request context, and the caller's own `withWorkspace(workspaceId)` transaction, so the
 * entry commits or rolls back with the change it records.
 */
export type AuditContext = { tx: Tx; workspaceId: string; actor: Actor; correlationId?: string };

export function auditUseCases({
  storeFor,
  inWorkspace,
  insertPlatform,
  readPlatform,
  readPlatformNews,
  newId,
  now,
}: Ports) {
  return {
    async record({ tx, workspaceId, actor, correlationId }: AuditContext, input: NewEntry): Promise<void> {
      assertValidEntry(input);
      const { action, subject, note, before, after } = input;
      const entry: AuditEntry = {
        id: newId(),
        workspaceId,
        occurredAt: now(),
        actor,
        action,
        subject,
        note: note ?? null,
        before: before ?? null,
        after: after ?? null,
        correlationId: correlationId ?? null,
      };
      // A note about a person is stored apart, so erasing them removes its text (ADR-025).
      const personId = personOf(input);
      await storeFor(tx).insert(entry, personId && entry.note !== null ? { id: newId(), personId } : undefined);
    },

    listFor(workspaceId: string, subject: Subject, within?: { tx: Tx }): Promise<AuditEntry[]> {
      if (within) return storeFor(within.tx).listFor(workspaceId, subject);
      return inWorkspace(workspaceId, (store) => store.listFor(workspaceId, subject));
    },

    listByActor(workspaceId: string, userId: string, limit: number, within: { tx: Tx }): Promise<AuditEntry[]> {
      return storeFor(within.tx).listByActor(workspaceId, userId, limit);
    },

    listForJob(
      workspaceId: string,
      job: { jobId: string; resultIds: readonly string[] },
      within: { tx: Tx },
    ): Promise<JobTrailEntry[]> {
      return storeFor(within.tx).listForJob(workspaceId, job);
    },

    listOperatorEntries(workspaceId: string): Promise<AuditEntry[]> {
      return inWorkspace(workspaceId, (store) => store.listOperatorEntries(workspaceId));
    },

    listSubjectsOf(workspaceId: string, action: Action): Promise<{ subjectId: string; occurredAt: Date }[]> {
      return inWorkspace(workspaceId, (store) => store.listSubjectsOf(workspaceId, action));
    },

    listScoreCauses(workspaceId: string, cause: string): Promise<{ resultId: string; causeId: string }[]> {
      return inWorkspace(workspaceId, (store) => store.listScoreCauses(workspaceId, cause));
    },

    async listPlatformEntries(query: PlatformEntryQuery = {}): Promise<PlatformEntryPage> {
      // Throws a ZodError before any query: a page size over 50, a malformed cursor, an unknown key.
      const filter = platformEntryQuerySchema.parse(query);
      // shortcut: a `targetId` is matched against `before` and `after ->> 'workspaceId'` too (0136), a scan of the whole
      // table; add expression indexes on both when the log makes a company's Activity tab slow.
      const entries = await readPlatform(filter);
      return { entries, nextCursor: entries.length === filter.pageSize ? (entries.at(-1)?.id ?? null) : null };
    },

    listPlatformNews: async (actions: readonly string[], since: Date): Promise<PlatformNews[]> =>
      actions.length ? readPlatformNews(actions, since) : [],

    async recordPlatform(input: NewPlatformEntry, tx?: Tx): Promise<void> {
      assertValidPlatformEntry(input);
      const { actorId, action, subject, note, before, after } = input;
      await insertPlatform(
        {
          id: newId(),
          occurredAt: now(),
          actorId,
          action,
          subject: subject ?? null,
          note: note ?? null,
          before: before ?? null,
          after: after ?? null,
        },
        tx,
      );
    },
  };
}
