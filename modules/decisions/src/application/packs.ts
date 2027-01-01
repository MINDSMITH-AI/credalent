import type { Tx } from '@credalent/db';
import { assertJobOpen, type JobStage } from '@credalent/jobs';
import {
  ForbiddenError,
  JOBS_IN_REACH,
  type Action,
  type JobResource,
  type WorkspaceContext,
} from '@credalent/workspaces';
import { z } from 'zod';
import {
  changedFields,
  memberFactsSchema,
  NO_FACTS,
  packNoteSchema,
  type FactField,
  type MemberFacts,
  type MemberFactsInput,
} from '../domain/facts.ts';
import {
  coversMembers,
  NAME_MAX,
  newMembers,
  NOTE_MAX,
  OUTCOMES,
  PackError,
  type Decision,
  type DecisionPack,
  type Hire,
  type PackMember,
  type PackStatus,
} from '../domain/pack.ts';
import type { StoredMemberSummary } from '../domain/summary.ts';

/** The store over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type PackStore = {
  insertPack(pack: DecisionPack): Promise<void>;
  /** With `lock`, holds the pack's row until commit, so adding members and recording decisions cannot interleave. */
  findPack(workspaceId: string, packId: string, lock?: boolean): Promise<DecisionPack | null>;
  setStatus(workspaceId: string, packId: string, status: PackStatus): Promise<void>;
  /** Members are only ever inserted: a snapshot is never rewritten. */
  insertMembers(members: PackMember[]): Promise<void>;
  /** In pack order. */
  listMembers(workspaceId: string, packId: string): Promise<PackMember[]>;
  insertDecisions(decisions: Decision[]): Promise<void>;
  listDecisions(workspaceId: string, packId: string): Promise<Decision[]>;
  /** Replaces a member's `hold`; false, writing nothing, when their decision is not (or no longer) a hold. */
  replaceHold(decision: Decision): Promise<boolean>;
  /** False, writing nothing, when the job already has its hire recorded (one opening per job). */
  insertHire(hire: Hire): Promise<boolean>;
  /** The pack's recorded hires, oldest first. */
  listHires(workspaceId: string, packId: string): Promise<Hire[]>;
  /** Every recorded hire in the workspace, with its job (AIV-P2-154). */
  listHired(workspaceId: string): Promise<{ candidateId: string; jobId: string }[]>;
  /** The job's packs, newest first, each with its members' candidate ids in pack order. */
  listForJobs(workspaceId: string, jobIds: readonly string[]): Promise<(PackSummary & { jobId: string })[]>;
  /**
   * Deletes the workspace's packs with their members, decisions and summaries (AIV-P2-089) through
   * `decisions.purge_synthetic_packs`, which the app role may run but whose deletes it may not make itself. False,
   * deleting nothing, when any pack of the workspace is not synthetic.
   */
  purgeSynthetic(workspaceId: string): Promise<boolean>;
  /** The members' summaries written so far (AIV-P2-011), in no particular order. */
  listSummaries(workspaceId: string, packId: string): Promise<StoredMemberSummary[]>;
  /** Written once per member: a second write for the same member is ignored. */
  insertSummary(summary: StoredMemberSummary): Promise<void>;
  /** The recruiter's note on the pack (AIV-P1-174), or null when none was written or it was cleared. */
  findNote(workspaceId: string, packId: string): Promise<string | null>;
  /** Inserts or replaces the pack's note. */
  saveNote(row: {
    workspaceId: string;
    packId: string;
    note: string | null;
    updatedBy: string;
    updatedAt: Date;
  }): Promise<void>;
  /** What the recruiter knows about each member, for the members with any stored. */
  listFacts(workspaceId: string, packId: string): Promise<StoredFacts[]>;
  /** Inserts or replaces one member's facts. */
  saveFacts(row: {
    workspaceId: string;
    packId: string;
    candidateId: string;
    facts: MemberFacts;
    updatedBy: string;
    updatedAt: Date;
  }): Promise<void>;
};

