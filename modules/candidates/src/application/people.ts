import type { Tx } from '@credalent/db';
import { JOBS_IN_REACH, type Action, type JobResource, type WorkspaceContext } from '@credalent/workspaces';
import { strongestMatch } from '../domain/duplicates.ts';
import {
  CandidateError,
  MERGE_REASON_MAX,
  NAME_MAX,
  normaliseIdentifier,
  normaliseIdentifiers,
  type Identifier,
  type IdentifierType,
  type Person,
} from '../domain/person.ts';
import type { MergeStore } from './merge.ts';
import { personAccess, type PeopleInReach } from './reach.ts';

/** A person who may be considered for a job, with the ids of every record merged into them (AIV-P2-155). */
export type ConsiderablePerson = { id: string; displayName: string; archived: boolean; mergedIds: string[] };

/** The store over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type CandidateStore = {
  /** Everyone not merged away and not asking for deletion, oldest first (AIV-P2-155). */
  listConsiderable(workspaceId: string): Promise<ConsiderablePerson[]>;
  /**
   * Every person holding any of `identifiers`, each followed through merges to the person it is now part of, with the
   * identifier types that matched them; earliest-created first.
   */
  findPeople(workspaceId: string, identifiers: Identifier[]): Promise<{ person: Person; types: IdentifierType[] }[]>;
  /** Who holds each identifier, followed through merges; an identifier nobody holds is absent (AIV-P1-789). */
  holdersOf(
    workspaceId: string,
    identifiers: readonly Identifier[],
  ): Promise<{ identifier: Identifier; person: Person }[]>;
  /**
   * Who has any of `emails` (lower case) on their record, typed or read from a CV, once per address, each followed
   * through merges to the person it is now part of (AIV-P1-782).
   */
  peopleWithEmail(workspaceId: string, emails: string[]): Promise<{ email: string; person: Person }[]>;
  /** Inserts the person and their identifiers; false, with nothing written, when an identifier is already taken. */
  insertPerson(person: Person, identifiers: Identifier[]): Promise<boolean>;
  /** Adds the identifiers no person holds yet to the person, and their emails and phones to its record. */
  attachIdentifiers(workspaceId: string, personId: string, identifiers: Identifier[]): Promise<void>;
  getPerson(workspaceId: string, personId: string): Promise<Person | null>;
  /** Whether the record exists, holding its row for the transaction (AIV-P5-061). */
  holdPerson(workspaceId: string, personId: string): Promise<boolean>;
  getPeople(workspaceId: string, personIds: readonly string[]): Promise<Person[]>;
  /** The person's email identifiers: the addresses they applied with, never CV contact (`appendContact`). */
  identifierEmails(workspaceId: string, personId: string): Promise<string[]>;
  /** Adds emails and phones the record does not list yet to the person's record only: no identifier, no matching. */
  appendContact(workspaceId: string, personId: string, contact: { emails: string[]; phones: string[] }): Promise<void>;
  listPeople(workspaceId: string): Promise<Person[]>;
  /** One page of people not merged into another, newest first, with the total that match `query` (name or email). */
  searchPeople(workspaceId: string, page: PeoplePage): Promise<{ total: number; people: PersonListItem[] }>;
  /** Sets the name only while it is still `UNNAMED_APPLICANT`; false when the person is named, merged away or missing. */
  nameUnnamed(workspaceId: string, personId: string, name: string): Promise<boolean>;
  /**
   * Makes `email` (normalised) the person's first email and email identifier in place of the first one they had;
   * 'taken' when another person holds it, 'missing' when there is no such person not merged into another. Writes nothing then.
   */
  replaceEmail(workspaceId: string, personId: string, email: string): Promise<'done' | 'taken' | 'missing'>;
  /** Sets the name of a person not merged into another; false, with nothing written, when there is no such person. */
  rename(workspaceId: string, personId: string, name: string): Promise<boolean>;
  /**
   * Each listed person's id, display name and emails, and their archive times (AIV-P2-140); ids the workspace does not
   * have are left out.
   */
  displayNames(
    workspaceId: string,
    personIds: string[],
  ): Promise<
    { id: string; displayName: string; emails: string[]; archivedAt: Date | null; wasArchivedAt: Date | null }[]
  >;
  /** Archives the listed people not merged away nor archived yet; the ids it archived (AIV-P2-140). */
  archive(workspaceId: string, personIds: string[], by: { at: Date; by: string; reason: string }): Promise<string[]>;
  /** Restores the listed archived people not merged away; the ids it restored. */
  restore(workspaceId: string, personIds: string[]): Promise<string[]>;
  /** Restores an archived person a new application reached, keeping when the archive began; false when not archived. */
  restoreOnArrival(workspaceId: string, personId: string): Promise<boolean>;
  /** Deletes every merge, person and identifier in the workspace; false, with nothing deleted, if any person is not synthetic. */
  deleteSyntheticPeople(workspaceId: string): Promise<boolean>;
  /** Records the candidate's deletion request (AIV-P2-090); false when one is already recorded and not closed. */
  recordDeletionRequest(row: {
    id: string;
    workspaceId: string;
    candidateId: string;
    requestedAt: Date;
  }): Promise<boolean>;
};

