import { WORK_SAMPLE_LABEL } from '../domain/credentials.ts';
import type { Tx } from '@credalent/db';
import type { NewEntry } from '@credalent/audit';
import { detectUnusualContent } from '@credalent/ai';
import { assertJobOpen } from '@credalent/jobs';
import type { Action, JobResource, WorkspaceContext } from '@credalent/workspaces';
import {
  type Strength,
  checkItem,
  checkItems,
  checkLink,
  checkSource,
  EvidenceError,
  INTERVIEW_SUMMARY_LIMIT,
  SCORECARD_FINDING_LIMIT,
  type CompetencyLink,
  type EvidenceItem,
  type EvidenceSource,
  type SourceDescription,
  isCandidatesWord,
  SCORECARD_NOTE_LIMIT,
} from '../domain/evidence.ts';
import {
  claimsInText,
  matchMentions,
  noRelatedSkills,
  type CvMentions,
  type MustHaveTerms,
} from '../domain/mentions.ts';
import {
  REFERENCE_LIMIT,
  referenceLinks,
  referenceSchema,
  type StructuredReference,
  type ReferenceView,
} from '../domain/reference.ts';
import { referenceTargets, referenceViews } from './references.ts';
import { candidateAccess, type PeopleInReach } from './reach.ts';
import type { Comparison, Resolution } from '../domain/corroboration.ts';
import type { LinkVia } from '../domain/link.ts';
import type { RepositoryVia } from '../domain/repository.ts';
import {
  crossApplicantMatches,
  DUPLICATE_RESOLUTIONS,
  fingerprintText,
  groupOrigins,
  type DuplicateFlag,
  type DuplicateResolution,
  type FingerprintedSource,
  type Sha1,
} from '../domain/fingerprint.ts';

/**
 * An item with its source and the links to the asked job's competencies. `via` is how a repository read came about
 * (AIV-P1-112), or `cv` for a link written in the CV (AIV-P1-470): provenance for the source chip (AIV-P1-118), never read by assessment or ranking.
 */
export type EvidenceItemView = EvidenceItem & {
  /** Only the latest selected raw file, scoped again against approved competency ids by the worker. */
  skillCode?: {
    commit: string;
    competencyIds: string[];
    strength: 'supporting' | 'medium' | 'strong';
    independent: boolean;
  };
  source: EvidenceSource & { via: RepositoryVia | LinkVia | null };
  competencies: CompetencyLink[];
  /** A contradiction on the item no person has resolved yet: "Contradiction: check" (AIV-P1-275). Absent reads false. */
  openContradiction?: boolean;
};

/** One cited item as a ranked row quotes it (AIV-P1-518): the words, where they are and when last checked. */
export type CitedExcerpt = {
  itemId: string;
  candidateId: string;
  excerpt: string;
  excerptSpan: string | null;
  source: Pick<EvidenceSource, 'kind' | 'label' | 'url' | 'checkedAt'>;
};