/** One member's facts as stored: what the recruiter knows and Credalent has not checked (AIV-P1-174). */
export type StoredFacts = MemberFacts & { candidateId: string };

/** A pack as the ranking needs it (AIV-P2-010): which packs the job has and who is in each. */
export type PackSummary = Pick<DecisionPack, 'id' | 'name' | 'status' | 'preparedAt'> & { candidateIds: string[] };

/** The job a pack belongs to, as the context may see it, with the member who owns its hiring decision. */
export type PackJob = JobResource & { hiringOwnerUserId: string | null; stage: JobStage };

export type Ports = {
  storeFor(tx: Tx): PackStore;
  /** Writes `PackReady.v1` to the outbox in `tx`, so it commits only with the pack (AIV-P0-014). */
  publishPackReady(tx: Tx, pack: DecisionPack): Promise<void>;
  /** Writes `PackMembersAdded.v1` to the outbox in `tx` for members added from `position` on (AIV-P2-011). */
  publishMembersAdded(tx: Tx, pack: DecisionPack, position: number, at: Date): Promise<void>;
  /** Writes one `DecisionsRecorded.v1` for the pack to the outbox in `tx`. */
  publishDecisionsRecorded(tx: Tx, pack: DecisionPack, at: Date): Promise<void>;
  /** Writes `DecisionChanged.v1` for a held candidate's final decision (AIV-P1-515) to the outbox in `tx`. */
  publishDecisionChanged(tx: Tx, pack: DecisionPack, candidateId: string, at: Date): Promise<void>;
  /** Writes `HireCompleted.v1` for the hire to the outbox in `tx` (AIV-P2-032). */
  publishHireCompleted(tx: Tx, hire: Hire): Promise<void>;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** Whether the context's workspace is flagged synthetic (the workspaces contract), for the demo seed's reset. */
  isSyntheticWorkspace(ctx: WorkspaceContext): Promise<boolean>;
  /** The job, or null when the context cannot see it (the jobs contract's `getJob`, under RLS). */
  job(ctx: WorkspaceContext, jobId: string): Promise<PackJob | null>;
  /** Of these jobs, those the context may see, each authorised for the action (the jobs contract's `jobsFor`). */
  jobsFor(ctx: WorkspaceContext, action: Action, jobIds: readonly string[]): Promise<ReadonlyMap<string, unknown>>;
  /** The job's approved rubric version and the candidates ranked on it, or null while none is approved. */
  ranking(ctx: WorkspaceContext, jobId: string): Promise<{ rubricVersionId: string; candidateIds: string[] } | null>;
  /** The candidate's latest stored assessment for the job, or null. */
  latestAssessment(
    ctx: WorkspaceContext,
    candidateId: string,
    jobId: string,
  ): Promise<{ id: string; rubricVersionId: string; backedScore: number; upperBound: number } | null>;
  /** Writes `decision.recorded` to the audit log in `ctx.tx`: the last statements before commit (AGENTS.md 3.6). */
  auditDecision(ctx: WorkspaceContext, jobId: string, decision: Decision, previous?: 'hold'): Promise<void>;
  /** Writes `hire.recorded` to the audit log in `ctx.tx`: the last statement before commit (AGENTS.md 3.6). */
  auditHire(ctx: WorkspaceContext, hire: Hire): Promise<void>;
  /** Writes `pack.created` with the reason to the audit log in `ctx.tx`, after the pack's other writes (AGENTS.md 3.6). */
  auditPackCreated(ctx: WorkspaceContext, pack: DecisionPack, reason: string): Promise<void>;
  /** Writes `pack.member_added` for one member, with the reason, to the audit log in `ctx.tx`, after the pack's other writes. */
  auditMemberAdded(ctx: WorkspaceContext, jobId: string, member: PackMember, reason: string): Promise<void>;
  /** Writes `pack.note.updated` (the pack and its job, never the note) to the audit log in `ctx.tx`, last. */
  auditNoteUpdated(ctx: WorkspaceContext, pack: DecisionPack): Promise<void>;
  /** Writes `pack.member.facts.updated` with the changed fields' names, never their values, in `ctx.tx`, last. */
  auditFactsUpdated(ctx: WorkspaceContext, pack: DecisionPack, candidateId: string, fields: FactField[]): Promise<void>;
  newId(): string;
  now(): Date;
};