export type Ports = {
  storeFor(tx: Tx): CandidateStore & Pick<MergeStore, 'activeMergesInto' | 'lockPeople'>;
  /** Writes `PersonCreated.v1` to the outbox in `tx`, so it commits only with the person (AIV-P0-014). */
  publishPersonCreated(tx: Tx, person: Person): Promise<void>;
  /** The workspaces contract's `authorize`: role, and for job-scoped roles a job grant (ADR-005 point 6). */
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** The people a recruiter in a group reaches (ADR-029 point 11); see `personAccess`. */
  peopleInReach?: PeopleInReach;
  /**
   * Runs `work` as the workspace itself, with a group's person scope lifted (`asWholeWorkspace`): matching an arrival
   * to its person must see everyone. Left out where no member's scope is ever set (unit tests): `work` just runs.
   */
  asWorkspace?<T>(ctx: WorkspaceContext, work: () => Promise<T>): Promise<T>;
  /** Whether the context's workspace is flagged synthetic (the workspaces contract's `getWorkspace`). */
  isSyntheticWorkspace(ctx: WorkspaceContext): Promise<boolean>;
  newId(): string;
  now(): Date;
  /**
   * Appends `candidate.restored` as the system, noted "New application received", in `ctx.tx` (AIV-P2-140). Apps that
   * never archive (the seed) leave it out: none of their people is archived, so it is never called.
   */
  auditRestoredOnArrival?: (ctx: WorkspaceContext, personId: string) => Promise<void>;
};

/** What an application or import knows about the person. Its caller (a server action, route handler or job) validates the shape with zod (AGENTS.md 3.7). */
export type FindOrCreatePersonInput = {
  displayName: string;
  identifiers: Identifier[];
  /**
   * The person a recruiter confirmed this arrival is (AIV-P1-782), used only when nobody holds the identifiers. One the
   * caller does not reach, or who is gone, is ignored: the arrival is then someone new.
   */
  personId?: string;
  /**
   * Of the people the identifiers match, the one a recruiter said the arrival is (AIV-P1-789): the others stay as they
   * are, and nothing they hold is copied. The caller has checked it is still one of them.
   */
  among?: string;
  location?: string | null;
  /** Required, so no seed or import can forget it (AGENTS.md 1.1). */
  synthetic: boolean;
};

/**
 * A page of people (AIV-P2-139). `query` is personal data: matched only, never logged. `archived` lists the archived
 * people instead of the others (AIV-P2-140). `ids` narrows to these people (AIV-P2-154), an id since merged away
 * finding its survivor; empty is nobody.
 */
