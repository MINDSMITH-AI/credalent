import type { Tx } from '@credalent/db';
import type { Action, JobResource, WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { likelyReasons, type LikelyReason } from '../domain/duplicates.ts';
import { personAccess, type PeopleInReach } from './reach.ts';
import { CandidateError, MERGE_REASON_MAX, type Person } from '../domain/person.ts';
import type { CandidateStore } from './people.ts';

/** One merge as stored: who stays, who was folded in, why, and what each module moved (opaque to this module). */
export type MergeRecord = {
  id: string;
  workspaceId: string;
  survivorId: string;
  mergedId: string;
  reason: string;
  automatic: boolean;
  mergedBy: string | null;
  mergedAt: Date;
  undoUntil: Date;
  moved: Record<string, unknown>;
};

/** The merge store over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type MergeStore = {
  /** The people, locked for update in id order so two merges over the same people never deadlock. */
  lockPeople(workspaceId: string, personIds: string[]): Promise<Person[]>;
  /** Whether anyone merged into the person at `at`, directly or through others, has been split off again since. */
  splitSince(workspaceId: string, personId: string, at: Date): Promise<boolean>;
  setMergedInto(workspaceId: string, personId: string, survivorId: string | null): Promise<void>;
  /** Moves every team note (AIV-P1-208) of `fromId` to `toId`, deleted ones too; returns the moved note ids. */
  moveNotes(workspaceId: string, fromId: string, toId: string): Promise<string[]>;
  /** Moves exactly these notes back to `toId`. */
  restoreNotes(workspaceId: string, noteIds: string[], toId: string): Promise<void>;
  insertMerge(merge: MergeRecord): Promise<void>;
  /** The merge while it is not undone, locked for update; null otherwise. */
  lockActiveMerge(workspaceId: string, mergeId: string): Promise<MergeRecord | null>;
  markUndone(workspaceId: string, mergeId: string, undo: { at: Date; by: string; reason: string }): Promise<void>;
  /** Merges not undone into any of `survivorIds`, oldest first, with the merged person's name. */
  activeMergesInto(workspaceId: string, survivorIds: string[]): Promise<(MergeRecord & { mergedName: string })[]>;
};

/** Another module's records about a person (applications, evidence), moved by a merge and moved back by its undo. */
export type PersonRecords = {
  /** Moves `fromId`'s records to `toId`; returns what moved (stored with the merge, as JSON) and how many. */
  move(
    tx: Tx,
    workspaceId: string,
    fromId: string,
    toId: string,
    mergeId: string,
  ): Promise<{ moved: unknown; count: number }>;
  /** Moves back exactly what `move` returned. */
  restore(tx: Tx, workspaceId: string, fromId: string, toId: string, moved: unknown, mergeId: string): Promise<void>;
};

/**
 * What a merge combines, as the preview lists it, with what tells the two records apart (AIV-P1-475): every email and
 * phone on the record and the files each application arrived with (opaque ids; the files module names them). Personal
 * data for admins and recruiters only (`candidate.duplicates`): never logged. Stages and source channels are intake's
 * (`new`, `linkedin`, ...).
 */
export type PersonMergeSummary = {
  personId: string;
  displayName: string;
  emails: string[];
  phones: string[];
  applications: {
    jobId: string;
    stage: string;
    sources: string[];
    files: { fileId: string; receivedAt: Date }[];
  }[];
  evidenceSources: number;
};
export type MergePreview = { survivor: PersonMergeSummary; merged: PersonMergeSummary };

/**
 * A person's duplicates for the ranking row: possible ones (created earlier, so they would stay), those sharing an email
 * or phone first, each with every reason, contact first (AIV-P1-474); and merges in.
 */
export type DuplicateReport = {
  personId: string;
  possible: { personId: string; displayName: string; reasons: LikelyReason[] }[];
  merged: { mergeId: string; displayName: string; mergedAt: Date; automatic: boolean; undoable: boolean }[];
};

export type AuditEntry = {
  action: 'candidate.merged' | 'candidate.unmerged';
  subject: { type: 'candidate'; id: string };
  note: string;
  before: Record<string, string | number | boolean | null>;
  after: Record<string, string | number | boolean | null>;
};