const memberInput = z.strictObject({ candidateId: z.uuid() });
const membersInput = z.array(memberInput).min(1).max(50);
/** Why the candidates join a pack: audited as the note of each addition (AIV-P1-165, AGENTS.md 1.5: who, when, why). */
const reasonInput = z.string().trim().min(1).max(NOTE_MAX);

/** Validated in the use case, whatever the caller checked (AGENTS.md 3.7). */
export const createPackInputSchema = z.strictObject({
  jobId: z.uuid(),
  name: z.string().trim().min(1).max(NAME_MAX),
  members: membersInput,
  reason: reasonInput,
});
export type CreatePackInput = z.input<typeof createPackInputSchema>;
export type MemberInput = z.input<typeof memberInput>;

export const recordDecisionsInputSchema = z.strictObject({
  packId: z.uuid(),
  decisions: z
    .array(
      z.strictObject({
        candidateId: z.uuid(),
        decision: z.enum(OUTCOMES),
        note: z.string().trim().min(1).max(NOTE_MAX),
      }),
    )
    .min(1)
    .max(50),
});
export type RecordDecisionsInput = z.input<typeof recordDecisionsInputSchema>;

export const decideHoldInputSchema = z.strictObject({
  packId: z.uuid(),
  candidateId: z.uuid(),
  decision: z.enum(OUTCOMES).exclude(['hold']),
  reason: reasonInput,
});
export type DecideHoldInput = z.input<typeof decideHoldInputSchema>;

export const recordHireInputSchema = z.strictObject({ packId: z.uuid(), candidateId: z.uuid(), reason: reasonInput });
export type RecordHireInput = z.input<typeof recordHireInputSchema>;

/**
 * A pack with its members in order, the decisions recorded on it (none until it is `decided`), and the members'
 * summaries written so far (AIV-P2-011): a member with none is still being prepared.
 */
export type PackView = DecisionPack & {
  members: PackMember[];
  decisions: Decision[];
  /** The hires recorded on the pack's members (AIV-P2-032), oldest first. */
  hires: Hire[];
  summaries: StoredMemberSummary[];
  /** Whether the reader may record the pack's decisions (`decision.record`), so the page shows the controls read-only otherwise. */
  mayDecide: boolean;
  /** The recruiter's note for the hiring owner (AIV-P1-174), or null. */
  note: string | null;
  /** What the recruiter knows about each member who has any stored (AIV-P1-174). */
  facts: StoredFacts[];
  /** Whether the reader may write the note and the facts (`pack.prepare` on the job), so the page offers the forms. */
  mayPrepare: boolean;
};