export type PeoplePage = {
  query: string;
  offset: number;
  limit: number;
  archived?: boolean;
  ids?: readonly string[];
  /** Set by the use case: the page follows the order of `ids`, not the people's own (a recruiter in a group). */
  inOrder?: boolean;
};
/**
 * A person as the all-people list shows them: no contact details. Archived: when, by which member and why (the reason is
 * a person's free text: never log it); `wasArchivedAt` when a new application ended an archive.
 */
export type PersonListItem = {
  id: string;
  displayName: string;
  createdAt: Date;
  archivedAt: Date | null;
  archivedBy: string | null;
  archiveReason: string | null;
  wasArchivedAt: Date | null;
};
export const PEOPLE_PAGE_MAX = 100;

/**
 * Who holds an identifier. `adminsToMerge`: the caller may not merge them (ADR-029 point 11), as they are also on a job
 * the caller does not see, or only on jobs the caller may look at.
 */
export type IdentifierHolder = Identifier & {
  personId: string;
  displayName: string;
  createdAt: Date;
  adminsToMerge: boolean;
};

export type FindOrCreatePersonResult = { personId: string; created: boolean };

export function peopleUseCases({
  storeFor,
  publishPersonCreated,
  authorize,
  isSyntheticWorkspace,
  newId,
  now,
  auditRestoredOnArrival,
  peopleInReach,
  asWorkspace = (_ctx, work) => work(),
}: Ports) {
  const { reached, onPeople } = personAccess({ authorize, ...(peopleInReach && { peopleInReach }) });
  /** The ids asked that the caller reaches, authorised to view; every id for anyone a group does not narrow. */
  async function viewable(ctx: WorkspaceContext, personIds: readonly string[]): Promise<readonly string[]> {
    const mine = await reached(ctx);
    const ids = mine ? personIds.filter((id) => mine.has(id.toLowerCase())) : personIds;
    await onPeople(ctx, 'candidate.view', ids);
    return ids;
  }
  /**
   * The person the arrival is filed under: `among`, when a recruiter said which of its matches it is, else the surest
   * match (domain/duplicates.ts). They get the identifiers no one holds; one another person holds never moves.
   */
  // SAFETY: nothing is joined without a person's confirmation (AGENTS.md 1.5, AIV-P1-789): with no choice made, a detail
  // another record holds is kept on this one as contact only, so the pair is offered as a possible duplicate.
  // SAFETY: mutation check: joined every other match into the target here, as it was -> duplicates.test.ts "Nothing is
  // joined without confirmation" failed
  async function useMatches(
    ctx: WorkspaceContext,
    displayName: string,
    identifiers: Identifier[],
    matches: { person: Person; types: IdentifierType[] }[],
    among?: string,
  ): Promise<FindOrCreatePersonResult | null> {
    const chosen = among && matches.find((m) => m.person.id === among);
    const target = chosen || strongestMatch(matches, displayName);
    if (!target) return null;
    const store = storeFor(ctx.tx);
    await store.attachIdentifiers(ctx.workspaceId, target.person.id, identifiers);
    if (matches.length > 1 && !chosen) {
      const of = (type: IdentifierType) => identifiers.filter((i) => i.type === type).map((i) => i.value);
      await store.appendContact(ctx.workspaceId, target.person.id, { emails: of('email'), phones: of('phone') });
    }
    // A new application brings an archived person back, so a live applicant is never hidden (AIV-P2-140). Not the last
    // statement: the caller files the application after it, in this transaction (AGENTS.md 3.6's exceptions).
    // SAFETY: mutation check: skipped restoreOnArrival -> archive-restore.test.ts "brings the person back" failed
    if (await store.restoreOnArrival(ctx.workspaceId, target.person.id)) {
      if (!auditRestoredOnArrival) throw new Error('restoring an archived person needs the audit log');
      await auditRestoredOnArrival(ctx, target.person.id);
    }
    return { personId: target.person.id, created: false };
  }

  async function contactEmailsOf(ctx: WorkspaceContext, asked: readonly string[]): Promise<Map<string, string[]>> {
    const personIds = await viewable(ctx, asked);
    const store = storeFor(ctx.tx);
    // Lower case, as the rows carry them; each answer is keyed by the id as asked.
    const ids = new Set(personIds.map((id) => id.toLowerCase()));
    const merges: Awaited<ReturnType<typeof store.activeMergesInto>> = [];
    // One read per link of the longest chain of merges, whatever the number of people.
    for (let level = [...ids]; level.length > 0;) {
      const found = await store.activeMergesInto(ctx.workspaceId, level);
      merges.push(...found);
      level = found.map((m) => m.mergedId);
      for (const id of level) ids.add(id);
    }
    const people = new Map((await store.getPeople(ctx.workspaceId, [...ids])).map((p) => [p.id, p]));
    const into = Map.groupBy(merges, (m) => m.survivorId);
    const emails = new Map<string, string[]>();
    for (const id of new Set(personIds))
      emails.set(
        id,
        await throughMerges(
          { activeMergesInto: async (_workspaceId, [survivor = '']) => into.get(survivor) ?? [] },
          ctx.workspaceId,
          id.toLowerCase(),
          async (each) => people.get(each)?.emails ?? [],
        ),
      );
    return emails;
  }

  /** `findOrCreatePerson` once authorised, with the name trimmed and the identifiers normalised. */
  async function findOrCreate(
    ctx: WorkspaceContext,
    input: FindOrCreatePersonInput,
    identifiers: Identifier[],
    knownId: string | null,
  ): Promise<FindOrCreatePersonResult> {
    const { displayName } = input;
    const store = storeFor(ctx.tx);

    const found = await useMatches(
      ctx,
      displayName,
      identifiers,
      await store.findPeople(ctx.workspaceId, identifiers),
      input.among,
    );
    if (found) return found;

    // SAFETY: only once the identifiers matched nobody: whoever holds the file is the person, whatever the request says.
    // SAFETY: mutation check: used `knownId` before the identifiers -> group-people.test.ts "joins no two records" failed
    // Locked as `findPeople` locks its matches, so a merge under way cannot leave the arrival on a merged-away record.
    const [known] = knownId ? await store.lockPeople(ctx.workspaceId, [knownId]) : [];
    if (known && !known.mergedIntoId) {
      const taken = await useMatches(ctx, displayName, identifiers, [{ person: known, types: [] }]);
      if (taken) return taken;
    }

    const person: Person = {
      id: newId(),
      workspaceId: ctx.workspaceId,
      displayName,
      emails: identifiers.filter((i) => i.type === 'email').map((i) => i.value),
      phones: identifiers.filter((i) => i.type === 'phone').map((i) => i.value),
      location: input.location?.trim() || null,
      synthetic: input.synthetic,
      mergedIntoId: null,
      createdAt: now(),
    };
    if (await store.insertPerson(person, identifiers)) {
      await publishPersonCreated(ctx.tx, person);
      return { personId: person.id, created: true };
    }

    // Another request created this person between the lookup and the insert; theirs is committed, so visible now.
    const raced = await useMatches(
      ctx,
      displayName,
      identifiers,
      await store.findPeople(ctx.workspaceId, identifiers),
      input.among,
    );
    if (!raced) throw new Error('person identifier taken but no person holds it');
    return raced;
  }

  return {
    /**
     * `job` is the job the arrival is for: a recruiter in a group adds people only to a job they work on (ADR-029 point
     * 11). The match runs as the workspace, so a person known only to another group is found and used, never doubled.
     */
    async findOrCreatePerson(
      ctx: WorkspaceContext,
      input: FindOrCreatePersonInput,
      job?: JobResource,
    ): Promise<FindOrCreatePersonResult> {
      await authorize(ctx, 'candidate.create', job);
      const identifiers = normaliseIdentifiers(input.identifiers);
      const displayName = input.displayName.trim();
      if (!displayName) throw new CandidateError('display_name');
      // SAFETY: read in the caller's own reach, before the match runs as the workspace.
      // SAFETY: mutation check: took `personId` without asking `reached` -> group-people.test.ts "a CV known by its address" failed
      const mine = input.personId ? await reached(ctx) : null;
      const knownId = input.personId && (!mine || mine.has(input.personId.toLowerCase())) ? input.personId : null;
      return asWorkspace(ctx, () => findOrCreate(ctx, { ...input, displayName }, identifiers, knownId));
    },

    /**
     * The person holding the identifier, followed through merges, or null; writes nothing (AIV-P1-102's check). For a
     * recruiter in a group only a person they reach: one known only to another group reads as nobody.
     */
    async findPerson(ctx: WorkspaceContext, identifier: Identifier, job?: JobResource): Promise<Person | null> {
      await authorize(ctx, 'candidate.create', job);
      const [match] = await storeFor(ctx.tx).findPeople(ctx.workspaceId, normaliseIdentifiers([identifier]));
      const mine = await reached(ctx);
      return match && (!mine || mine.has(match.person.id)) ? match.person : null;
    },

    async holdersOf(
      ctx: WorkspaceContext,
      identifiers: readonly Identifier[],
      job?: JobResource,
      { lock = false }: { lock?: boolean } = {},
    ): Promise<IdentifierHolder[]> {
      await authorize(ctx, 'candidate.create', job);
      if (!identifiers.length) return [];
      const asked = normaliseIdentifiers([...identifiers]);
      const store = storeFor(ctx.tx);
      let held = await store.holdersOf(ctx.workspaceId, asked);
      if (lock) {
        // Read again under the lock: a merge or an undo that committed while this waited is seen.
        await store.lockPeople(ctx.workspaceId, [...new Set(held.map((h) => h.person.id))]);
        held = await store.holdersOf(ctx.workspaceId, asked);
      }
      // SAFETY: a recruiter in a group is told of no one they do not reach (ADR-029 point 11).
      // SAFETY: mutation check: answered without this filter -> still passed (row-level security hid him); then also read
      // `holdersOf` inside `asWorkspace` -> group-people.test.ts "two people a row matches" failed (he was named)
      const mine = await reached(ctx);
      return held
        .filter((h) => !mine || mine.has(h.person.id))
        .map(({ identifier, person }) => {
          const reach = mine?.get(person.id);
          return {
            ...identifier,
            personId: person.id,
            displayName: person.displayName,
            createdAt: person.createdAt,
            // As `onPeople` refuses the merge itself.
            adminsToMerge:
              reach !== undefined &&
              (reach.elsewhere || reach.jobs.every((j) => ctx.reach?.lookJobIds.includes(j.jobId))),
          };
        });
    },

    /**
     * Who has each address on their record, followed through merges, each person once; writes nothing (AIV-P1-782). For
     * a recruiter in a group only the people they reach. The caller decides whether an address is enough to go by.
     */
    async findPeopleByEmail(
      ctx: WorkspaceContext,
      emails: readonly string[],
      job?: JobResource,
    ): Promise<Map<string, Person[]>> {
      await authorize(ctx, 'candidate.create', job);
      const asked = [...new Set(normalised('email', [...emails]))];
      const mine = asked.length ? await reached(ctx) : null;
      const found = new Map<string, Person[]>();
      for (const { email, person } of asked.length
        ? await storeFor(ctx.tx).peopleWithEmail(ctx.workspaceId, asked)
        : []) {
        const people = found.get(email) ?? [];
        if ((!mine || mine.has(person.id)) && !people.some((p) => p.id === person.id))
          found.set(email, [...people, person]);
      }
      return found;
    },

    // shortcut: a hiring owner or interviewer is refused (no job named); they reach a person through their
    // application's job once applications land (AIV-P1-017).
    async getPerson(ctx: WorkspaceContext, personId: string): Promise<Person | null> {
      const [id] = await viewable(ctx, [personId]);
      return id ? storeFor(ctx.tx).getPerson(ctx.workspaceId, id) : null;
    },

    /**
     * The person's own emails, then those of each record merged into them while the merge stands, oldest merge first
     * and through chains, without repeats (AIV-P1-296). Derived at read time, so an undo needs nothing.
     */
    contactEmails: async (ctx: WorkspaceContext, personId: string): Promise<string[]> =>
      (await contactEmailsOf(ctx, [personId])).get(personId) ?? [],

    async getPeople(ctx: WorkspaceContext, asked: readonly string[]): Promise<Map<string, Person>> {
      const personIds = await viewable(ctx, asked);
      return new Map((await storeFor(ctx.tx).getPeople(ctx.workspaceId, personIds)).map((p) => [p.id, p]));
    },

    contactEmailsOf,

    /** The demo seed's reset (AIV-P0-031): admins; refuses a workspace holding anyone not synthetic. */
    async purgeSyntheticPeople(ctx: WorkspaceContext): Promise<void> {
      await authorize(ctx, 'workspace.settings');
      if (!(await isSyntheticWorkspace(ctx))) throw new CandidateError('not_synthetic');
      if (!(await storeFor(ctx.tx).deleteSyntheticPeople(ctx.workspaceId))) throw new CandidateError('not_synthetic');
    },

    /** AIV-P2-139: one page of the workspace's people, whatever their stage, for the all-people list. */
    async searchPeople(ctx: WorkspaceContext, page: PeoplePage) {
      // A recruiter in a group pages through the people on their jobs only (ADR-029 point 11): the ids narrow the read,
      // and row-level security narrows it again.
      // shortcut: every such person's id goes into the query; page them in SQL past a few thousand.
      const mine = await reached(ctx);
      await authorize(ctx, 'candidate.view', mine ? JOBS_IN_REACH : undefined);
      // Newest first by the first application they see, as the row's date says, never by when the workspace first held
      // the person: the order would tell them the person was known.
      const since = (id: string) => mine?.get(id.toLowerCase())?.since.getTime() ?? 0;
      const ids = mine
        ? (page.ids?.filter((id) => mine.has(id.toLowerCase())) ?? [...mine.keys()]).toSorted(
            (a, b) => since(b) - since(a) || b.localeCompare(a),
          )
        : page.ids;
      const limit = Math.min(Math.max(Math.trunc(page.limit), 1), PEOPLE_PAGE_MAX);
      return storeFor(ctx.tx).searchPeople(ctx.workspaceId, {
        query: page.query.trim(),
        offset: Math.max(Math.trunc(page.offset), 0),
        limit,
        archived: page.archived === true,
        ...(ids && { ids }),
        ...(mine && { inOrder: true }),
      });
    },

    async listConsiderable(ctx: WorkspaceContext): Promise<ConsiderablePerson[]> {
      const mine = await reached(ctx);
      await authorize(ctx, 'candidate.view', mine ? JOBS_IN_REACH : undefined);
      const people = await storeFor(ctx.tx).listConsiderable(ctx.workspaceId);
      return mine ? people.filter((p) => mine.has(p.id)) : people;
    },

    // shortcut: no paging; the Candidates page pages through searchPeople. Add it here when something else lists all.
    async listPeople(ctx: WorkspaceContext): Promise<Person[]> {
      const mine = await reached(ctx);
      await authorize(ctx, 'candidate.view', mine ? JOBS_IN_REACH : undefined);
      const people = await storeFor(ctx.tx).listPeople(ctx.workspaceId);
      return mine ? people.filter((p) => mine.has(p.id)) : people;
    },
  };
}

