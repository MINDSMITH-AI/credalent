import { anyOf, uuidArray } from '@credalent/db/any-of';
import { DbQueryError, type Tx } from '@credalent/db/client';
import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { MergeStore } from '../application/merge.ts';
import type { NoteStore } from '../application/notes.ts';
import type { CandidateStore } from '../application/people.ts';
import { UNNAMED_APPLICANT, type IdentifierType, type Person } from '../domain/person.ts';
import type { Note } from '../domain/note.ts';
import type { DeletionConfirmation } from '../domain/deletionCode.ts';
import { deletionConfirmation, deletionRequest, merge, note, person, personIdentifier } from './schema.ts';
import { forgetWorkspaceCorrections } from './privacyRequests.ts';

/** A deletion request that still stands for its person: one they took back (AIV-P5-086) holds nothing up. */
export const notWithdrawn = sql`${deletionRequest.closedAs} is distinct from 'withdrawn'`;

// Thrown inside a locking round's savepoint to roll it back and lock a larger set (findPeople).
const relock = new Error('relock');

// A Person as the contract gives it: the archive state (AIV-P2-140) is read only where a list shows it, never with a person.
const {
  archivedAt: _a,
  archivedBy: _b,
  archiveReason: _r,
  wasArchivedAt: _w,
  ...personColumns
} = getTableColumns(person);

/**
 * The candidates store over a workspace-scoped transaction. The `workspace_id` filter here is the first layer;
 * row-level security on the transaction's `app.workspace_id` is the second (ADR-005).
 */
