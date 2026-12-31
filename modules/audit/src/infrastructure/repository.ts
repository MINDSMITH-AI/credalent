import type { Tx } from '@credalent/db';
import { and, asc, desc, eq, getTableColumns, inArray, or, sql } from 'drizzle-orm';
import type { AuditStore } from '../application/audit.ts';
import {
  JOB_TRAIL_ACTIONS,
  type Actor,
  type AuditEntry,
  type JobTrailEntry,
  type PlatformAction,
  type PlatformEntry,
  type PlatformEntryFilter,
  type PlatformNews,
  type Values,
} from '../domain/entry.ts';
import { entry, note, platformEntry } from './schema.ts';

type Row = typeof entry.$inferSelect & { noteText: string | null };

const toEntry = ({
  actorType,
  actorId,
  subjectType,
  subjectId,
  seq: _seq,
  noteId,
  noteText,
  note: own,
  ...rest
}: Row): AuditEntry => ({
  ...rest,
  note: own ?? noteText,
  // A note row erased with its person (ADR-025): the entry stays, its text is gone.
  ...(noteId && noteText === null && { noteRemoved: true as const }),
  // entry_actor_id_check guarantees actor_id is set for every actor but system.
  actor: (actorType === 'system' ? { type: 'system' } : { type: actorType, id: actorId }) as Actor,
  subject: { type: subjectType, id: subjectId },
});

/** The note's own text, joined from `audit.note` in the same workspace (ADR-025). */
const withNote = { noteText: note.text };

/**
 * The audit store over a workspace-scoped transaction. The `workspace_id` filter here is the first layer;
 * row-level security on the transaction's `app.workspace_id` is the second (ADR-005).
 */
export function auditStore(tx: Tx): AuditStore {
  return {
    async insert({ actor, subject, note: text, ...rest }, personNote) {
      // A note about a person goes to audit.note first; the entry, the audit write itself, references it by id.
      if (personNote && text !== null)
        await tx
          .insert(note)
          .values({ id: personNote.id, workspaceId: rest.workspaceId, personId: personNote.personId, text });
      await tx.insert(entry).values({
        ...rest,
        note: personNote ? null : text,
        noteId: personNote && text !== null ? personNote.id : null,
        actorType: actor.type,
        actorId: actor.type === 'system' ? null : actor.id,
        subjectType: subject.type,
        subjectId: subject.id,
      });
    },
    async listSubjectsOf(workspaceId, action) {
      return tx
        .select({ subjectId: entry.subjectId, occurredAt: entry.occurredAt })
        .from(entry)
        .where(and(eq(entry.workspaceId, workspaceId), eq(entry.action, action)));
    },
    // shortcut: reads every score change of the workspace; bound it by time when a workspace holds tens of thousands.
    async listScoreCauses(workspaceId, cause) {
      const rows = await tx
        .select({
          resultId: sql<string | null>`${entry.after} ->> 'resultId'`,
          causeId: sql<string | null>`${entry.after} ->> 'causeId'`,
        })
        .from(entry)
        .where(
          and(
            eq(entry.workspaceId, workspaceId),
            eq(entry.action, 'score.changed'),
            sql`${entry.after} ->> 'cause' = ${cause}`,
          ),
        );
      return rows.flatMap((r) => (r.resultId && r.causeId ? [{ resultId: r.resultId, causeId: r.causeId }] : []));
    },
    async listOperatorEntries(workspaceId) {
      const rows = await tx
        .select({ ...getTableColumns(entry), ...withNote })
        .from(entry)
        .leftJoin(note, and(eq(note.workspaceId, entry.workspaceId), eq(note.id, entry.noteId)))
        .where(
          and(
            eq(entry.workspaceId, workspaceId),
            eq(entry.actorType, 'operator'),
            eq(entry.subjectType, 'workspace'),
            eq(entry.subjectId, workspaceId),
          ),
        )
        .orderBy(asc(entry.occurredAt), asc(entry.seq));
      return rows.map(toEntry);
    },
    // shortcut: reads through the workspace's whole log; add an index on (workspace_id, actor_id, occurred_at) if the
    // person's page gets slow.
    async listByActor(workspaceId, userId, limit) {
      const rows = await tx
        .select({ ...getTableColumns(entry), ...withNote })
        .from(entry)
        .leftJoin(note, and(eq(note.workspaceId, entry.workspaceId), eq(note.id, entry.noteId)))
        .where(and(eq(entry.workspaceId, workspaceId), eq(entry.actorType, 'user'), eq(entry.actorId, userId)))
        .orderBy(desc(entry.occurredAt), desc(entry.seq))
        .limit(limit);
      return rows.map(toEntry);
    },
    // shortcut: reads through the workspace's whole log; add an index on after->>'jobId' if an export gets slow.
    async listForJob(workspaceId, { jobId, resultIds }) {
      const rows = await tx
        .select({ ...getTableColumns(entry), ...withNote })
        .from(entry)
        .leftJoin(note, and(eq(note.workspaceId, entry.workspaceId), eq(note.id, entry.noteId)))
        .where(
          and(
            eq(entry.workspaceId, workspaceId),
            inArray(entry.action, [...JOB_TRAIL_ACTIONS]),
            or(
              and(eq(entry.subjectType, 'job'), eq(entry.subjectId, jobId)),
              sql`${entry.after} ->> 'jobId' = ${jobId}`,
              // One JSON parameter: a list of ids would meet PostgreSQL's limit of 65,535 parameters.
              sql`${entry.after} ->> 'resultId' in (select jsonb_array_elements_text(${JSON.stringify(resultIds)}::jsonb))`,
            ),
          ),
        )
        .orderBy(asc(entry.occurredAt), asc(entry.seq));
      return rows.map(toEntry) as JobTrailEntry[];
    },
    async listFor(workspaceId, subject) {
      const rows = await tx
        .select({ ...getTableColumns(entry), ...withNote })
        .from(entry)
        .leftJoin(note, and(eq(note.workspaceId, entry.workspaceId), eq(note.id, entry.noteId)))
        .where(
          and(eq(entry.workspaceId, workspaceId), eq(entry.subjectType, subject.type), eq(entry.subjectId, subject.id)),
        )
        .orderBy(asc(entry.occurredAt), asc(entry.seq));
      return rows.map(toEntry);
    },
  };
}