export type CorrectNameInput = { name: string; reason: string };

/**
 * A person corrects a candidate's display name (AIV-P1-165 §8): admins and recruiters (`candidate.rename`), with a
 * reason. The audit entry, written last, holds the member, the time and the reason, never either name (AGENTS.md 1.2).
 */
export function correctNameUseCase(ports: {
  storeFor: Ports['storeFor'];
  authorize: Ports['authorize'];
  peopleInReach?: PeopleInReach;
  /** Appends `candidate.renamed` to the audit log in `ctx.tx`, as the member. */
  audit(ctx: WorkspaceContext, personId: string, reason: string): Promise<void>;
}) {
  return async (ctx: WorkspaceContext, personId: string, input: CorrectNameInput): Promise<void> => {
    await personAccess(ports).onPeople(ctx, 'candidate.rename', [personId]);
    const name = input.name.trim().replace(/\s+/g, ' ');
    const reason = input.reason.trim();
    if (!name) throw new CandidateError('display_name');
    if (name.length > NAME_MAX) throw new CandidateError('name_too_long');
    if (!reason || reason.length > MERGE_REASON_MAX) throw new CandidateError('name_reason');
    if (!(await ports.storeFor(ctx.tx).rename(ctx.workspaceId, personId, name)))
      throw new CandidateError('person_not_found');
    // The last statement before commit (AGENTS.md 3.6).
    await ports.audit(ctx, personId, reason);
  };
}