/** The store over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type EvidenceStore = {
  /**
   * These candidates' items whose source label and excerpt together hold every word of `query` but the `names`, newest
   * first (AIV-P1-794); none when only names and stop words are asked. `linkedTo` null: the recorded items. Else only
   * items linked to a competency of one of those jobs, a mapping run's among them.
   */
  search(
    workspaceId: string,
    input: {
      candidateIds: readonly string[];
      query: string;
      names: readonly string[];
      linkedTo: readonly string[] | null;
    },
  ): Promise<{ id: string; candidateId: string; sourceId: string }[]>;
  /** The text of every item from a CV of these people, and whose it is (AIV-P2-159). */
  cvClaims(workspaceId: string, candidateIds: readonly string[]): Promise<{ candidateId: string; excerpt: string }[]>;
  /** The text of each CV read and not yet parsed by the model (AIV-P2-251). Personal data: never log it. */
  cvTexts(workspaceId: string, candidateIds: readonly string[]): Promise<{ candidateId: string; text: string }[]>;
  /** Every item's text and limit of these people, from any source (AIV-P2-155). */
  excerpts(
    workspaceId: string,
    candidateIds: readonly string[],
  ): Promise<{ candidateId: string; excerpt: string; limit: string }[]>;
  insertReference(workspaceId: string, sourceId: string, details: StructuredReference): Promise<void>;
  references(
    workspaceId: string,
    candidateId: string,
    jobId: string,
  ): Promise<(StructuredReference & { sourceId: string })[]>;
  insert(source: EvidenceSource, items: EvidenceItem[], links: (CompetencyLink & { itemId: string })[]): Promise<void>;
  /**
   * The link's level before (null when new), or null when the workspace has no such item. Linking twice keeps one link,
   * at the latest level.
   */
  /** The level before (null for a first link) and the item's candidate; null when there is no such item. */
  link(
    workspaceId: string,
    itemId: string,
    link: CompetencyLink,
  ): Promise<{ level: number | null; candidateId: string } | null>;
  /**
   * The candidate's items, oldest first; `jobId` set narrows `competencies` to that job's and leaves out items of any
   * mapping run but the candidate's newest for the job; null keeps every link. `unmapped` keeps only recorded items.
   * `candidateIds` reads several candidates' items at once (AIV-P1-105), `itemIds` several items (AIV-P1-162).
   */
  list(
    workspaceId: string,
    filter: {
      candidateId?: string;
      candidateIds?: readonly string[];
      itemId?: string;
      itemIds?: readonly string[];
      unmapped?: boolean;
    },
    jobId: string | null,
  ): Promise<EvidenceItemView[]>;
  /**
   * One candidate's sources with their fingerprints, or with no candidate every fingerprinted source; oldest first.
   * With no candidate it first takes the workspace's comparison lock, held until commit.
   */
  fingerprints(workspaceId: string, candidateId?: string): Promise<FingerprintedSource[]>;
  insertFlags(flags: DuplicateFlag[]): Promise<void>;
  /** Flags on either side of which the candidate stands, oldest first. */
  flags(workspaceId: string, candidateId: string): Promise<DuplicateFlag[]>;
  /** The named sources of the workspace, in no order; an id it does not hold is left out. */
  describe(workspaceId: string, sourceIds: readonly string[]): Promise<SourceDescription[]>;
  /** Sets the resolution and returns the flag as it was before, or null when the workspace has no such flag. */
  resolveFlag(
    workspaceId: string,
    flagId: string,
    resolution: Pick<DuplicateFlag, 'resolution' | 'resolvedBy' | 'resolvedAt'>,
  ): Promise<DuplicateFlag | null>;
  /**
   * Resolves an open or resolved contradiction (never an agreement), letting `standingItemId`'s source stand (null:
   * both), and returns it as it was before, or null when the workspace has no such contradiction. Throws
   * `EvidenceError('standing')` when the standing item is not one of the pair's.
   */
  resolveComparison(
    workspaceId: string,
    comparisonId: string,
    resolution: Omit<Resolution, 'resolutionStandingSourceId'>,
    standingItemId: string | null,
  ): Promise<(Comparison & { rubricVersionId: string }) | null>;
  /** The comparisons of the candidate's newest mapping run for the job, oldest first. */
  comparisons(workspaceId: string, candidateId: string, jobId: string): Promise<Comparison[]>;
  /** The candidates' sources that entered through one job alone, each with that job (`jobBoundSources`). */
  jobBound(workspaceId: string, candidateIds: readonly string[]): Promise<{ sourceId: string; jobId: string }[]>;
  /** Whose comparison it is and for which job, or null: read before a recruiter in a group resolves it. */
  comparisonOf(workspaceId: string, comparisonId: string): Promise<{ candidateId: string; jobId: string } | null>;
  /** Deletes all the workspace's evidence; false, with nothing deleted, if any source is not synthetic. */
  deleteSynthetic(workspaceId: string): Promise<boolean>;
};

/** The job the candidate applied to as the context may see it, or null (the intake module's `createCandidateJobResolver`). */
/** `stage` lets a command that adds or contacts refuse a closed job (AIV-P1-478); `held` (AIV-P2-160) refuses a request. */
export type CandidateJob = (
  ctx: WorkspaceContext,
  candidateId: string,
  jobId: string,
) => Promise<(JobResource & { stage?: string; held?: boolean }) | null>;

export type Ports = {
  storeFor(tx: Tx): EvidenceStore;
  /**
   * Resolves a job-named read's job from the candidate's stored application, so a hiring owner or interviewer is
   * authorised against the record's job and the agency client's grant, never the request's job id (AIV-P1-091).
   */
  candidateJob: CandidateJob;
  /** The people a recruiter in a group reaches, for what names a candidate but no job (ADR-029 point 11). */
  peopleInReach?: PeopleInReach;
  /** Writes `EvidenceRecorded.v1` to the outbox in `tx`, so it commits only with the evidence. */
  /**
   * `dedupeKey` defaults to the source id; a re-read of the source passes its own, and a re-read for a newer skill
   * classifier its `classifierVersion` (AIV-P1-182).
   */
  publishRecorded(
    tx: Tx,
    source: EvidenceSource,
    itemIds: string[],
    dedupeKey?: string,
    classifierVersion?: number,
    githubProven?: boolean,
  ): Promise<void>;
  /** Asks the assessment queue to score the comparison's candidate for its job again (AIV-P1-098). */
  publishContradictionResolved(
    tx: Tx,
    resolved: {
      workspaceId: string;
      candidateId: string;
      jobId: string;
      rubricVersionId: string;
      comparisonId: string;
    },
    occurredAt: Date,
  ): Promise<void>;
  /**
   * Asks the worker to map the candidate's evidence for the job again (`EvidenceMappingRequested.v1`): after a
   * resolution sets a source aside, what that source vouched for is settled again without it (AIV-P2-063).
   */
  publishMappingRequested(
    tx: Tx,
    request: { workspaceId: string; candidateId: string; jobId: string },
    occurredAt: Date,
  ): Promise<void>;
  /** Job-scoped roles also need a grant on `resource` (ADR-005 point 6). */
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  isSyntheticWorkspace(ctx: WorkspaceContext): Promise<boolean>;
  /** The zone the workspace's days are shown in (AIV-P1-449). */
  timeZone(ctx: WorkspaceContext): Promise<string>;
  /** Appends an audit entry in `ctx.tx`; the last statement before commit (AGENTS.md 3.6). */
  audit(ctx: WorkspaceContext, entry: NewEntry): Promise<void>;
  /** Logs a raised flag: source ids and the similarity only, never text, names or fingerprints (AGENTS.md 1.2). */
  logFlagged(fields: { flagId: string; sourceId: string; otherSourceId: string; similarity: number }): void;
  sha1: Sha1;
  newId(): string;
  now(): Date;
};