export function packUseCases(ports: Ports) {
  const { storeFor, authorize, now } = ports;

  /** The stored pack and its job when the context may see the job; the job comes from the pack, never the request. */
  async function visible(ctx: WorkspaceContext, packId: string, lock = false) {
    const pack = await storeFor(ctx.tx).findPack(ctx.workspaceId, packId, lock);
    const job = pack && (await ports.job(ctx, pack.jobId));
    return pack && job ? { pack, job } : null;
  }

  /** The pack, locked until commit, when the context may see it and prepare packs on its job (`pack.prepare`). */
  async function preparing(ctx: WorkspaceContext, packId: string) {
    const found = z.uuid().safeParse(packId).success ? await visible(ctx, packId, true) : null;
    if (!found) throw new PackError('pack_not_found');
    await authorize(ctx, 'pack.prepare', found.job);
    return found;
  }

  /** Each job's packs, newest first. The caller has authorised every job. */
  async function packsOf(ctx: WorkspaceContext, jobIds: readonly string[]) {
    const byJob = new Map<string, PackSummary[]>(jobIds.map((id) => [id, []]));
    for (const { jobId, ...pack } of await storeFor(ctx.tx).listForJobs(ctx.workspaceId, jobIds))
      byJob.get(jobId)?.push(pack);
    return byJob;
  }

  /** Stores a decided member's hire and its event; the caller audits it last. */
  async function storeHire(ctx: WorkspaceContext, pack: DecisionPack, { candidateId, decidedAt, note }: Decision) {
    const hire: Hire = {
      workspaceId: ctx.workspaceId,
      packId: pack.id,
      jobId: pack.jobId,
      candidateId,
      recordedBy: ctx.userId,
      recordedAt: decidedAt,
      note,
    };
    if (!(await storeFor(ctx.tx).insertHire(hire))) throw new PackError('hire_recorded');
    await ports.publishHireCompleted(ctx.tx, hire);
    return hire;
  }

  /** A member per candidate, each with the scores of their latest assessment on the pack's rubric version, read now. */
  async function snapshot(
    ctx: WorkspaceContext,
    pack: Pick<DecisionPack, 'id' | 'jobId' | 'rubricVersionId'>,
    ranked: readonly string[],
    adding: readonly z.output<typeof memberInput>[],
    from: number,
    addedAt: Date,
  ): Promise<PackMember[]> {
    const members: PackMember[] = [];
    for (const [i, { candidateId }] of adding.entries()) {
      // Ranked: assessed on the approved version and still applying to this job (a merged person is not).
      const latest = ranked.includes(candidateId) && (await ports.latestAssessment(ctx, candidateId, pack.jobId));
      if (!latest || latest.rubricVersionId !== pack.rubricVersionId) throw new PackError('candidate_not_assessed');
      members.push({
        workspaceId: ctx.workspaceId,
        packId: pack.id,
        candidateId,
        assessmentId: latest.id,
        backedScore: latest.backedScore,
        upperBound: latest.upperBound,
        position: from + i,
        addedBy: ctx.userId,
        addedAt,
      });
    }
    return members;
  }

  return {
    async createPack(ctx: WorkspaceContext, raw: CreatePackInput): Promise<{ packId: string }> {
      const input = createPackInputSchema.parse(raw);
      const job = await ports.job(ctx, input.jobId);
      if (!job) throw new PackError('job_not_found');
      await authorize(ctx, 'pack.prepare', job);
      assertJobOpen(job);
      const ranking = await ports.ranking(ctx, job.jobId);
      if (!ranking) throw new PackError('rubric_not_approved');
      const pack: DecisionPack = {
        id: ports.newId(),
        workspaceId: ctx.workspaceId,
        jobId: job.jobId,
        rubricVersionId: ranking.rubricVersionId,
        name: input.name,
        preparedBy: ctx.userId,
        preparedAt: now(),
        status: 'ready',
        // From the workspace, never the caller: the demo seed's reset purges only synthetic packs (AIV-P2-089).
        synthetic: await ports.isSyntheticWorkspace(ctx),
      };
      const members = await snapshot(
        ctx,
        pack,
        ranking.candidateIds,
        newMembers([], input.members),
        0,
        pack.preparedAt,
      );
      const store = storeFor(ctx.tx);
      await store.insertPack(pack);
      await store.insertMembers(members);
      await ports.publishPackReady(ctx.tx, pack);
      await ports.auditPackCreated(ctx, pack, input.reason);
      for (const member of members) await ports.auditMemberAdded(ctx, pack.jobId, member, input.reason);
      return { packId: pack.id };
    },

    /** The demo seed's reset (AIV-P2-089): admins; refuses, deleting nothing, a workspace that is not synthetic. */
    async purgeSyntheticPacks(ctx: WorkspaceContext): Promise<void> {
      await authorize(ctx, 'workspace.settings');
      if (!(await ports.isSyntheticWorkspace(ctx))) throw new PackError('not_synthetic');
      if (!(await storeFor(ctx.tx).purgeSynthetic(ctx.workspaceId))) throw new PackError('not_synthetic');
    },

    async addMembers(
      ctx: WorkspaceContext,
      packId: string,
      raw: MemberInput[],
      rawReason: string,
    ): Promise<{ added: number }> {
      const adding = membersInput.parse(raw);
      const reason = reasonInput.parse(rawReason);
      const found = z.uuid().safeParse(packId).success ? await visible(ctx, packId, true) : null;
      if (!found) throw new PackError('pack_not_found');
      const { pack, job } = found;
      await authorize(ctx, 'pack.prepare', job);
      assertJobOpen(job);
      if (pack.status === 'decided') throw new PackError('pack_decided');
      const store = storeFor(ctx.tx);
      const inPack = await store.listMembers(ctx.workspaceId, pack.id);
      const fresh = newMembers(
        inPack.map((m) => m.candidateId),
        adding,
      );
      if (fresh.length === 0) return { added: 0 };
      // A pack is on one rubric version: once the job's approved version moves on, nobody ranked on it can join.
      const ranking = await ports.ranking(ctx, job.jobId);
      const ranked = ranking?.rubricVersionId === pack.rubricVersionId ? ranking.candidateIds : [];
      const addedAt = now();
      const members = await snapshot(ctx, pack, ranked, fresh, inPack.length, addedAt);
      await store.insertMembers(members);
      await ports.publishMembersAdded(ctx.tx, pack, inPack.length, addedAt);
      for (const member of members) await ports.auditMemberAdded(ctx, pack.jobId, member, reason);
      return { added: fresh.length };
    },

    async listHiredCandidateIds(ctx: WorkspaceContext, jobId?: string): Promise<string[]> {
      if (jobId !== undefined) {
        const job = await ports.job(ctx, jobId);
        if (!job) return [];
        await authorize(ctx, 'candidate.view', job);
        return (await storeFor(ctx.tx).listHired(ctx.workspaceId))
          .filter((h) => h.jobId === job.jobId)
          .map((h) => h.candidateId);
      }
      // No job named: admins and recruiters only, as the people list it narrows.
      await authorize(ctx, 'candidate.view', JOBS_IN_REACH);
      const hired = await storeFor(ctx.tx).listHired(ctx.workspaceId);
      // A recruiter in a group hears of a hire only on a job they see (ADR-029 point 11).
      // SAFETY: mutation check: kept every hire -> group-people.test.ts "hired" failed (another group's hire was listed)
      const seen = ctx.reach && (await ports.jobsFor(ctx, 'candidate.view', [...new Set(hired.map((h) => h.jobId))]));
      return [...new Set(hired.filter((h) => !seen || seen.has(h.jobId)).map((h) => h.candidateId))];
    },

    async listHiresForJobs(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, string>> {
      // Every list page asks, and few jobs have a hire: access is checked for those alone.
      const asked = new Set(jobIds.map((id) => id.toLowerCase()));
      if (asked.size === 0) return new Map();
      const hired = (await storeFor(ctx.tx).listHired(ctx.workspaceId)).filter((h) => asked.has(h.jobId));
      if (hired.length === 0) return new Map();
      // SAFETY: only a hire on a job the context may see the candidates of is returned (AGENTS.md 1.3).
      // The second layer is the database's hire_job_scope policy (group-people.test.ts "hired, by job").
      // SAFETY: mutation check: returned every hire asked for -> packs.test.ts "only on jobs the member sees" failed
      const seen = await ports.jobsFor(
        ctx,
        'candidate.view',
        hired.map((h) => h.jobId),
      );
      return new Map(hired.flatMap((h) => (seen.has(h.jobId) ? [[h.jobId, h.candidateId] as const] : [])));
    },

    async listPacks(ctx: WorkspaceContext, jobId: string): Promise<PackSummary[]> {
      const job = z.uuid().safeParse(jobId).success ? await ports.job(ctx, jobId) : null;
      if (!job) throw new PackError('job_not_found');
      await authorize(ctx, 'pack.view', job);
      return (await packsOf(ctx, [job.jobId])).get(job.jobId) ?? [];
    },

    async listPacksForJobs(ctx: WorkspaceContext, jobIds: readonly string[]): Promise<Map<string, PackSummary[]>> {
      // As listWorkspacePacks: an interviewer is refused even with no visible job to check.
      if (ctx.role === 'interviewer') throw new ForbiddenError();
      // SAFETY: only the jobs the context may see are read, never every job asked (AGENTS.md 1.3).
      return packsOf(ctx, [...(await ports.jobsFor(ctx, 'pack.view', jobIds)).keys()]);
    },

    async getPack(ctx: WorkspaceContext, packId: string): Promise<PackView | null> {
      const found = z.uuid().safeParse(packId).success ? await visible(ctx, packId) : null;
      if (!found) return null;
      await authorize(ctx, 'pack.view', found.job);
      const store = storeFor(ctx.tx);
      return {
        ...found.pack,
        members: await store.listMembers(ctx.workspaceId, packId),
        decisions: await store.listDecisions(ctx.workspaceId, packId),
        hires: await store.listHires(ctx.workspaceId, packId),
        summaries: await store.listSummaries(ctx.workspaceId, packId),
        mayDecide: await authorize(ctx, 'decision.record', found.job).then(
          () => true,
          (error: unknown) => (error instanceof ForbiddenError ? false : Promise.reject(error)),
        ),
        note: await store.findNote(ctx.workspaceId, packId),
        facts: await store.listFacts(ctx.workspaceId, packId),
        mayPrepare: await authorize(ctx, 'pack.prepare', found.job).then(
          () => true,
          (error: unknown) => (error instanceof ForbiddenError ? false : Promise.reject(error)),
        ),
      };
    },

    /** The note for the hiring owner (AIV-P1-174); null or empty clears it. Unchanged, nothing is written or audited. */
    async setPackNote(ctx: WorkspaceContext, packId: string, raw: string | null): Promise<void> {
      const note = packNoteSchema.parse(raw);
      const { pack } = await preparing(ctx, packId);
      const store = storeFor(ctx.tx);
      if ((await store.findNote(ctx.workspaceId, pack.id)) === note) return;
      await store.saveNote({
        workspaceId: ctx.workspaceId,
        packId: pack.id,
        note,
        updatedBy: ctx.userId,
        updatedAt: now(),
      });
      await ports.auditNoteUpdated(ctx, pack);
    },

    /** One member's facts (AIV-P1-174), replacing what was stored. Unchanged, nothing is written or audited. */
    async setMemberFacts(
      ctx: WorkspaceContext,
      packId: string,
      candidateId: string,
      raw: MemberFactsInput,
    ): Promise<void> {
      const facts = memberFactsSchema.parse(raw);
      const { pack } = await preparing(ctx, packId);
      const store = storeFor(ctx.tx);
      if (!(await store.listMembers(ctx.workspaceId, pack.id)).some((m) => m.candidateId === candidateId))
        throw new PackError('not_a_member');
      const before = (await store.listFacts(ctx.workspaceId, pack.id)).find((f) => f.candidateId === candidateId);
      const fields = changedFields(before ?? NO_FACTS, facts);
      if (fields.length === 0) return;
      await store.saveFacts({
        workspaceId: ctx.workspaceId,
        packId: pack.id,
        candidateId,
        facts,
        updatedBy: ctx.userId,
        updatedAt: now(),
      });
      await ports.auditFactsUpdated(ctx, pack, candidateId, fields);
    },

    /**
     * Stores the decisions and one event, and with `hire` the hire too (AIV-P1-785), whose `hire.recorded` is that
     * person's one audit entry. It moves no stage and contacts nobody (AGENTS.md 1.5).
     */
    async recordDecisions(ctx: WorkspaceContext, raw: RecordDecisionsInput): Promise<{ decidedAt: Date }> {
      const input = recordDecisionsInputSchema.parse(raw);
      const found = await visible(ctx, input.packId, true);
      if (!found) throw new PackError('pack_not_found');
      const { pack, job } = found;
      // SAFETY: admins and recruiters alone record; every hiring owner and interviewer is refused (AIV-P1-217).
      await authorize(ctx, 'decision.record', job);
      if (pack.status !== 'ready') throw new PackError(pack.status === 'decided' ? 'pack_decided' : 'pack_not_ready');
      const store = storeFor(ctx.tx);
      const members = (await store.listMembers(ctx.workspaceId, pack.id)).map((m) => m.candidateId);
      const decided = input.decisions.map((d) => d.candidateId);
      if (!coversMembers(members, decided)) throw new PackError('decisions_incomplete');
      const decidedAt = now();
      const decisions: Decision[] = input.decisions.map((d) => ({
        workspaceId: ctx.workspaceId,
        packId: pack.id,
        candidateId: d.candidateId,
        decision: d.decision === 'hire' ? 'advance' : d.decision,
        decidedBy: ctx.userId,
        decidedAt,
        note: d.note,
      }));
      const hired = new Set(input.decisions.filter((d) => d.decision === 'hire').map((d) => d.candidateId));
      await store.insertDecisions(decisions);
      await store.setStatus(ctx.workspaceId, pack.id, 'decided');
      await ports.publishDecisionsRecorded(ctx.tx, pack, decidedAt);
      const hires: Hire[] = [];
      for (const d of decisions) if (hired.has(d.candidateId)) hires.push(await storeHire(ctx, pack, d));
      for (const d of decisions) if (!hired.has(d.candidateId)) await ports.auditDecision(ctx, job.jobId, d);
      for (const hire of hires) await ports.auditHire(ctx, hire);
      return { decidedAt };
    },

    /** A held candidate's final decision, the only one that changes. It moves no stage and contacts nobody. */
    async decideHold(ctx: WorkspaceContext, raw: DecideHoldInput): Promise<{ decidedAt: Date }> {
      const input = decideHoldInputSchema.parse(raw);
      const found = await visible(ctx, input.packId, true);
      if (!found) throw new PackError('pack_not_found');
      const { pack, job } = found;
      // SAFETY: admins and recruiters alone, as for recording the decisions (AIV-P1-217).
      await authorize(ctx, 'decision.record', job);
      if (pack.status !== 'decided') throw new PackError('pack_not_ready');
      const decision: Decision = {
        workspaceId: ctx.workspaceId,
        packId: pack.id,
        candidateId: input.candidateId,
        decision: input.decision === 'hire' ? 'advance' : input.decision,
        decidedBy: ctx.userId,
        decidedAt: now(),
        note: input.reason,
      };
      if (!(await storeFor(ctx.tx).replaceHold(decision))) throw new PackError('not_held');
      await ports.publishDecisionChanged(ctx.tx, pack, decision.candidateId, decision.decidedAt);
      if (input.decision === 'hire') await ports.auditHire(ctx, await storeHire(ctx, pack, decision));
      else await ports.auditDecision(ctx, job.jobId, decision, 'hold');
      return { decidedAt: decision.decidedAt };
    },

    async recordHire(ctx: WorkspaceContext, raw: RecordHireInput): Promise<{ recordedAt: Date }> {
      const input = recordHireInputSchema.parse(raw);
      const found = await visible(ctx, input.packId, true);
      if (!found) throw new PackError('pack_not_found');
      const { pack, job } = found;
      // SAFETY: admins and recruiters alone record a hire, as they record the decisions (AIV-P1-217).
      await authorize(ctx, 'decision.record', job);
      if (pack.status !== 'decided') throw new PackError('pack_not_ready');
      const decided = (await storeFor(ctx.tx).listDecisions(ctx.workspaceId, pack.id)).find(
        (d) => d.candidateId === input.candidateId,
      );
      if (decided?.decision !== 'advance') throw new PackError('not_advanced');
      const hire = await storeHire(ctx, pack, { ...decided, decidedAt: now(), note: input.reason });
      await ports.auditHire(ctx, hire);
      return { recordedAt: hire.recordedAt };
    },
  };
}