/**
 * A person corrects the address a candidate is emailed at (AIV-P1-497), when one bounced: admins and recruiters
 * (`candidate.rename`). The audit entry, written last, holds the member and the time, never an address (AGENTS.md 1.2).
 */
export function correctEmailUseCase(ports: {
  storeFor: Ports['storeFor'];
  authorize: Ports['authorize'];
  peopleInReach?: PeopleInReach;
  /** Appends `candidate.email_corrected` to the audit log in `ctx.tx`, as the member. */
  audit(ctx: WorkspaceContext, personId: string): Promise<void>;
}) {
  return async (ctx: WorkspaceContext, personId: string, email: string): Promise<void> => {
    await personAccess(ports).onPeople(ctx, 'candidate.rename', [personId]);
    // shortcut: `email_taken` tells a recruiter in a group that someone in the workspace holds the address, also a
    // person they cannot see; nothing more of that person. Refuse without saying why if that ever matters.
    const { value } = normaliseIdentifier({ type: 'email', value: email });
    const done = await ports.storeFor(ctx.tx).replaceEmail(ctx.workspaceId, personId, value);
    if (done === 'taken') throw new CandidateError('email_taken');
    if (done === 'missing') throw new CandidateError('person_not_found');
    await ports.audit(ctx, personId);
  };
}