export type MergePorts = {
  storeFor(tx: Tx): CandidateStore & MergeStore;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** The people a recruiter in a group reaches (ADR-029 point 11); see `personAccess`. */
  peopleInReach?: PeopleInReach;
  applications: PersonRecords & {
    list(tx: Tx, workspaceId: string, personId: string): Promise<PersonMergeSummary['applications']>;
  };
  evidence: PersonRecords & { count(tx: Tx, workspaceId: string, personId: string): Promise<number> };
  /** The workspace's undo window in days (the workspaces `getSettings`' `mergeUndoDays`). */
  undoDays(ctx: WorkspaceContext): Promise<number>;
  /** Appends to the audit log in `ctx.tx`: as the system for an automatic merge, otherwise as the member. */
  audit(ctx: WorkspaceContext, system: boolean, entry: AuditEntry): Promise<void>;
  newId(): string;
  now(): Date;
};

const DAY_MS = 86_400_000;

const validReason = (reason: string) => {
  const trimmed = reason.trim();
  if (!trimmed || trimmed.length > MERGE_REASON_MAX) throw new CandidateError('merge_reason');
  return trimmed;
};

export function mergeUseCases(ports: MergePorts) {
  const { storeFor, authorize, applications, evidence, audit, newId, now } = ports;
  const { reached, onPeople } = personAccess(ports);

  /**
   * Folds `mergedId` into `survivorId` in `ctx.tx`: their applications and evidence move by the modules' own calls,
   * nothing is deleted, the merge records what moved, and the audit entry is written last. Refused unless both are
   * different, unmerged people of the workspace; an automatic merge of a pair merged meanwhile is skipped (null).
   */
  // candidate-accounts' workspace_link keeps naming the merged person: My applications follows the merge when it reads
  // (`survivingPersonAsSystem`, AIV-P3-012), and an undo closes
  // the links made during the merge, so neither needs anything there.
  async function merge(
    ctx: WorkspaceContext,
    survivorId: string,
    mergedId: string,
    { reason, automatic }: { reason: string; automatic: boolean },
  ): Promise<{ mergeId: string } | null> {
    const people = await storeFor(ctx.tx).lockPeople(ctx.workspaceId, [survivorId, mergedId]);
    const survivor = people.find((p) => p.id === survivorId);
    const merged = people.find((p) => p.id === mergedId);
    if (survivorId === mergedId || !survivor || !merged) throw new CandidateError('merge_people');
    if (survivor.mergedIntoId || merged.mergedIntoId) {
      // A manual merge of a pair an arrival has just merged, or an arrival that read the pair before a merge committed:
      // an automatic merge skips it so the upload does not fail; a person's merge is refused.
      if (automatic) return null;
      throw new CandidateError('merge_people');
    }
    const store = storeFor(ctx.tx);
    const id = newId();
    const apps = await applications.move(ctx.tx, ctx.workspaceId, mergedId, survivorId, id);
    const ev = await evidence.move(ctx.tx, ctx.workspaceId, mergedId, survivorId, id);
    const notes = await store.moveNotes(ctx.workspaceId, mergedId, survivorId);
    await store.setMergedInto(ctx.workspaceId, mergedId, survivorId);
    const mergedAt = now();
    await store.insertMerge({
      id,
      workspaceId: ctx.workspaceId,
      survivorId,
      mergedId,
      reason,
      automatic,
      mergedBy: automatic ? null : ctx.userId,
      mergedAt,
      undoUntil: new Date(mergedAt.getTime() + (await ports.undoDays(ctx)) * DAY_MS),
      moved: { applications: apps.moved, evidence: ev.moved, notes },
    });
    await audit(ctx, automatic, {
      action: 'candidate.merged',
      subject: { type: 'candidate', id: mergedId },
      note: reason,
      before: { mergedIntoId: null },
      after: { mergedIntoId: survivorId, mergeId: id, automatic, applications: apps.count, evidenceSources: ev.count },
    });
    return { mergeId: id };
  }

  async function summary(ctx: WorkspaceContext, person: Person): Promise<PersonMergeSummary> {
    return {
      personId: person.id,
      displayName: person.displayName,
      emails: person.emails,
      phones: person.phones,
      applications: await applications.list(ctx.tx, ctx.workspaceId, person.id),
      evidenceSources: await evidence.count(ctx.tx, ctx.workspaceId, person.id),
    };
  }

  return {
    merge,

    // shortcut: "not the same person" is not built, so a likely duplicate a recruiter rejects keeps its prompt; store
    // the dismissal per pair when recruiters ask to clear it (AIV-P1-018 follow-up).
    // shortcut: reads every unmerged person of the workspace and compares in memory; store a name key with an index
    // once a workspace holds more than ~5,000 people.
    async detectDuplicates(ctx: WorkspaceContext, personIds: string[]): Promise<DuplicateReport[]> {
      // A recruiter in a group compares the people they reach with each other only (ADR-029 point 11).
      const mine = await reached(ctx);
      await onPeople(ctx, 'candidate.duplicates', personIds);
      const store = storeFor(ctx.tx);
      const everyone = await store.listPeople(ctx.workspaceId);
      const people = mine ? everyone.filter((p) => mine.has(p.id)) : everyone;
      const merges = await store.activeMergesInto(ctx.workspaceId, personIds);
      const at = now();
      return personIds.flatMap((personId) => {
        const person = people.find((p) => p.id === personId);
        if (!person) return [];
        // Only people created earlier: they would stay, so the prompt shows once, on the newer record's row.
        const possible = people.flatMap((other) => {
          const earlier =
            other.createdAt < person.createdAt || (+other.createdAt === +person.createdAt && other.id < person.id);
          const reasons = other.id !== personId && earlier ? likelyReasons(person, other) : [];
          return reasons.length ? [{ personId: other.id, displayName: other.displayName, reasons }] : [];
        });
        // A shared email or phone before a name alone (AIV-P1-474); oldest first within each, as listPeople reads them.
        possible.sort((a, b) => Number(a.reasons[0] === 'same_name') - Number(b.reasons[0] === 'same_name'));
        const merged = merges
          .filter((m) => m.survivorId === personId)
          .map((m) => ({
            mergeId: m.id,
            displayName: m.mergedName,
            mergedAt: m.mergedAt,
            automatic: m.automatic,
            undoable: at < m.undoUntil,
          }));
        return [{ personId, possible, merged }];
      });
    },

    async previewMerge(ctx: WorkspaceContext, survivorId: string, mergedId: string): Promise<MergePreview> {
      // Both records whole: one that is also on a job the caller does not see is an admin's to merge (`ask_admin`).
      await onPeople(ctx, 'candidate.duplicates', [survivorId, mergedId], true);
      const store = storeFor(ctx.tx);
      const survivor = await store.getPerson(ctx.workspaceId, survivorId);
      const merged = await store.getPerson(ctx.workspaceId, mergedId);
      if (!survivor || !merged || survivorId === mergedId || survivor.mergedIntoId || merged.mergedIntoId)
        throw new CandidateError('merge_people');
      return { survivor: await summary(ctx, survivor), merged: await summary(ctx, merged) };
    },

    async mergePeople(
      ctx: WorkspaceContext,
      survivorId: string,
      mergedId: string,
      reason: string,
    ): Promise<{ mergeId: string }> {
      await onPeople(ctx, 'candidate.merge', [survivorId, mergedId], true);
      const done = await merge(ctx, survivorId, mergedId, { reason: validReason(reason), automatic: false });
      if (!done) throw new CandidateError('merge_people'); // only an automatic merge is skipped
      return done;
    },

    async unmergePeople(ctx: WorkspaceContext, mergeId: string, reason: string): Promise<void> {
      await authorize(ctx, 'candidate.unmerge');
      const undoReason = validReason(reason);
      const store = storeFor(ctx.tx);
      const record = await store.lockActiveMerge(ctx.workspaceId, mergeId);
      if (!record) throw new CandidateError('merge_not_found');
      if (now() >= record.undoUntil) throw new CandidateError('undo_expired');
      const people = await store.lockPeople(ctx.workspaceId, [record.survivorId, record.mergedId]);
      // A later merge moved the survivor's records on; undo that one first so these move back from where they are.
      if (people.find((p) => p.id === record.survivorId)?.mergedIntoId) throw new CandidateError('undo_blocked');
      const { mergedId, survivorId } = record;
      await evidence.restore(ctx.tx, ctx.workspaceId, mergedId, survivorId, record.moved['evidence'], mergeId);
      await applications.restore(ctx.tx, ctx.workspaceId, mergedId, survivorId, record.moved['applications'], mergeId);
      // A merge stored before notes existed moved none.
      // shortcut: a note added to the survivor after the merge stays with them on undo, unlisted if its job's application
      // moves back; move it with that application when undo is reworked (AIV-P1-018 follow-up).
      const notes = z.array(z.uuid()).optional().parse(record.moved['notes']);
      if (notes) await store.restoreNotes(ctx.workspaceId, notes, mergedId);
      await store.setMergedInto(ctx.workspaceId, mergedId, null);
      await store.markUndone(ctx.workspaceId, mergeId, { at: now(), by: ctx.userId, reason: undoReason });
      await audit(ctx, false, {
        action: 'candidate.unmerged',
        subject: { type: 'candidate', id: mergedId },
        note: undoReason,
        before: { mergedIntoId: survivorId, mergeId },
        after: { mergedIntoId: null },
      });
    },
  };
}