export function candidateStore(tx: Tx): CandidateStore & MergeStore {
  const store: CandidateStore & MergeStore = {
    async findPeople(workspaceId, identifiers) {
      const rows = await tx
        .select({ type: personIdentifier.type, personId: personIdentifier.personId })
        .from(personIdentifier)
        .where(
          and(
            eq(personIdentifier.workspaceId, workspaceId),
            or(...identifiers.map((i) => and(eq(personIdentifier.type, i.type), eq(personIdentifier.value, i.value)))),
          ),
        );
      // A merged person's identifiers stay with them, so follow the merges to the person they are part of now: first
      // with plain reads, then lock everyone met in one call, by id, as merge and undo do (lockPeople), so arrivals,
      // merges and undos of the same people queue instead of deadlocking. Read again under the lock: an undo that
      // committed while this waited has cleared merged_into_id, and the arrival is filed by what is true now. The
      // later FOR UPDATE in attachIdentifiers takes a lock already held.
      const ids = new Set(rows.map((row) => row.personId));
      if (ids.size === 0) return [];
      for (const id of ids) {
        const next = (await store.getPerson(workspaceId, id))?.mergedIntoId;
        if (next) ids.add(next);
      }
      // A merge that committed while this waited can point past the locked set. Each round locks in a savepoint, so
      // such a round is rolled back, which releases its locks, and the larger set is locked afresh, still by id.
      let people: Map<string, Person> | null = null;
      for (let round = 0; !people && round < 5; round++) {
        try {
          people = await tx.transaction(async (sp) => {
            const locked = new Map((await candidateStore(sp).lockPeople(workspaceId, [...ids])).map((p) => [p.id, p]));
            const outside = [...locked.values()].flatMap((p) =>
              p.mergedIntoId && !ids.has(p.mergedIntoId) ? [p.mergedIntoId] : [],
            );
            if (outside.length === 0) return locked;
            for (const id of outside) ids.add(id);
            throw relock;
          });
        } catch (error) {
          if (error !== relock) throw error;
        }
      }
      if (!people) throw new Error('merge chain kept changing while it was being locked');
      const found = new Map<string, { person: Person; types: IdentifierType[] }>();
      for (const row of rows) {
        let current = people.get(row.personId);
        for (let hops = 0; current?.mergedIntoId && hops < 20; hops++) current = people.get(current.mergedIntoId);
        if (!current || current.mergedIntoId) throw new Error('identifier holder or merge chain not found');
        const entry = found.get(current.id) ?? { person: current, types: [] };
        entry.types.push(row.type);
        found.set(current.id, entry);
      }
      return [...found.values()].toSorted(
        (a, b) => +a.person.createdAt - +b.person.createdAt || a.person.id.localeCompare(b.person.id),
      );
    },
    async holdersOf(workspaceId, identifiers) {
      const values = [...new Set(identifiers.map((i) => i.value))];
      const rows = values.length
        ? await tx
            .select({ type: personIdentifier.type, value: personIdentifier.value, personId: personIdentifier.personId })
            .from(personIdentifier)
            .where(and(eq(personIdentifier.workspaceId, workspaceId), inArray(personIdentifier.value, values)))
        : [];
      const asked = new Set(identifiers.map((i) => `${i.type}:${i.value}`));
      const held = rows.filter((r) => asked.has(`${r.type}:${r.value}`));
      const people = new Map<string, Person>();
      // One read per link of the longest chain of merges, whatever the number of people.
      for (let ids = [...new Set(held.map((r) => r.personId))]; ids.length > 0;) {
        const read = await store.getPeople(workspaceId, ids);
        for (const p of read) people.set(p.id, p);
        ids = read.flatMap((p) => (p.mergedIntoId && !people.has(p.mergedIntoId) ? [p.mergedIntoId] : []));
      }
      return held.flatMap(({ type, value, personId }) => {
        let current = people.get(personId);
        while (current?.mergedIntoId) current = people.get(current.mergedIntoId);
        return current ? [{ identifier: { type, value }, person: current }] : [];
      });
    },
    // shortcut: no index on `emails`: the check before adding scans the workspace's people once per call; add a GIN index
    // past ~5,000 people, as for detectDuplicates.
    async peopleWithEmail(workspaceId, emails) {
      const rows = await tx
        .select(personColumns)
        .from(person)
        .where(and(eq(person.workspaceId, workspaceId), arrayOverlaps(person.emails, emails)));
      const found: { email: string; person: Person }[] = [];
      for (const row of rows) {
        let current: Person | null = row;
        for (let hops = 0; current?.mergedIntoId && hops < 20; hops++)
          current = await store.getPerson(workspaceId, current.mergedIntoId);
        if (!current || current.mergedIntoId) continue;
        for (const email of row.emails) if (emails.includes(email)) found.push({ email, person: current });
      }
      return found;
    },
    async insertPerson(values, identifiers) {
      try {
        // A savepoint, so a concurrent insert of the same identifier leaves the caller's transaction usable.
        await tx.transaction(async (sp) => {
          await sp.insert(person).values(values);
          await sp
            .insert(personIdentifier)
            .values(identifiers.map((i) => ({ ...i, workspaceId: values.workspaceId, personId: values.id })));
        });
        return true;
      } catch (error) {
        if (error instanceof DbQueryError && error.constraint === 'person_identifier_pkey') return false;
        throw error;
      }
    },
    async attachIdentifiers(workspaceId, personId, identifiers) {
      const added = await tx
        .insert(personIdentifier)
        .values(identifiers.map((i) => ({ ...i, workspaceId, personId })))
        .onConflictDoNothing()
        .returning({ type: personIdentifier.type, value: personIdentifier.value });
      if (added.length === 0) return;
      const [row] = await tx
        .select({ emails: person.emails, phones: person.phones })
        .from(person)
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId)))
        .for('update');
      if (!row) throw new Error('person to attach identifiers to not found');
      const of = (type: string) => added.filter((i) => i.type === type).map((i) => i.value);
      await tx
        .update(person)
        .set({ emails: [...row.emails, ...of('email')], phones: [...row.phones, ...of('phone')] })
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId)));
    },
    async appendContact(workspaceId, personId, contact) {
      const [row] = await tx
        .select({ emails: person.emails, phones: person.phones })
        .from(person)
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId)))
        .for('update');
      if (!row) throw new Error('person to add contact to not found');
      await tx
        .update(person)
        .set({
          emails: [...new Set([...row.emails, ...contact.emails])],
          phones: [...new Set([...row.phones, ...contact.phones])],
        })
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId)));
    },
    getPeople(workspaceId, personIds) {
      return tx
        .select(personColumns)
        .from(person)
        .where(and(eq(person.workspaceId, workspaceId), anyOf(person.id, personIds)));
    },
    async holdPerson(workspaceId, personId) {
      const rows = await tx
        .select({ id: person.id })
        .from(person)
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId)))
        .for('share');
      return rows.length > 0;
    },
    async getPerson(workspaceId, personId) {
      const [row] = await tx
        .select(personColumns)
        .from(person)
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId)));
      return row ?? null;
    },
    async identifierEmails(workspaceId, personId) {
      const rows = await tx
        .select({ value: personIdentifier.value })
        .from(personIdentifier)
        .where(
          and(
            eq(personIdentifier.workspaceId, workspaceId),
            eq(personIdentifier.personId, personId),
            eq(personIdentifier.type, 'email'),
          ),
        )
        .orderBy(asc(personIdentifier.value));
      return rows.map((r) => r.value);
    },
    async deleteSyntheticPeople(workspaceId) {
      const [real] = await tx
        .select({ id: person.id })
        .from(person)
        .where(and(eq(person.workspaceId, workspaceId), eq(person.synthetic, false)))
        .limit(1);
      if (real) return false;
      // Merges and notes name people by foreign key, so they go first.
      await tx.delete(merge).where(eq(merge.workspaceId, workspaceId));
      await tx.delete(note).where(eq(note.workspaceId, workspaceId));
      await tx.delete(personIdentifier).where(eq(personIdentifier.workspaceId, workspaceId));
      await tx.delete(person).where(eq(person.workspaceId, workspaceId));
      await tx.delete(deletionRequest).where(eq(deletionRequest.workspaceId, workspaceId));
      await forgetWorkspaceCorrections(tx, workspaceId);
      await tx.delete(deletionConfirmation).where(eq(deletionConfirmation.workspaceId, workspaceId));
      return true;
    },
    async recordDeletionRequest(row) {
      const inserted = await tx
        .insert(deletionRequest)
        .values(row)
        // A closed request (AIV-P5-086) erased nothing, so asking again starts a new one in its place: new id and date.
        .onConflictDoUpdate({
          target: [deletionRequest.workspaceId, deletionRequest.candidateId],
          set: {
            id: row.id,
            requestedAt: row.requestedAt,
            status: 'open',
            closedAs: null,
            handledBy: null,
            handledAt: null,
            accountRequestId: null,
          },
          setWhere: eq(deletionRequest.status, 'closed'),
        })
        .returning({ id: deletionRequest.id });
      return inserted.length > 0;
    },
    async nameUnnamed(workspaceId, personId, name) {
      const updated = await tx
        .update(person)
        .set({ displayName: name })
        .where(
          and(
            eq(person.workspaceId, workspaceId),
            eq(person.id, personId),
            eq(person.displayName, UNNAMED_APPLICANT),
            isNull(person.mergedIntoId),
          ),
        )
        .returning({ id: person.id });
      return updated.length > 0;
    },
    async replaceEmail(workspaceId, personId, email) {
      const [row] = await tx
        .select({ emails: person.emails })
        .from(person)
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId), isNull(person.mergedIntoId)))
        .for('update');
      if (!row) return 'missing';
      const [holder] = await tx
        .select({ personId: personIdentifier.personId })
        .from(personIdentifier)
        .where(
          and(
            eq(personIdentifier.workspaceId, workspaceId),
            eq(personIdentifier.type, 'email'),
            eq(personIdentifier.value, email),
          ),
        );
      if (holder && holder.personId !== personId) return 'taken';
      const [old] = row.emails;
      if (old !== undefined && old !== email)
        await tx
          .delete(personIdentifier)
          .where(
            and(
              eq(personIdentifier.workspaceId, workspaceId),
              eq(personIdentifier.type, 'email'),
              eq(personIdentifier.value, old),
              eq(personIdentifier.personId, personId),
            ),
          );
      const added = await tx
        .insert(personIdentifier)
        .values({ workspaceId, type: 'email', value: email, personId })
        .onConflictDoNothing()
        .returning({ value: personIdentifier.value });
      // Nothing added and not already this person's: another arrival took it since the check above.
      if (added.length === 0 && !holder) return 'taken';
      await tx
        .update(person)
        .set({ emails: [email, ...row.emails.filter((e) => e !== email && e !== old)] })
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId)));
      return 'done';
    },
    async rename(workspaceId, personId, name) {
      const updated = await tx
        .update(person)
        .set({ displayName: name })
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId), isNull(person.mergedIntoId)))
        .returning({ id: person.id });
      return updated.length > 0;
    },
    // shortcut: every person and deletion request of the workspace, with no cap (the rule asks for everyone); narrow in
    // SQL when a workspace holds tens of thousands of people.
    async listConsiderable(workspaceId) {
      const rows = await tx
        .select({
          id: person.id,
          displayName: person.displayName,
          mergedIntoId: person.mergedIntoId,
          archivedAt: person.archivedAt,
        })
        .from(person)
        .where(eq(person.workspaceId, workspaceId))
        .orderBy(asc(person.createdAt), asc(person.id));
      const asked = await tx
        .select({ candidateId: deletionRequest.candidateId })
        .from(deletionRequest)
        .where(and(eq(deletionRequest.workspaceId, workspaceId), notWithdrawn));
      const into = new Map(rows.map((r) => [r.id, r.mergedIntoId]));
      const rootOf = (id: string) => {
        let at = id;
        for (let hops = 0, next = into.get(at); next && hops < 20; hops++, next = into.get(at)) at = next;
        return at;
      };
      // A request asked through a merged-away record covers the person it is part of.
      const deleting = new Set(asked.map((r) => rootOf(r.candidateId)));
      const merged = Map.groupBy(
        rows.filter((r) => r.mergedIntoId),
        (r) => rootOf(r.id),
      );
      return rows
        .filter((r) => !r.mergedIntoId && !deleting.has(r.id))
        .map((r) => ({
          id: r.id,
          displayName: r.displayName,
          archived: r.archivedAt !== null,
          mergedIds: (merged.get(r.id) ?? []).map((m) => m.id),
        }));
    },
    listPeople(workspaceId) {
      return tx
        .select(personColumns)
        .from(person)
        .where(and(eq(person.workspaceId, workspaceId), isNull(person.mergedIntoId)))
        .orderBy(asc(person.createdAt), asc(person.id));
    },
    async searchPeople(workspaceId, { query, offset, limit, archived, ids, inOrder }) {
      // shortcut: unindexed ilike and a count per search; add a pg_trgm index when a workspace passes ~10,000 people.
      // A fragment of a name or of any email, wildcards in the text taken literally; blank matches everyone.
      const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
      const matches = and(
        eq(person.workspaceId, workspaceId),
        isNull(person.mergedIntoId),
        archived ? isNotNull(person.archivedAt) : isNull(person.archivedAt),
        // A filter's ids may name a record since merged away (a hire is not moved by a merge): follow each up its chain.
        ids
          ? sql`${person.id} in (with recursive up as (
              select p.id, p.merged_into_id from candidates.person as p
                where p.workspace_id = ${workspaceId} and p.id = any(${uuidArray(ids)})
              union select p.id, p.merged_into_id from candidates.person as p
                join up on p.id = up.merged_into_id where p.workspace_id = ${workspaceId}
            ) select id from up)`
          : undefined,
        query
          ? or(
              sql`${person.displayName} ilike ${like}`,
              sql`exists (select 1 from unnest(${person.emails}) as e where e ilike ${like})`,
              // An address received on a record merged directly into this person still finds them. shortcut: one level, not a
              // chain (A into B into C); follow chains with a recursive query, as contactEmails does, if pilots report misses.
              // "is not null" adds nothing to the match: it lets PostgreSQL read person_merged_into_idx, not everyone.
              sql`exists (select 1 from candidates.person as m, unnest(m.emails) as e where m.workspace_id = ${workspaceId}
                and m.merged_into_id is not null and m.merged_into_id = ${person.id} and e ilike ${like})`,
            )
          : undefined,
      );
      const [counted] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(person)
        .where(matches);
      const people = await tx
        .select({
          id: person.id,
          displayName: person.displayName,
          createdAt: person.createdAt,
          archivedAt: person.archivedAt,
          archivedBy: person.archivedBy,
          archiveReason: person.archiveReason,
          wasArchivedAt: person.wasArchivedAt,
        })
        .from(person)
        .where(matches)
        .orderBy(
          ...(ids && inOrder ? [sql`array_position(${uuidArray(ids)}, ${person.id}) nulls last`] : []),
          desc(person.createdAt),
          desc(person.id),
        )
        .limit(limit)
        .offset(offset);
      return { total: counted?.total ?? 0, people };
    },
    displayNames(workspaceId, personIds) {
      return tx
        .select({
          id: person.id,
          displayName: person.displayName,
          emails: person.emails,
          archivedAt: person.archivedAt,
          wasArchivedAt: person.wasArchivedAt,
        })
        .from(person)
        .where(and(eq(person.workspaceId, workspaceId), anyOf(person.id, personIds)));
    },
    async archive(workspaceId, personIds, { at, by, reason }) {
      // Under the row lock a second confirm sees the first one's archive and writes nothing.
      const rows = await tx
        .update(person)
        .set({ archivedAt: at, archivedBy: by, archiveReason: reason, wasArchivedAt: null })
        .where(
          and(
            eq(person.workspaceId, workspaceId),
            inArray(person.id, personIds),
            isNull(person.mergedIntoId),
            isNull(person.archivedAt),
          ),
        )
        .returning({ id: person.id });
      return rows.map((r) => r.id);
    },
    async restore(workspaceId, personIds) {
      const rows = await tx
        .update(person)
        .set({ archivedAt: null, archivedBy: null, archiveReason: null, wasArchivedAt: null })
        .where(
          and(
            eq(person.workspaceId, workspaceId),
            inArray(person.id, personIds),
            isNull(person.mergedIntoId),
            isNotNull(person.archivedAt),
          ),
        )
        .returning({ id: person.id });
      return rows.map((r) => r.id);
    },
    async restoreOnArrival(workspaceId, personId) {
      const rows = await tx
        .update(person)
        .set({ wasArchivedAt: sql`${person.archivedAt}`, archivedAt: null, archivedBy: null, archiveReason: null })
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId), isNotNull(person.archivedAt)))
        .returning({ id: person.id });
      return rows.length > 0;
    },
    async splitSince(workspaceId, personId, at) {
      // The minute covers a link committed while the undo, its time already taken, waited for that link's locks.
      const active = sql`m.workspace_id = ${workspaceId} and m.merged_at <= ${at.toISOString()}::timestamptz
        and (m.undone_at is null or m.undone_at + interval '1 minute' >= ${at.toISOString()}::timestamptz)`;
      const [row] = await tx.execute<{ split: boolean }>(sql`
        with recursive part(id) as (
          select ${personId}::uuid
          union
          select m.merged_id from ${merge} m join part on m.survivor_id = part.id where ${active}
        )
        select exists (
          select 1 from ${merge} m join part on m.survivor_id = part.id where ${active} and m.undone_at is not null
        ) as split`);
      return row?.split === true;
    },
    lockPeople(workspaceId, personIds) {
      return tx
        .select(personColumns)
        .from(person)
        .where(and(eq(person.workspaceId, workspaceId), inArray(person.id, personIds)))
        .orderBy(asc(person.id))
        .for('update');
    },
    async setMergedInto(workspaceId, personId, survivorId) {
      await tx
        .update(person)
        .set({ mergedIntoId: survivorId })
        .where(and(eq(person.workspaceId, workspaceId), eq(person.id, personId)));
    },
    async moveNotes(workspaceId, fromId, toId) {
      const moved = await tx
        .update(note)
        .set({ candidateId: toId })
        .where(and(eq(note.workspaceId, workspaceId), eq(note.candidateId, fromId)))
        .returning({ id: note.id });
      return moved.map((m) => m.id);
    },
    async restoreNotes(workspaceId, noteIds, toId) {
      if (noteIds.length === 0) return;
      await tx
        .update(note)
        .set({ candidateId: toId })
        .where(and(eq(note.workspaceId, workspaceId), inArray(note.id, noteIds)));
    },
    async insertMerge(values) {
      await tx.insert(merge).values(values);
    },
    async lockActiveMerge(workspaceId, mergeId) {
      const [row] = await tx
        .select()
        .from(merge)
        .where(and(eq(merge.workspaceId, workspaceId), eq(merge.id, mergeId), isNull(merge.undoneAt)))
        .for('update');
      return row ?? null;
    },
    async markUndone(workspaceId, mergeId, { at, by, reason }) {
      await tx
        .update(merge)
        .set({ undoneAt: at, undoneBy: by, undoReason: reason })
        .where(and(eq(merge.workspaceId, workspaceId), eq(merge.id, mergeId)));
    },
    async activeMergesInto(workspaceId, survivorIds) {
      if (survivorIds.length === 0) return [];
      const rows = await tx
        .select({ merge, mergedName: person.displayName })
        .from(merge)
        .innerJoin(person, and(eq(person.workspaceId, merge.workspaceId), eq(person.id, merge.mergedId)))
        .where(and(eq(merge.workspaceId, workspaceId), inArray(merge.survivorId, survivorIds), isNull(merge.undoneAt)))
        .orderBy(asc(merge.mergedAt), asc(merge.id));
      return rows.map((r) => ({ ...r.merge, mergedName: r.mergedName }));
    },
  };
  return store;
}

