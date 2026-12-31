// The only public surface of @credalent/candidates (ADR-002).
import type { EventDefinition } from '@credalent/db/outbox';
import type { JobResource, WorkspaceContext } from '@credalent/workspaces';
export type { PeopleInReach, ReachedPerson } from '../application/reach.ts';
import { z } from 'zod';
import type { ArchiveInput, ArchiveResult } from '../application/archive.ts';
import type { ArchiveBlock } from '../domain/archive.ts';
import type { DuplicateReport, MergePreview } from '../application/merge.ts';
import type { AddNoteInput } from '../application/notes.ts';
import type {
  ConsiderablePerson,
  CorrectNameInput,
  FindOrCreatePersonInput,
  FindOrCreatePersonResult,
  IdentifierHolder,
  PeoplePage,
  PersonListItem,
} from '../application/people.ts';
import type { Note } from '../domain/note.ts';
import type { Identifier, Person } from '../domain/person.ts';

export {
  CandidateError,
  IDENTIFIER_TYPES,
  MERGE_REASON_MAX,
  NAME_MAX,
  PERSONAL_DATA_FIELDS,
  UNNAMED_APPLICANT,
} from '../domain/person.ts';
export type { CandidateErrorCode, Identifier, IdentifierType, Person } from '../domain/person.ts';
export { likelyReasons, nameKey } from '../domain/duplicates.ts';
export type { LikelyReason } from '../domain/duplicates.ts';
export { NOTE_MAX } from '../domain/note.ts';
export { ARCHIVE_MAX, ARCHIVE_REASON_MAX } from '../domain/archive.ts';
export type { ArchiveBlock } from '../domain/archive.ts';
export type { ArchiveInput, ArchiveResult, LiveProcessReads } from '../application/archive.ts';
export type { Note } from '../domain/note.ts';
export type { AddNoteInput } from '../application/notes.ts';
export type {
  ConsiderablePerson,
  CorrectNameInput,
  FindOrCreatePersonInput,
  FindOrCreatePersonResult,
  IdentifierHolder,
  PeoplePage,
  PersonListItem,
} from '../application/people.ts';
export type { DuplicateReport, MergePreview, PersonMergeSummary } from '../application/merge.ts';

/**
 * Written to `candidates.outbox` in the transaction that creates a person, and sent to the `candidates` queue.
 * Strict and opaque ids only: an email or a name in the payload is refused (AGENTS.md 1.2, 3.1). The envelope
 * (`Envelope` from `@credalent/db`) carries the workspace id and the time.
 */
export const PersonCreatedV1 = {
  type: 'PersonCreated.v1',
  payload: z.strictObject({ personId: z.uuid() }),
} satisfies EventDefinition<{ personId: string }>;

/**
 * Written to `candidates.outbox` when a person approves a candidate's deletion request (AIV-P1-406): every registered
 * erasure participant then erases the person in this workspace. Opaque ids only (AGENTS.md 1.2): never a name or an
 * email. The candidate site (#162) starts one per workspace a candidate account is linked to.
 */
export const PersonErasureRequestedV1 = {
  type: 'PersonErasureRequested.v1',
  payload: z.strictObject({ requestId: z.uuid(), personId: z.uuid(), workspaceId: z.uuid() }),
} satisfies EventDefinition<{ requestId: string; personId: string; workspaceId: string }>;

/** Written when one participant has erased the person (AIV-P1-406): the request, the person and the participant only. */
export const PersonErasedV1 = {
  type: 'PersonErased.v1',
  payload: z.strictObject({ requestId: z.uuid(), personId: z.uuid(), participant: z.string().regex(/^[a-z_]+$/) }),
} satisfies EventDefinition<{ requestId: string; personId: string; participant: string }>;

/**
 * Where a deletion request stands (AIV-P1-406): `requested` until a person approves it, `erasing` until every registered
 * participant has reported, then `done`. Per participant, row counts only.
 */
export type ErasureProgress = {
  requestId: string;
  status: 'requested' | 'erasing' | 'done';
  requestedAt: Date;
  approvedAt: Date | null;
  erasedAt: Date | null;
  participants: { participant: string; counts: Record<string, number>; erasedAt: Date }[];
};

/**
 * Every call takes the request context from `WorkspacesContract.withWorkspace` and runs in its scoped transaction,
 * so the workspace id never comes from client input (ADR-005). Role checks go through the workspaces `authorize`.
 */