/** One source and the items it backs. Its caller (an importer, a server action) validates the shape with zod. */
export type RecordEvidenceInput = {
  candidateId: string;
  source: Pick<EvidenceSource, 'kind' | 'label' | 'url' | 'blobFileId' | 'capturedAt' | 'checkedAt' | 'checkMethod'>;
  items: (Pick<EvidenceItem, 'excerpt' | 'excerptSpan' | 'provenance' | 'strength' | 'limit'> & {
    competencies?: CompetencyLink[];
  })[];
  /** Required, so no seed or import can forget it (AGENTS.md 1.1); every item takes the source's. */
  synthetic: boolean;
  /**
   * The source's full prose text when its importer has it (a write-up, a document), used only to compute its
   * fingerprint (AIV-P1-071) and never stored here: the text stays where it already is (database or Blob).
   */
  text?: string;
};

export type RecordEvidenceResult = { sourceId: string; itemIds: string[] };

/**
 * "Also submitted by another applicant": flags each other candidate's near-duplicate source in this workspace. The
 * store filters by workspace and row-level security hides every other workspace's sources (ADR-005), so a flag never
 * crosses workspaces. It records the flag and nothing else. Also run by the document read (AIV-P1-028).
 */
// shortcut: compares against every fingerprinted source in the workspace in memory; index fingerprint bands when a
// workspace holds tens of thousands of sources.
export async function flagCrossApplicantCopies(
  { storeFor, newId, logFlagged }: Pick<Ports, 'storeFor' | 'newId' | 'logFlagged'>,
  tx: Tx,
  source: EvidenceSource,
) {
  if (!source.textFingerprint) return;
  const store = storeFor(tx);
  const others = (await store.fingerprints(source.workspaceId)).filter((o) => o.id !== source.id);
  const flags = crossApplicantMatches(source, others).map((match): DuplicateFlag => ({
    id: newId(),
    workspaceId: source.workspaceId,
    sourceId: source.id,
    candidateId: source.candidateId,
    otherSourceId: match.id,
    otherCandidateId: match.candidateId,
    similarity: match.similarity,
    resolution: null,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: source.createdAt,
  }));
  if (!flags.length) return;
  await store.insertFlags(flags);
  // Logged before commit: a rolled-back record leaves a line with ids only, never a flag.
  for (const f of flags)
    logFlagged({ flagId: f.id, sourceId: f.sourceId, otherSourceId: f.otherSourceId, similarity: f.similarity });
}

/** What a person confirmed from an interviewer's meeting summary (AIV-P1-115): one item per changed competency. */
export type RecordInterviewSummaryInput = {
  candidateId: string;
  /** The interview's job: the items are linked to its competencies, and the member is authorised on it. */
  jobId: string;
  /** When the summary was written; the source is labelled by its day. */
  writtenAt: Date;
  /**
   * `scorecard`: the notes of a submitted scorecard (AIV-P2-006), "Interviewer's scorecard, 26 Nov", each item the note
   * for one rated competency. Otherwise a meeting summary.
   */
  // shortcut: since AIV-P2-097 a meeting summary fills the scorecard draft and nothing records through the summary
  // branch but tests/integration (evidence-mapping, score-change); make this input scorecard-only and drop the summary
  // label and INTERVIEW_SUMMARY_LIMIT with the ticket that next touches those tests.
  from?: 'scorecard';
  items: {
    competencyId: string;
    /** The summary's exact words the change cites. */
    excerpt: string;
    /** Medium at most: Strong means checked by a second source, which one interviewer's word is not. */
    strength: 'medium' | 'claim';
    level: number;
  }[];
  synthetic: boolean;
};