/** Deletes the text of every note about the person (ADR-025); the entries stay. Returns how many went. */
export async function deletePersonNotes(tx: Tx, workspaceId: string, personId: string): Promise<number> {
  const gone = await tx
    .delete(note)
    .where(and(eq(note.workspaceId, workspaceId), eq(note.personId, personId)))
    .returning({ id: note.id });
  return gone.length;
}

/** Inserts one platform entry; aivera_app may only insert into `audit.platform_entry`, never read or change it. */
export async function insertPlatformEntry(tx: Tx, { subject, ...rest }: PlatformEntry): Promise<void> {
  await tx
    .insert(platformEntry)
    .values({ ...rest, subjectType: subject?.type ?? null, subjectId: subject?.id ?? null });
}

type PlatformRow = {
  id: string;
  occurred_at: string;
  actor_id: string;
  action: PlatformAction;
  subject_type: string | null;
  subject_id: string | null;
  note: string | null;
  before: Values | null;
  after: Values | null;
};

/** One page of the platform log through `audit.list_platform_entries`, the app role's only read of it (ADR-012). */
export async function selectPlatformEntries(
  tx: Tx,
  { action, actorId, targetId, from, to, cursor, pageSize }: PlatformEntryFilter,
): Promise<PlatformEntry[]> {
  const rows = await tx.execute<PlatformRow>(sql`select * from audit.list_platform_entries(
    ${action ?? null}::text, ${actorId ?? null}::uuid, ${targetId ?? null}::uuid, ${from?.toISOString() ?? null}::timestamptz,
    ${to?.toISOString() ?? null}::timestamptz, ${cursor ?? null}::uuid, ${pageSize}::int)`);
  return rows.map(({ occurred_at, actor_id, subject_type, subject_id, ...rest }) => ({
    ...rest,
    occurredAt: new Date(occurred_at),
    actorId: actor_id,
    subject: subject_type && subject_id ? { type: subject_type, id: subject_id } : null,
  }));
}

/**
 * The newest entries of each of `actions` since `since`, without their notes, through the same read function in one query.
 * shortcut: the newest 50 of each action; the bell shows a few of each. Add a grouped count when it must say how many.
 */
export async function selectPlatformNews(tx: Tx, actions: readonly string[], since: Date): Promise<PlatformNews[]> {
  const rows = await tx.execute<Omit<PlatformRow, 'id' | 'note'>>(sql`
    select e.occurred_at, e.actor_id, e.action, e.subject_type, e.subject_id, e.before, e.after
    from jsonb_array_elements_text(${JSON.stringify(actions)}::jsonb) as wanted (action),
      lateral audit.list_platform_entries(wanted.action, null, null, ${since.toISOString()}::timestamptz, null, null, 50) e
    order by e.occurred_at desc`);
  return rows.map(({ occurred_at, actor_id, subject_type, subject_id, ...rest }) => ({
    ...rest,
    occurredAt: new Date(occurred_at),
    actorId: actor_id,
    subject: subject_type && subject_id ? { type: subject_type, id: subject_id } : null,
  }));
}