const noteColumns = {
  id: note.id,
  candidateId: note.candidateId,
  jobId: note.jobId,
  authorUserId: note.authorUserId,
  body: note.body,
  createdAt: note.createdAt,
};
// Live notes only: the check constraint keeps their body set.
const live = (rows: (Omit<Note, 'body'> & { body: string | null })[]): Note[] =>
  rows.flatMap((r) => (r.body === null ? [] : [{ ...r, body: r.body }]));

/** Team notes (AIV-P1-208) over a workspace-scoped transaction: the workspace filter here, row-level security below. */
export const noteStore = (tx: Tx): NoteStore => ({
  async listNotes(workspaceId, candidateId, jobId) {
    const rows = await tx
      .select(noteColumns)
      .from(note)
      .where(
        and(
          eq(note.workspaceId, workspaceId),
          eq(note.candidateId, candidateId),
          eq(note.jobId, jobId),
          isNull(note.deletedAt),
        ),
      )
      .orderBy(desc(note.createdAt), desc(note.id));
    return live(rows);
  },
  async insertNote(workspaceId, row) {
    await tx.insert(note).values({ ...row, workspaceId });
  },
  async getNote(workspaceId, noteId) {
    const rows = await tx
      .select(noteColumns)
      .from(note)
      .where(and(eq(note.workspaceId, workspaceId), eq(note.id, noteId), isNull(note.deletedAt)));
    return live(rows)[0] ?? null;
  },
  async deleteNote(workspaceId, noteId, at) {
    const deleted = await tx
      .update(note)
      .set({ body: null, deletedAt: at })
      .where(and(eq(note.workspaceId, workspaceId), eq(note.id, noteId), isNull(note.deletedAt)))
      .returning({ id: note.id });
    return deleted.length > 0;
  },
});