export interface CandidatesContract {
  /**
   * The workspace's person holding any of the identifiers (normalised first), or a new person holding all of them.
   * When the identifiers match several people, the arrival is filed under the holder of the surest one (CV file, email,
   * phone, then a GitHub login with the same name) and the other detail is kept there as contact only, or under `among`,
   * the one a recruiter chose, copying nothing. No record is ever joined to another here (AIV-P1-789). When they match
   * nobody and `personId` names a person the caller reaches, the arrival is theirs (AIV-P1-782).
   * Admins and recruiters. Throws `CandidateError` (`invalid_identifier`, `no_identifiers`, `display_name`).
   */
  findOrCreatePerson(
    ctx: WorkspaceContext,
    input: FindOrCreatePersonInput,
    job?: JobResource,
  ): Promise<FindOrCreatePersonResult>;
  /**
   * The person holding the identifier (normalised first), followed through merges to the person it is part of now, or
   * null: the person `findOrCreatePerson` would file an arrival with only this identifier under. Writes nothing.
   * Admins and recruiters. Throws `CandidateError('invalid_identifier')`.
   */
  findPerson(ctx: WorkspaceContext, identifier: Identifier, job?: JobResource): Promise<Person | null>;
  /**
   * Who holds each identifier (normalised), followed through merges, whether they are also on a job the caller does not
   * see, and when their record was created (AIV-P1-789). One nobody holds, or held by someone a recruiter in a group does
   * not reach, is absent. `lock` holds the people for the transaction. Writes nothing. Admins and recruiters.
   */
  holdersOf(
    ctx: WorkspaceContext,
    identifiers: readonly Identifier[],
    job?: JobResource,
    options?: { lock?: boolean },
  ): Promise<IdentifierHolder[]>;
  /**
   * Who has each address (lower case) on their record, typed or read from a CV, followed through merges; an address
   * nobody the caller reaches has is absent (AIV-P1-782). An address from a CV is unverified, so on its own it proves
   * nothing: the caller weighs it. Writes nothing. Admins and recruiters.
   */
  findPeopleByEmail(
    ctx: WorkspaceContext,
    emails: readonly string[],
    job?: JobResource,
  ): Promise<Map<string, Person[]>>;
  /** The person, or null when the workspace has no such person. Admins and recruiters. */
  getPerson(ctx: WorkspaceContext, personId: string): Promise<Person | null>;
  /**
   * The addresses to email the person at (AIV-P1-296): their own emails, then those of every record merged into them
   * while the merge stands (not undone), oldest merge first, following chains, without repeats. Empty for another
   * workspace's or an unknown person. Admins and recruiters.
   */
  contactEmails(ctx: WorkspaceContext, personId: string): Promise<string[]>;
  /** `getPerson` for several people in one read, by the stored id (lower case); one the workspace does not have is absent (AIV-P1-574). */
  getPeople(ctx: WorkspaceContext, personIds: readonly string[]): Promise<Map<string, Person>>;
  /** `contactEmails` for several people, by the id as asked, in a fixed number of reads. Access as `contactEmails`. */
  contactEmailsOf(ctx: WorkspaceContext, personIds: readonly string[]): Promise<Map<string, string[]>>;
  /**
   * Who may be considered for a job (AIV-P2-155), oldest first: every person not merged away and with no deletion
   * request (their own or a merged record's), archived ones marked. Admins and recruiters.
   */
  listConsiderable(ctx: WorkspaceContext): Promise<ConsiderablePerson[]>;
  /** Every person not merged into another, oldest first. Admins and recruiters. */
  listPeople(ctx: WorkspaceContext): Promise<Person[]>;
  /**
   * One page (at most 100) of every person not merged into another, newest first (first arrival, then
   * id), whatever job or stage, with how many match `query` (a name or email fragment, blank for everyone) in total
   * (AIV-P2-139). Id and name only, and the archive state. Archived people are left out unless `archived` is set, which
   * lists only them (AIV-P2-140). Admins and recruiters (`candidate.view` with no job): hiring owners and
   * interviewers get `ForbiddenError`. Another workspace's people never appear.
   */
  searchPeople(ctx: WorkspaceContext, page: PeoplePage): Promise<{ total: number; people: PersonListItem[] }>;
  /**
   * Deletes every person in the workspace, for the demo seed's reset (AIV-P0-031); the workspaces purge follows in the
   * same `ctx.tx` and its `workspace.purged` audit entry covers these deletes too. Admins. Throws `CandidateError('not_synthetic')`, deleting nothing, unless the workspace and everyone in it is synthetic.
   */
  purgeSyntheticPeople(ctx: WorkspaceContext): Promise<void>;
  /**
   * For each listed person of the workspace: the people created before them who are likely the same person (the same
   * name, or an email or phone on both records), and the merges into them not undone, each with whether it can still be
   * undone. Never another workspace's people. Admins and recruiters (`candidate.duplicates`).
   */
  detectDuplicates(ctx: WorkspaceContext, personIds: string[]): Promise<DuplicateReport[]>;
  /** What merging `mergedId` into `survivorId` would combine: each one's applications and evidence sources. */
  previewMerge(ctx: WorkspaceContext, survivorId: string, mergedId: string): Promise<MergePreview>;
  /**
   * A person confirms that `mergedId` is `survivorId`: their applications and evidence move to the survivor, nothing is
   * deleted, `mergedId` keeps `mergedIntoId`, and `candidate.merged` is audited with the member, time and reason.
   * Admins and recruiters (`candidate.merge`; `ForbiddenError` otherwise). Throws `CandidateError` (`merge_people`,
   * `merge_reason`).
   */
  mergePeople(
    ctx: WorkspaceContext,
    survivorId: string,
    mergedId: string,
    reason: string,
  ): Promise<{ mergeId: string }>;
  /**
   * Undoes a merge within the workspace's `mergeUndoDays` of it: both people and exactly the applications and evidence
   * that moved are restored, audited as `candidate.unmerged`. Admins (`candidate.unmerge`). Throws `CandidateError`
   * (`merge_not_found`, `undo_expired`, `undo_blocked`, `merge_reason`).
   */
  unmergePeople(ctx: WorkspaceContext, mergeId: string, reason: string): Promise<void>;
  /**
   * A person corrects a candidate's display name, with a reason (AIV-P1-165 §8): the name every screen shows for them
   * from then on. Audited last as `candidate.renamed` with the member, time and reason, never either name. Admins and
   * recruiters (`candidate.rename`; `ForbiddenError` otherwise); the caller checks the candidate is on a job the
   * member works on. Throws `CandidateError` (`display_name`, `name_too_long`, `name_reason`, `person_not_found` for
   * another workspace's person or one merged into another).
   */
  correctName(ctx: WorkspaceContext, personId: string, input: CorrectNameInput): Promise<void>;
  /**
   * A person corrects the address a candidate is emailed at, after a bounce (AIV-P1-497): `email` becomes the person's
   * first email and email identifier, in place of the first one they had. Audited last as `candidate.email_corrected`
   * with the member and the time, never an address. Admins and recruiters (`candidate.rename`; `ForbiddenError`
   * otherwise). Throws `CandidateError` (`invalid_identifier`, `email_taken` when another person holds it,
   * `person_not_found` for another workspace's person or one merged into another).
   */
  correctEmail(ctx: WorkspaceContext, personId: string, email: string): Promise<void>;
  /**
   * Team notes on a candidate for one job (AIV-P1-208): the live ones, newest first. Notes are not evidence: nothing that
   * scores, ranks, builds a decision pack or calls the AI reads them (architecture-test-enforced). Every notes call is
   * authorised against the candidate's application on the job: a hiring owner or interviewer not granted the job gets
   * `ForbiddenError`; an admin or recruiter gets `CandidateError('person_not_found')` when the candidate did not apply to it.
   */
  listNotes(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<Note[]>;
  /**
   * Adds a note as the member (`candidate.note`: everyone on the job), trimmed, 1 to 2,000 characters
   * (`CandidateError('note_body')` otherwise, never repeating the text). Audited last as `candidate_note.added` with the
   * note id and job id, never the text.
   */
  addNote(ctx: WorkspaceContext, input: AddNoteInput): Promise<{ noteId: string }>;
  /**
   * The author soft-deletes their note: it is no longer listed and its text is cleared. Anyone else gets
   * `ForbiddenError`; a deleted or unknown note is `CandidateError('note_not_found')`. Audited last as
   * `candidate_note.deleted`.
   */
  deleteNote(ctx: WorkspaceContext, noteId: string): Promise<void>;
  /**
   * Who of the listed people (at most `ARCHIVE_MAX`) cannot be archived now, and why (AIV-P2-140): a live process on an
   * open job (chosen for interview or shortlisted, an interview not finished, or a pack with no recorded decision; a
   * recorded "Do not advance" ends it for that job), named by the job's title, or an evidence request not closed.
   * Writes nothing. Admins and recruiters (`candidate.archive`; `ForbiddenError` otherwise).
   */
  previewArchive(ctx: WorkspaceContext, personIds: string[]): Promise<{ personId: string; block: ArchiveBlock }[]>;
  /**
   * Archives each listed person the check above lets through, checked again now: they leave the working lists and
   * nothing else changes (no score, rank, stage, file or message). Merged-away and already archived people are skipped,
   * so two confirms archive each person once. `candidate.archived` is audited last per person, as the member, with the
   * reason (1 to 500 characters, `CandidateError('archive_reason')` otherwise). Admins and recruiters.
   */
  archivePeople(ctx: WorkspaceContext, input: ArchiveInput): Promise<ArchiveResult>;
  /** Restores each listed archived person, audited last as `candidate.restored` with the reason. Admins and recruiters. */
  restorePeople(ctx: WorkspaceContext, input: ArchiveInput): Promise<{ restored: string[] }>;
  /**
   * An admin approves the candidate's own deletion request (AIV-P1-406, AGENTS.md 1.5): writes
   * `PersonErasureRequested.v1`, and every erasure participant then erases the person. Audited last as
   * `candidate.erasure_approved`. `not_requested` when the candidate asked for nothing, `already` when it was approved
   * before; neither writes anything. `candidate.erase`: admins only (`ForbiddenError` otherwise).
   */
  approveErasure(ctx: WorkspaceContext, candidateId: string): Promise<'approved' | 'already' | 'not_requested'>;
  /** Where the candidate's deletion request stands, or null when there is none. `candidate.erase`. */
  erasureProgress(ctx: WorkspaceContext, candidateId: string): Promise<ErasureProgress | null>;
}