// shortcut: recording and linking are open to admins and recruiters (`candidate.create`). Hiring owners and
// interviewers read through a job: `listEvidenceForCandidate`, `listComparisons` and `getEvidenceMapping` authorise
// against the candidate's application on it (AIV-P1-091); the reads with no job (origin groups,
// duplicate flags) stay admins and recruiters until a screen needs them for a job.
export function evidenceUseCases({
  storeFor,
  publishRecorded,
  publishContradictionResolved,
  publishMappingRequested,
  candidateJob,
  authorize,
  isSyntheticWorkspace,
  timeZone,
  audit,
  logFlagged,
  sha1,
  newId,
  now,
  peopleInReach,
}: Ports) {
  const access = candidateAccess({ authorize, peopleInReach, storeFor });
  /** The items a member may read: for a recruiter in a group, none that entered through a job they do not see. */
  const shown = async <T extends { sourceId: string; candidateId: string }>(ctx: WorkspaceContext, items: T[]) => {
    if (!ctx.reach) return items;
    const hidden = await access.otherJobSources(ctx, [...new Set(items.map((i) => i.candidateId))]);
    return items.filter((i) => !hidden.has(i.sourceId));
  };
  /** Stores a source and its items; the caller has authorised. */
  async function record(ctx: WorkspaceContext, input: RecordEvidenceInput): Promise<RecordEvidenceResult> {
    checkSource(input.source);
    checkItems(input.items);
    input.items.forEach(checkItem);
    input.items.forEach((i) => i.competencies?.forEach(checkLink));
    const createdAt = now();
    const base = {
      workspaceId: ctx.workspaceId,
      candidateId: input.candidateId,
      synthetic: input.synthetic,
      createdAt,
    };
    const source: EvidenceSource = {
      ...input.source,
      ...base,
      id: newId(),
      label: input.source.label.trim(),
      textFingerprint: input.text === undefined ? null : fingerprintText(input.text, sha1),
    };
    const items = input.items.map(({ competencies = [], ...item }) => ({
      item: { ...item, ...base, id: newId(), sourceId: source.id } satisfies EvidenceItem,
      competencies,
    }));
    await storeFor(ctx.tx).insert(
      source,
      items.map((i) => i.item),
      items.flatMap((i) => i.competencies.map((c) => ({ ...c, itemId: i.item.id }))),
    );
    const itemIds = items.map((i) => i.item.id);
    await publishRecorded(ctx.tx, source, itemIds);
    await flagCrossApplicantCopies({ storeFor, newId, logFlagged }, ctx.tx, source);
    return { sourceId: source.id, itemIds };
  }

  return {
    /**
     * A person's review of a work sample (AIV-P2-114) as a `portal_submission` source with one item. Only
     * `reviewWorkSample` calls it, after its own checks; anyone who may submit a scorecard on the job.
     */
    async recordWorkSample(
      ctx: WorkspaceContext,
      input: {
        candidateId: string;
        jobId: string;
        competencyId: string;
        quote: string;
        strength: Strength;
        level: number;
        limit: string;
      },
    ): Promise<RecordEvidenceResult> {
      await authorize(ctx, 'scorecard.submit', (await candidateJob(ctx, input.candidateId, input.jobId)) ?? undefined);
      const at = now();
      return record(ctx, {
        candidateId: input.candidateId,
        source: {
          kind: 'portal_submission',
          label: WORK_SAMPLE_LABEL,
          url: null,
          blobFileId: null,
          capturedAt: at,
          checkedAt: at,
          checkMethod: 'Reviewed by a person',
        },
        items: [
          {
            excerpt: input.quote,
            excerptSpan: null,
            // SAFETY: a person inspected it, so it is not a claim; it is never corroborated, and at most Medium.
            provenance: 'submitted',
            strength: input.strength,
            limit: input.limit,
            competencies: [{ jobId: input.jobId, competencyId: input.competencyId, level: input.level }],
          },
        ],
        synthetic: await isSyntheticWorkspace(ctx),
      });
    },

    async recordEvidence(ctx: WorkspaceContext, input: RecordEvidenceInput): Promise<RecordEvidenceResult> {
      await access.onCandidate(ctx, 'candidate.create', input.candidateId);
      return record(ctx, input);
    },

    async listReferences(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<ReferenceView[]> {
      const job = await candidateJob(ctx, candidateId, jobId);
      await authorize(ctx, 'candidate.view', job ?? undefined);
      if (!job) throw new EvidenceError('not_found');
      const store = storeFor(ctx.tx);
      const refs = await referenceTargets(store, ctx.workspaceId, candidateId, jobId);
      if (!refs.length) return [];
      return referenceViews(refs, await store.list(ctx.workspaceId, { candidateId }, jobId));
    },

    async recordReferenceCall(ctx: WorkspaceContext, input: StructuredReference): Promise<RecordEvidenceResult> {
      // A recruiter in a group is authorised below, on the candidate's job.
      await access.open(ctx, 'candidate.create');
      const parsed = referenceSchema(now().toISOString().slice(0, 10)).safeParse(input);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        if (issue?.path[0] === 'calledRole') throw new EvidenceError('reference_role');
        if (issue?.path[0] === 'calledOn') throw new EvidenceError('called_on');
        const code = issue?.message;
        throw new EvidenceError(
          code === 'overlap_order' || code === 'overlap_future' || code === 'reference_claim'
            ? code
            : 'reference_details',
        );
      }
      const { candidateId, jobId, calledOn, calledRole, claims, origin } = parsed.data;
      const job = await candidateJob(ctx, candidateId, jobId);
      if (!job) throw new EvidenceError('reference_claim');
      await authorize(ctx, 'candidate.create', job);
      const store = storeFor(ctx.tx);
      const items = await store.list(ctx.workspaceId, { candidateId, itemIds: claims.map((c) => c.itemId) }, jobId);
      if (
        items.length !== claims.length ||
        items.some(
          (i) => !i.competencies.length || i.source.kind === 'reference_call' || i.source.kind === 'interview_note',
        )
      )
        throw new EvidenceError('reference_claim');
      const day = new Date(`${calledOn}T00:00:00Z`);
      const date = day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
      const label = `Reference call, ${date}`;
      const confirmed = claims.filter((c) => c.answer === 'confirmed');
      const backs = referenceLinks(
        origin,
        claims,
        items.map((i) => ({ id: i.id, kind: i.source.kind, competencies: i.competencies })),
      );
      // Raw notes live only in reference_detail. No unconfirmed or back-channel statement enters scoring or comparison.
      const result = await record(ctx, {
        candidateId,
        source: {
          kind: 'reference_call',
          label,
          url: null,
          blobFileId: null,
          capturedAt: day,
          checkedAt: day,
          checkMethod: `Reference call (${calledRole.replaceAll('_', ' ')})`,
        },
        items: [
          {
            excerpt: label,
            excerptSpan: null,
            provenance: 'submitted',
            strength: 'supporting',
            limit: REFERENCE_LIMIT,
            competencies: backs.map((link) => ({ jobId, ...link })),
          },
        ],
        synthetic: await isSyntheticWorkspace(ctx),
        text: confirmed.map((c) => c.notes).join('\n'),
      });
      await store.insertReference(ctx.workspaceId, result.sourceId, parsed.data);
      await audit(ctx, {
        action: 'reference.recorded',
        subject: { type: 'evidence_source', id: result.sourceId },
        after: { candidateId, jobId, calledRole, origin, confirmedCount: confirmed.length },
      });
      return result;
    },

    /**
     * An interviewer's meeting summary as an `interview_note` source ("Interviewer's summary, 24 Nov") with one item
     * per confirmed change, each citing its excerpt (AIV-P1-115). Anyone who may submit a scorecard on the job.
     */
    // shortcut: a Medium item counts in the score by itself, beside the assessment's own interview change, and is stored
    // `submitted` (the closed provenance list has no "interviewer's word"; the profile and scorecard show it as
    // "Interviewer's word" by its source kind), so a later rating of the same interview that takes the change back
    // leaves this item counting. Cite the stored interview change on the profile
    // instead when the assessment offers that read (AIV-P1-046, #110).
    async recordInterviewSummary(
      ctx: WorkspaceContext,
      input: RecordInterviewSummaryInput,
    ): Promise<RecordEvidenceResult> {
      await authorize(ctx, 'scorecard.submit', (await candidateJob(ctx, input.candidateId, input.jobId)) ?? undefined);
      // SAFETY: the interviewer's word is Medium at most and never "Independently corroborated" (AGENTS.md 1.6): the
      // caller names no provenance, and any strength but these two is refused.
      if (input.items.some((i) => i.strength !== 'medium' && i.strength !== 'claim'))
        throw new EvidenceError('strength');
      const date = input.writtenAt.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        timeZone: await timeZone(ctx),
      });
      const scorecard = input.from === 'scorecard';
      return record(ctx, {
        candidateId: input.candidateId,
        source: {
          kind: 'interview_note',
          label: `Interviewer's ${scorecard ? 'scorecard' : 'summary'}, ${date}`,
          url: null,
          blobFileId: null,
          capturedAt: input.writtenAt,
          checkedAt: null,
          checkMethod: null,
        },
        items: input.items.map((i) => ({
          excerpt: i.excerpt,
          excerptSpan: null,
          provenance: i.strength === 'claim' ? 'claim' : 'submitted',
          strength: i.strength,
          limit: !scorecard
            ? INTERVIEW_SUMMARY_LIMIT
            : i.strength === 'claim'
              ? SCORECARD_FINDING_LIMIT
              : SCORECARD_NOTE_LIMIT,
          competencies: [{ jobId: input.jobId, competencyId: i.competencyId, level: i.level }],
        })),
        synthetic: input.synthetic,
      });
    },

    /**
     * A person resolves a contradiction: which item stands (null: both), a note and the limit the items then state; a
     * standing item counts again, the other stays "Contradictory". Audited (`evidence.contradiction_resolved`: actor,
     * time, note, the standing item) as the last statement. Admins and recruiters.
     */
    async resolveContradiction(
      ctx: WorkspaceContext,
      comparisonId: string,
      input: { note: string; limit: string; standingItemId: string | null },
    ): Promise<void> {
      await access.open(ctx, 'candidate.create');
      if (ctx.reach) {
        // SAFETY: a recruiter in a group resolves only on a job they work on (ADR-029 point 11), checked on the stored
        // comparison before anything is written: one on a job outside their reach, or no such id, is refused alike.
        const of = await storeFor(ctx.tx).comparisonOf(ctx.workspaceId, comparisonId);
        const job = of && (await candidateJob(ctx, of.candidateId, of.jobId));
        await authorize(ctx, 'candidate.create', job ?? undefined);
      }
      const note = input.note.trim();
      const limit = input.limit.trim();
      if (!note) throw new EvidenceError('resolution_note');
      if (!limit) throw new EvidenceError('limit');
      const before = await storeFor(ctx.tx).resolveComparison(
        ctx.workspaceId,
        comparisonId,
        { resolvedBy: ctx.userId, resolvedAt: now(), resolutionNote: note, resolutionLimit: limit },
        input.standingItemId,
      );
      if (!before) throw new EvidenceError('comparison_not_found');
      // A closed job's scores are final, as its evidence requests are (AIV-P1-478): the throw undoes the write above.
      assertJobOpen(await candidateJob(ctx, before.candidateId, before.jobId));
      await publishContradictionResolved(
        ctx.tx,
        {
          workspaceId: ctx.workspaceId,
          candidateId: before.candidateId,
          jobId: before.jobId,
          rubricVersionId: before.rubricVersionId,
          comparisonId,
        },
        now(),
      );
      // SAFETY: links were stored as they settle with every resolved source counting; when a source is set aside, or
      // counts again, map again so what it vouches for is settled anew.
      // shortcut: until that run, a link corroborated only by the set-aside source still shows as corroborated; settle it
      // here, without the model, if pilot re-maps lag.
      if (input.standingItemId !== null || before.resolutionStandingSourceId !== null)
        await publishMappingRequested(
          ctx.tx,
          { workspaceId: ctx.workspaceId, candidateId: before.candidateId, jobId: before.jobId },
          now(),
        );
      await audit(ctx, {
        action: 'evidence.contradiction_resolved',
        subject: { type: 'comparison', id: comparisonId },
        note,
        before: { resolved: before.resolvedAt !== null },
        after: {
          resolved: true,
          itemId: before.itemId,
          otherItemId: before.otherItemId,
          standingItemId: input.standingItemId,
          // The candidate, so the reason goes to the deletable audit.note (ADR-025).
          candidateId: before.candidateId,
        },
      });
    },

    /** The newest mapping run's comparisons for the job: open and resolved contradictions, and agreements. */
    async listComparisons(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<Comparison[]> {
      await authorize(ctx, 'candidate.view', (await candidateJob(ctx, candidateId, jobId)) ?? undefined);
      return storeFor(ctx.tx).comparisons(ctx.workspaceId, candidateId, jobId);
    },

    /** A person's link; a changed level is audited with the old and new level and the reason (AIV-P2-063). */
    async linkToCompetency(ctx: WorkspaceContext, itemId: string, link: CompetencyLink, reason: string): Promise<void> {
      await access.open(ctx, 'candidate.create');
      if (ctx.reach) {
        // SAFETY: a recruiter in a group links only an item of a candidate on the link's job, which they work on
        // (ADR-029 point 11); an item of anyone else, or no such item, is refused alike.
        const [item] = await storeFor(ctx.tx).list(ctx.workspaceId, { itemId }, null);
        const job = item && (await candidateJob(ctx, item.candidateId, link.jobId));
        const hidden = item && (await access.otherJobSources(ctx, [item.candidateId])).has(item.sourceId);
        await authorize(ctx, 'candidate.create', (!hidden && job) || undefined);
      }
      checkLink(link);
      const note = reason.trim();
      if (!note) throw new EvidenceError('level_reason');
      const before = await storeFor(ctx.tx).link(ctx.workspaceId, itemId, link);
      if (!before) throw new EvidenceError('not_found');
      if (before.level === link.level) return;
      await audit(ctx, {
        action: 'evidence.level_changed',
        subject: { type: 'evidence_item', id: itemId },
        note,
        before: { level: before.level },
        // The candidate, so the reason goes to the deletable audit.note (ADR-025).
        after: {
          level: link.level,
          jobId: link.jobId,
          competencyId: link.competencyId,
          candidateId: before.candidateId,
        },
      });
    },

    async listCvMentionsForJobs(
      ctx: WorkspaceContext,
      of: ReadonlyMap<string, { candidateIds: readonly string[]; mustHaves: readonly MustHaveTerms[] }>,
    ): Promise<Map<string, Map<string, CvMentions>>> {
      // SAFETY: no job named on purpose: a job-scoped role is refused, so no job's scope needs checking (AGENTS.md 1.3).
      // SAFETY: mutation check: removed this authorize -> cv-mentions.test.ts "refuses a hiring owner" failed
      // A recruiter in a group reads only the candidates they see on each job (ADR-029 point 11).
      const seen = await access.narrowed(ctx, 'candidate.view');
      const asked = [...of].map(
        ([jobId, job]) =>
          [jobId, seen ? job.candidateIds.filter((id) => seen(id, jobId)) : job.candidateIds, job.mustHaves] as const,
      );
      const people = [...new Set(asked.flatMap(([, candidateIds]) => candidateIds))];
      const claims = Map.groupBy(await storeFor(ctx.tx).cvClaims(ctx.workspaceId, people), (c) => c.candidateId);
      const unparsed = Map.groupBy(await storeFor(ctx.tx).cvTexts(ctx.workspaceId, people), (c) => c.candidateId);
      const read = new Map(
        [...unparsed].map(([id, cvs]) => [id, cvs.map(({ text }) => claimsInText(text, detectUnusualContent(text)))]),
      );
      return new Map(
        asked.map(([jobId, candidateIds, mustHaves]) => [
          jobId,
          new Map(
            candidateIds.map((id) => {
              // Stored ids come back lowercase, as in `listCvStatuses`.
              const found = claims.get(id.toLowerCase()) ?? [];
              const cvs = read.get(id.toLowerCase()) ?? [];
              const claimed = [...found.map((c) => c.excerpt), ...cvs.flatMap((cv) => cv.claims)];
              const loose = cvs.flatMap((cv) => cv.loose);
              return [
                id,
                {
                  fromCv: found.length > 0 || cvs.length > 0,
                  mustHaves: matchMentions(mustHaves, claimed, loose),
                },
              ];
            }),
          ),
        ]),
      );
    },

    async listNoRelatedSkills(
      ctx: WorkspaceContext,
      people: ReadonlyMap<string, readonly string[]>,
      competencies: readonly MustHaveTerms[],
    ): Promise<Set<string>> {
      // SAFETY: no job named on purpose, as listCvMentionsForJobs: a job-scoped role is refused (AGENTS.md 1.3).
      const seen = await access.narrowed(ctx, 'candidate.view');
      // A recruiter in a group reads only the people they see (ADR-029 point 11): nobody else is read or returned.
      const asked = seen ? [...people].filter(([personId]) => seen(personId)) : [...people];
      const items = Map.groupBy(
        await storeFor(ctx.tx).excerpts(
          ctx.workspaceId,
          asked.flatMap(([, ids]) => ids),
        ),
        (i) => i.candidateId,
      );
      return new Set(
        asked.flatMap(([personId, ids]) =>
          noRelatedSkills(
            competencies,
            ids.flatMap((id) => items.get(id) ?? []),
          )
            ? [personId]
            : [],
        ),
      );
    },

    // shortcut: no paging; a candidate holds tens of items, not thousands. Page when the evidence profile needs it.
    async listEvidenceForCandidate(ctx: WorkspaceContext, candidateId: string, jobId: string) {
      await authorize(ctx, 'candidate.view', (await candidateJob(ctx, candidateId, jobId)) ?? undefined);
      // SAFETY: the other job's request answers, reference calls and interview notes are not hers (ADR-029 point 11).
      return shown(ctx, await storeFor(ctx.tx).list(ctx.workspaceId, { candidateId }, jobId));
    },

    async citedExcerpts(
      ctx: WorkspaceContext,
      jobId: string,
      refs: readonly { itemId: string; candidateId: string }[],
    ): Promise<CitedExcerpt[]> {
      const first = refs[0];
      if (!first) return [];
      // The job alone decides the answer, so it is asked until one row resolves it (a ranked person may hold no
      // application, after a merge); a job-scoped member without the job is refused.
      let job = await candidateJob(ctx, first.candidateId, jobId);
      for (const ref of refs.slice(1)) {
        if (job) break;
        job = await candidateJob(ctx, ref.candidateId, jobId);
      }
      await authorize(ctx, 'candidate.view', job ?? undefined);
      const items = await shown(
        ctx,
        await storeFor(ctx.tx).list(ctx.workspaceId, { itemIds: refs.map((ref) => ref.itemId) }, jobId),
      );
      // SAFETY: only items linked to this job, and never the candidate's own word: a claim is never quoted.
      return items
        .filter((i) => i.competencies.length > 0 && !i.openContradiction && !isCandidatesWord(i))
        .map(({ id, candidateId, excerpt, excerptSpan, source }) => ({
          itemId: id,
          candidateId,
          excerpt,
          excerptSpan,
          source: { kind: source.kind, label: source.label, url: source.url, checkedAt: source.checkedAt },
        }));
    },

    /** The candidate's sources grouped into origins: near-duplicate sources form one (AIV-P1-071, for AIV-P1-029). */
    async listOriginGroups(ctx: WorkspaceContext, candidateId: string): Promise<string[][]> {
      await access.onCandidate(ctx, 'candidate.view', candidateId);
      const hidden = await access.otherJobSources(ctx, [candidateId]);
      return groupOrigins(
        (await storeFor(ctx.tx).fingerprints(ctx.workspaceId, candidateId)).filter((s) => !hidden.has(s.id)),
      );
    },

    async listDuplicateFlags(ctx: WorkspaceContext, candidateId: string): Promise<DuplicateFlag[]> {
      await access.onCandidate(ctx, 'candidate.view', candidateId);
      const flags = await storeFor(ctx.tx).flags(ctx.workspaceId, candidateId);
      // SAFETY: "Also submitted by another applicant" never tells a recruiter in a group of an applicant they do not
      // see (ADR-029 point 11): such a flag is left to an admin.
      const seen = await access.narrowed(ctx, 'candidate.view');
      if (!seen) return flags;
      const hidden = await access.otherJobSources(
        ctx,
        flags.flatMap((f) => [f.candidateId, f.otherCandidateId]),
      );
      return flags.filter(
        (f) =>
          seen(f.candidateId) && seen(f.otherCandidateId) && !hidden.has(f.sourceId) && !hidden.has(f.otherSourceId),
      );
    },

    async describeSources(ctx: WorkspaceContext, sourceIds: readonly string[]): Promise<SourceDescription[]> {
      // SAFETY: no job named, so a hiring owner or interviewer is refused: the source may be another job's applicant's.
      const seen = await access.narrowed(ctx, 'candidate.view');
      const found = sourceIds.length ? await storeFor(ctx.tx).describe(ctx.workspaceId, sourceIds) : [];
      // SAFETY: a recruiter in a group is told of no source of a candidate they do not see (ADR-029 point 11).
      if (!seen) return found;
      const hidden = await access.otherJobSources(
        ctx,
        found.map((s) => s.candidateId),
      );
      return found.filter((s) => seen(s.candidateId) && !hidden.has(s.id));
    },

    /** A person's reading of a flag. Changes the flag alone: no score, rank, stage or contact (AGENTS.md 1.5). */
    async resolveDuplicateFlag(ctx: WorkspaceContext, flagId: string, resolution: DuplicateResolution): Promise<void> {
      await access.open(ctx, 'candidate.create');
      if (!DUPLICATE_RESOLUTIONS.includes(resolution)) throw new EvidenceError('resolution');
      const before = await storeFor(ctx.tx).resolveFlag(ctx.workspaceId, flagId, {
        resolution,
        resolvedBy: ctx.userId,
        resolvedAt: now(),
      });
      // SAFETY: a recruiter in a group reads a flag only between two applicants they work on (ADR-029 point 11); a
      // flag naming anyone else, or no such flag, is refused alike, and the throw undoes the write above.
      await access.onRecord(ctx, 'candidate.create', before?.candidateId, before?.sourceId);
      await access.onRecord(ctx, 'candidate.create', before?.otherCandidateId, before?.otherSourceId);
      if (!before) throw new EvidenceError('flag_not_found');
      await audit(ctx, {
        action: 'evidence.flag_resolved',
        subject: { type: 'duplicate_flag', id: flagId },
        before: { resolution: before.resolution },
        after: { resolution, sourceId: before.sourceId, otherSourceId: before.otherSourceId },
      });
    },

    /** The demo seed's reset (AIV-P0-031): admins; refuses a workspace holding any evidence not synthetic. */
    async purgeSyntheticEvidence(ctx: WorkspaceContext): Promise<void> {
      await authorize(ctx, 'workspace.settings');
      if (!(await isSyntheticWorkspace(ctx))) throw new EvidenceError('not_synthetic');
      if (!(await storeFor(ctx.tx).deleteSynthetic(ctx.workspaceId))) throw new EvidenceError('not_synthetic');
    },
  };
}