/**
 * The "Delete my data" confirmation codes (AIV-P1-408) over a workspace-scoped transaction: the workspace filter here,
 * row-level security below (ADR-005).
 */
export function deletionStore(tx: Tx, workspaceId: string, candidateId: string) {
  const one = and(eq(deletionConfirmation.workspaceId, workspaceId), eq(deletionConfirmation.candidateId, candidateId));
  const columns = {
    codeHash: deletionConfirmation.codeHash,
    expiresAt: deletionConfirmation.expiresAt,
    failedAttempts: deletionConfirmation.failedAttempts,
    lockedUntil: deletionConfirmation.lockedUntil,
  };
  return {
    /** Locked for the transaction, so two guesses at once cannot both miss the count. */
    async lock(): Promise<DeletionConfirmation | null> {
      const [row] = await tx.select(columns).from(deletionConfirmation).where(one).for('update');
      return row ?? null;
    },
    async save(row: DeletionConfirmation): Promise<void> {
      await tx
        .insert(deletionConfirmation)
        .values({ workspaceId, candidateId, ...row })
        .onConflictDoUpdate({ target: [deletionConfirmation.workspaceId, deletionConfirmation.candidateId], set: row });
    },
    async update(set: Pick<DeletionConfirmation, 'failedAttempts' | 'lockedUntil'>): Promise<void> {
      await tx.update(deletionConfirmation).set(set).where(one);
    },
    async remove(): Promise<void> {
      await tx.delete(deletionConfirmation).where(one);
    },
    async requested(): Promise<boolean> {
      const rows = await tx
        .select({ id: deletionRequest.id })
        .from(deletionRequest)
        .where(
          and(
            eq(deletionRequest.workspaceId, workspaceId),
            eq(deletionRequest.candidateId, candidateId),
            ne(deletionRequest.status, 'closed'),
          ),
        );
      return rows.length > 0;
    },
  };
}

/**
 * Who each merged-away record among `personIds` is now, the whole chain followed: its id to the survivor's. Anyone not
 * merged is absent. For a record another module keeps under the id it was made with, as a hire is (AIV-P1-799). Not
 * authorised itself.
 */
export async function survivorsAsSystem(
  tx: Tx,
  workspaceId: string,
  personIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  if (personIds.length === 0) return new Map();
  const rows = await tx.execute<{ id: string; survivor: string }>(sql`
    with recursive up (id, survivor) as (
      select ${person.id}, ${person.mergedIntoId} from ${person}
        where ${person.workspaceId} = ${workspaceId} and ${person.mergedIntoId} is not null
          and ${anyOf(person.id, personIds)}
      union
      select up.id, p.merged_into_id from up
        join candidates.person p on p.workspace_id = ${workspaceId} and p.id = up.survivor
        where p.merged_into_id is not null
    )
    select up.id, up.survivor from up
      join candidates.person p on p.workspace_id = ${workspaceId} and p.id = up.survivor and p.merged_into_id is null`);
  return new Map([...rows].map((r) => [r.id, r.survivor]));
}
