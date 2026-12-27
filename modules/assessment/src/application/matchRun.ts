// "Check every eligible candidate against a job" (AIV-P2-021). No model here: each person goes through the evidence
// mapping and assessForJob, as an applicant does, so there is one scoring path.
import type { Tx } from '@credalent/db';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import type { JobsContract } from '@credalent/jobs';
import type { Eligibility } from '../domain/matching.ts';
import {
  BATCH_SIZE,
  isChecked,
  matchStates,
  STALLED_AFTER_MS,
  type MatchCheck,
  type StopReason,
} from '../domain/matchRun.ts';
import { rank, type AssessmentStore, type RankingRow } from './assessment.ts';

export type MatchRun = {
  id: string;
  workspaceId: string;
  jobId: string;
  rubricVersionId: string;
  startedBy: string;
  startedAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
  stopped: StopReason | null;
};

export type MatchStore = {
  latestRun(workspaceId: string, jobId: string): Promise<MatchRun | null>;
  /** Locked until commit, so two people of one batch finishing at once cannot both leave the next batch to the other. */
  lockRun(workspaceId: string, runId: string): Promise<MatchRun | null>;
  /** False when the job already has an unfinished run. */
  insertRun(run: MatchRun): Promise<boolean>;
  touchRun(workspaceId: string, runId: string, at: Date): Promise<void>;
  finishRun(workspaceId: string, runId: string, at: Date, stopped: StopReason | null): Promise<void>;
  checks(workspaceId: string, jobId: string): Promise<MatchCheck[]>;
  check(workspaceId: string, jobId: string, candidateId: string): Promise<MatchCheck | null>;
  /** One row per job and person: a later run takes it over. */
  putChecks(rows: (MatchCheck & { workspaceId: string })[]): Promise<void>;
  setCheck(
    workspaceId: string,
    jobId: string,
    candidateId: string,
    patch: Partial<Pick<MatchCheck, 'state' | 'signature'>> & { updatedAt: Date },
  ): Promise<void>;
  deleteCheck(workspaceId: string, jobId: string, candidateId: string): Promise<void>;
  waiting(workspaceId: string, runId: string, limit: number): Promise<MatchCheck[]>;
  hasQueued(workspaceId: string, runId: string): Promise<boolean>;
  /** Everyone a run has listed for each job. */
  matched(workspaceId: string, jobIds: readonly string[]): Promise<Map<string, Set<string>>>;
  jobsCheckedSince(workspaceId: string, candidateId: string, since: Date): Promise<string[]>;
};

/** What a run asks of the evidence module (`createMatchEvidence`), in the caller's workspace transaction. */
export type MatchEvidence = {
  /** A value per person that changes with their evidence; nobody with nothing readable. */
  signatures(tx: Tx, workspaceId: string, candidateIds: readonly string[]): Promise<Map<string, string>>;
  /** Queues the reads kept while the person was held (AIV-P2-160); their applications stay held. */
  release(tx: Tx, workspaceId: string, candidateId: string): Promise<void>;
  /** Maps a person who has no application on the job; answered by EvidenceMapped.v1 or EvidenceMappingFailed.v1. */
  requestMapping(
    tx: Tx,
    workspaceId: string,
    input: { candidateId: string; jobId: string; runId: string },
  ): Promise<void>;
};

export type RunPorts = {
  matchStoreFor: (tx: Tx) => MatchStore;
  evidence: MatchEvidence;
  approvedRubric: (tx: Tx, workspaceId: string, jobId: string) => Promise<{ id: string } | null>;
  jobOpen: (tx: Tx, workspaceId: string, jobId: string) => Promise<boolean>;
  /** Everyone with an application on each job, held ones included (intake's `candidatesForJobs`). */
  candidatesForJobs: (
    tx: Tx,
    workspaceId: string,
    jobIds: readonly string[],
  ) => Promise<Map<string, ReadonlySet<string>>>;
  now: () => Date;
};

/** Unfinished and heard from lately: a run whose messages were lost is not shown, or kept, as going on. */
const isRunning = (run: MatchRun, now: Date) =>
  !run.finishedAt && now.getTime() - run.updatedAt.getTime() < STALLED_AFTER_MS;

const sameUtcDay = (a: Date, b: Date) => a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10);