const normalised = (type: 'email' | 'phone', values: string[]) =>
  values.flatMap((value) => {
    try {
      return [normaliseIdentifier({ type, value }).value];
    } catch {
      return [];
    }
  });

/**
 * Adds contact details read from a CV to the person's record, as the system, in the worker's workspace-scoped
 * transaction (AIV-P1-025). They are display contact only, never identifiers: a CV can name a referee or plant someone
 * else's address, so CV contact must never make another applicant match this person. Values that are not a valid
 * email or E.164 phone are skipped.
 */
// CV contact never becomes an identifier: an address on two records only makes them a likely duplicate, which a person
// confirms (AIV-P1-018, domain/duplicates.ts).
export async function recordCvContact(
  store: Pick<CandidateStore, 'appendContact'>,
  workspaceId: string,
  personId: string,
  contact: { emails: string[]; phones: string[] },
): Promise<void> {
  const emails = normalised('email', contact.emails);
  const phones = normalised('phone', contact.phones);
  if (emails.length || phones.length) await store.appendContact(workspaceId, personId, { emails, phones });
}

/**
 * `read`'s values for the person, then for each record merged into them while the merge stands, oldest merge first and
 * through chains, without repeats (AIV-P1-296, AIV-P1-409).
 */
export async function throughMerges(
  store: Pick<MergeStore, 'activeMergesInto'>,
  workspaceId: string,
  personId: string,
  read: (id: string) => Promise<string[]>,
): Promise<string[]> {
  const values: string[] = [];
  // Merges never form a cycle: neither side of a merge may already be merged (merge.ts).
  const visit = async (id: string): Promise<void> => {
    values.push(...(await read(id)));
    for (const { mergedId } of await store.activeMergesInto(workspaceId, [id])) await visit(mergedId);
  };
  await visit(personId);
  return [...new Set(values)];
}