/** Queues the run's next batch, or finishes it. The caller holds the run's lock or has just inserted it. */
async function advance(ports: RunPorts, tx: Tx, run: MatchRun): Promise<void> {
  const { workspaceId, jobId, id } = run;
  const store = ports.matchStoreFor(tx);
  const approved = await ports.approvedRubric(tx, workspaceId, jobId);
  if (approved?.id !== run.rubricVersionId || !(await ports.jobOpen(tx, workspaceId, jobId)))
    return store.finishRun(workspaceId, id, ports.now(), 'changed');
  for (;;) {
    // shortcut: someone hired, archived or withdrawn after the start is still checked in that run; filter here if
    // pilot runs last long enough for it to happen.
    const batch = await store.waiting(workspaceId, id, BATCH_SIZE);
    if (batch.length === 0) return store.finishRun(workspaceId, id, ports.now(), null);
    const applicants = (await ports.candidatesForJobs(tx, workspaceId, [jobId])).values().next().value;
    let queued = 0;
    for (const { candidateId } of batch) {
      // Added to the job since: theirs is the applicant's path now.
      if (applicants?.has(candidateId)) {
        await store.deleteCheck(workspaceId, jobId, candidateId);
        continue;
      }
      await ports.evidence.release(tx, workspaceId, candidateId);
      await store.setCheck(workspaceId, jobId, candidateId, { state: 'queued', updatedAt: ports.now() });
      await ports.evidence.requestMapping(tx, workspaceId, { candidateId, jobId, runId: id });
      queued += 1;
    }
    if (queued) return store.touchRun(workspaceId, id, ports.now());
  }
}

/**
 * One person's mapping ended, as the system: recorded, and the next batch queued once nobody of this one is left. A
 * spent budget stops the run and leaves the person to check. Anyone no run is waiting for changes nothing.
 */
export async function settleMatch(
  ports: RunPorts,
  tx: Tx,
  workspaceId: string,
  input: {
    jobId: string;
    candidateId: string;
    outcome: 'checked' | 'failed' | 'budget';
    /** What the mapping began from; none when there was nothing to read. */
    signature?: string | undefined;
  },
): Promise<void> {
  const store = ports.matchStoreFor(tx);
  const { jobId, candidateId, outcome } = input;
  const found = await store.check(workspaceId, jobId, candidateId);
  // Erased since they were queued: their row is gone, and the run must still go on without them.
  const runId = found ? found.state === 'queued' && found.runId : (await store.latestRun(workspaceId, jobId))?.id;
  if (!runId) return;
  const run = await store.lockRun(workspaceId, runId);
  if (found)
    await store.setCheck(workspaceId, jobId, candidateId, {
      state: outcome === 'budget' ? 'waiting' : outcome,
      signature: input.signature ?? null,
      updatedAt: ports.now(),
    });
  if (!run || run.finishedAt) return;
  if (outcome === 'budget') return store.finishRun(workspaceId, run.id, ports.now(), 'budget');
  // With no row it may be an applicant's own mapping: it must not keep a silent run looking alive.
  if (await store.hasQueued(workspaceId, run.id))
    return found ? store.touchRun(workspaceId, run.id, ports.now()) : undefined;
  await advance(ports, tx, run);
}

export class MatchError extends Error {
  override name = 'MatchError';
  readonly code: 'no_approved_guide' | 'job_closed';
  constructor(code: 'no_approved_guide' | 'job_closed') {
    super(code);
    this.code = code;
  }
}

export type MatchView = {
  /** The newest run, or null before the first. `active` while batches are still being checked. */
  run: { id: string; active: boolean; stopped: StopReason | null } | null;
  eligible: number;
  checked: number;
  notChecked: Record<'waiting' | 'budget_used_up' | 'could_not_read', number>;
  people: (Eligibility['eligible'][number] & { state: ReturnType<typeof matchStates>[number]['state'] })[];
  leftOut: Eligibility['leftOut'];
  /** Ranked by backed score, of eligible people with a result on the approved guide. Never the job's ranking. */
  results: RankingRow[];
};

export type MatchRunPorts = RunPorts & {
  authorize: WorkspacesContract['authorize'];
  jobs: Pick<JobsContract, 'jobsFor' | 'listJobs'>;
  eligible: (ctx: WorkspaceContext, jobId: string) => Promise<Eligibility>;
  storeFor: (tx: Tx) => Pick<AssessmentStore, 'listForJob' | 'interviewChangesForJobs'>;
  auditStart: (ctx: WorkspaceContext, jobId: string, after: Record<string, string | number>) => Promise<void>;
  newId: () => string;
};

export function matchRunUseCases(ports: MatchRunPorts) {
  /** The open job and its approved guide, and who is eligible with their evidence now. Admins and recruiters. */
  const matching = async (ctx: WorkspaceContext, requested: string) => {
    // SAFETY: no job named on purpose: a job-scoped role is refused before anything is read (AGENTS.md 1.3).
    // SAFETY: mutation check: removed this authorize -> matchRun.test.ts "refuses before reading anything" failed
    if (!ctx.reach) await ports.authorize(ctx, 'candidate.create');
    const [found] = await ports.jobs.jobsFor(ctx, 'job.view', [requested]);
    if (!found) throw new ForbiddenError();
    const [jobId, { approvedVersionId: versionId, clientId }] = found;
    // A recruiter in a group checks people against a job they work on (ADR-029 point 11).
    // SAFETY: mutation check: removed this authorize -> group-people.test.ts "match run" failed (a job she only looks at answered no_approved_guide, not 403)
    if (ctx.reach) await ports.authorize(ctx, 'candidate.create', { jobId, clientId });
    if (!versionId) throw new MatchError('no_approved_guide');
    const { eligible, leftOut } = await ports.eligible(ctx, jobId);
    const signatures = await ports.evidence.signatures(
      ctx.tx,
      ctx.workspaceId,
      eligible.map((p) => p.candidateId),
    );
    const checks = new Map(
      (await ports.matchStoreFor(ctx.tx).checks(ctx.workspaceId, jobId)).map((c) => [c.candidateId, c]),
    );
    return { jobId, versionId, eligible, leftOut, signatures, checks };
  };
  return {
    async startMatchRun(ctx: WorkspaceContext, requested: string): Promise<{ runId: string; started: boolean }> {
      const { jobId, versionId, eligible, signatures, checks } = await matching(ctx, requested);
      const job = (await ports.jobs.listJobs(ctx)).find((j) => j.id === jobId);
      if (!job || job.stage === 'closed') throw new MatchError('job_closed');
      const store = ports.matchStoreFor(ctx.tx);
      const at = ports.now();
      const latest = await store.latestRun(ctx.workspaceId, jobId);
      if (latest && !latest.finishedAt) {
        if (latest.rubricVersionId === versionId && isRunning(latest, at)) return { runId: latest.id, started: false };
        await store.finishRun(ctx.workspaceId, latest.id, at, 'changed');
      }
      const run: MatchRun = {
        id: ports.newId(),
        workspaceId: ctx.workspaceId,
        jobId,
        rubricVersionId: versionId,
        startedBy: ctx.userId,
        startedAt: at,
        updatedAt: at,
        finishedAt: null,
        stopped: null,
      };
      if (!(await store.insertRun(run))) {
        // Started by someone else a moment ago.
        const other = await store.latestRun(ctx.workspaceId, jobId);
        if (!other) throw new Error('A match run was refused and none is there.');
        return { runId: other.id, started: false };
      }
      const due = eligible.filter(
        (p) => !isChecked(checks.get(p.candidateId), versionId, signatures.get(p.candidateId)),
      );
      await store.putChecks(
        due.map((p) => ({
          workspaceId: ctx.workspaceId,
          jobId,
          candidateId: p.candidateId,
          runId: run.id,
          rubricVersionId: versionId,
          state: 'waiting',
          signature: null,
          updatedAt: at,
        })),
      );
      await advance(ports, ctx.tx, run);
      await ports.auditStart(ctx, jobId, { runId: run.id, eligible: eligible.length, due: due.length });
      return { runId: run.id, started: true };
    },

    async getMatch(ctx: WorkspaceContext, requested: string): Promise<MatchView> {
      const { jobId, versionId, eligible, leftOut, signatures, checks } = await matching(ctx, requested);
      const run = await ports.matchStoreFor(ctx.tx).latestRun(ctx.workspaceId, jobId);
      const ids = eligible.map((p) => p.candidateId);
      const now = ports.now();
      // The budget is a day's: once that day is over, those left are simply waiting.
      const stopped = run?.stopped === 'budget' && !sameUtcDay(run.updatedAt, now) ? null : (run?.stopped ?? null);
      const states = matchStates(ids, checks, versionId, signatures, stopped);
      const notChecked = { waiting: 0, budget_used_up: 0, could_not_read: 0 };
      for (const { state } of states) if (state !== 'checked') notChecked[state] += 1;
      const stateOf = new Map(states.map((s) => [s.candidateId, s.state]));
      const store = ports.storeFor(ctx.tx);
      const results = (await store.listForJob(ctx.workspaceId, jobId)).filter((r) => stateOf.has(r.candidateId));
      return {
        run: run && { id: run.id, active: isRunning(run, now), stopped },
        eligible: eligible.length,
        checked: states.length - notChecked.waiting - notChecked.budget_used_up - notChecked.could_not_read,
        notChecked,
        people: eligible.map((p) => ({ ...p, state: stateOf.get(p.candidateId) ?? 'waiting' })),
        leftOut,
        results: rank(results, versionId, await store.interviewChangesForJobs(ctx.workspaceId, [jobId])),
      };
    },
  };
}
