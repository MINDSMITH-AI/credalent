// Calibrate (AIV-P2-070): the recruiter and the hiring owner check six candidates against their own judgement. A view
// writes one row and its audit entry and nothing else: no score, rank or stage changes, and nothing that scores or
// ranks reads it (architecture rule `calibration-not-ranking`). The reason stays in the database (AGENTS.md 1.2).
import type { Tx } from '@credalent/db';
import { ForbiddenError, type Action, type WorkspaceContext } from '@credalent/workspaces';
import {
  agreement,
  chooseSix,
  viewInput,
  type MovedTogether,
  type Origin,
  type PersonAgreement,
  type RecordedView,
  type View,
  type ViewInput,
} from '../domain/calibration.ts';
import type { JobRanking, Ports, RankingRow } from './assessment.ts';

export type Calibration = { id: string; jobId: string; rubricVersionId: string; candidateIds: string[] };

/** The calibration store over a workspace-scoped transaction. Every method filters by `workspaceId`. */
export type CalibrationStore = {
  forVersion(workspaceId: string, jobId: string, rubricVersionId: string): Promise<Calibration | null>;
  byId(workspaceId: string, id: string): Promise<Calibration | null>;
  /** Inserts the calibration unless the job already has one on that rubric version. */
  insert(row: Calibration & { workspaceId: string; startedBy: string; startedAt: Date }): Promise<void>;
  /** The calibration's views, oldest first. */
  views(workspaceId: string, calibrationId: string): Promise<RecordedView[]>;
  /** Inserts the person's view of the candidate, or replaces their earlier one. */
  upsertView(row: RecordedView & { workspaceId: string; calibrationId: string; recordedAt: Date }): Promise<void>;
};

/**
 * A job's calibration on its approved rubric version: `awaiting_rubric` until one is approved, `not_started` until
 * someone starts it, then the six (`candidateIds`, in rank order when it started), their ranking rows now (rank, backed
 * score, "up to" and the one-line reason's citation; a candidate no longer ranked has none), every view with its
 * reason and origin, "{agreed} of {candidateIds.length}" and the AI-drafted count per person, and the candidates two people moved the same way.
 */
export type CalibrationSummary =
  | { status: 'awaiting_rubric' }
  | { status: 'not_started'; rubricVersionId: string }
  | {
      status: 'started';
      calibrationId: string;
      rubricVersionId: string;
      candidateIds: string[];
      rows: RankingRow[];
      views: RecordedView[];
      people: PersonAgreement[];
      movedTogether: MovedTogether[];
    };

export type CalibrationPorts = Pick<Ports, 'authorize' | 'rankingJob' | 'newId' | 'now'> & {
  listRanking(ctx: WorkspaceContext, jobId: string): Promise<JobRanking>;
  calibrationFor(tx: Tx): CalibrationStore;
  /** Writes `calibration.view_recorded` in `ctx.tx`: the last statement before commit (AGENTS.md 3.6). Never the reason. */
  auditView(
    ctx: WorkspaceContext,
    candidateId: string,
    after: { calibrationId: string; jobId: string; view: View; origin: Origin },
  ): Promise<void>;
};

export function calibrationUseCases(ports: CalibrationPorts) {
  const { authorize, rankingJob, listRanking, calibrationFor } = ports;

  /** The job once `action` is authorised on it; a job outside the context's scope is refused, as if it did not exist. */
  const onJob = async (ctx: WorkspaceContext, jobId: string, action: Action) => {
    const job = await rankingJob(ctx, jobId);
    if (!job) throw new ForbiddenError();
    await authorize(ctx, action, job.resource);
    return job;
  };

  const summary = async (ctx: WorkspaceContext, jobId: string): Promise<CalibrationSummary> => {
    const { approvedVersionId } = await onJob(ctx, jobId, 'calibration.view');
    if (!approvedVersionId) return { status: 'awaiting_rubric' };
    const store = calibrationFor(ctx.tx);
    const found = await store.forVersion(ctx.workspaceId, jobId, approvedVersionId);
    if (!found) return { status: 'not_started', rubricVersionId: approvedVersionId };
    const ranking = await listRanking(ctx, jobId);
    const views = await store.views(ctx.workspaceId, found.id);
    return {
      status: 'started',
      calibrationId: found.id,
      rubricVersionId: approvedVersionId,
      candidateIds: found.candidateIds,
      rows: ranking.status === 'ranked' ? ranking.rows.filter((r) => found.candidateIds.includes(r.candidateId)) : [],
      views,
      ...agreement(found.candidateIds, views),
    };
  };

  return {
    /**
     * Starts the job's calibration on its approved rubric version, fixing the six (`chooseSix` over the scored rows of
     * the ranking), or returns the one already started. Stores nothing while no rubric version is approved or nobody is
     * scored. `calibration.record` on the job.
     */
    async startCalibration(ctx: WorkspaceContext, jobId: string): Promise<CalibrationSummary> {
      const { approvedVersionId } = await onJob(ctx, jobId, 'calibration.record');
      if (!approvedVersionId) return { status: 'awaiting_rubric' };
      const store = calibrationFor(ctx.tx);
      if (!(await store.forVersion(ctx.workspaceId, jobId, approvedVersionId))) {
        const ranking = await listRanking(ctx, jobId);
        // A result citing nothing has no score to check against anyone's judgement (AIV-P1-325).
        const candidateIds = ranking.status === 'ranked' ? chooseSix(ranking.rows.filter((r) => !r.notYetScored)) : [];
        if (candidateIds.length === 0) return { status: 'not_started', rubricVersionId: approvedVersionId };
        await store.insert({
          id: ports.newId(),
          workspaceId: ctx.workspaceId,
          jobId,
          rubricVersionId: approvedVersionId,
          candidateIds,
          startedBy: ctx.userId,
          startedAt: ports.now(),
        });
      }
      return summary(ctx, jobId);
    },

    /** `calibration.view` on the job. Writes nothing. */
    calibrationSummary: summary,

    /**
     * Records the person's view of one of the six, replacing their earlier one, and audits it (actor, candidate, view,
     * origin, time; never the reason) as the last statement. A zod error, before anything is read, when "higher" or "lower" has
     * no reason. `calibration.record` on the calibration's job; `ForbiddenError`, recording nothing, for anyone else, a
     * calibration the context cannot see or of a rubric version no longer approved, or a candidate not among its six. Changes no score, rank or stage.
     */
    async recordView(ctx: WorkspaceContext, raw: ViewInput): Promise<void> {
      const input = viewInput.parse(raw);
      const store = calibrationFor(ctx.tx);
      const found = await store.byId(ctx.workspaceId, input.calibrationId);
      if (!found) throw new ForbiddenError();
      const { approvedVersionId } = await onJob(ctx, found.jobId, 'calibration.record');
      // A calibration of a superseded rubric version is closed: its views would tune a rubric no longer in force.
      if (found.rubricVersionId !== approvedVersionId || !found.candidateIds.includes(input.candidateId))
        throw new ForbiddenError();
      await store.upsertView({
        workspaceId: ctx.workspaceId,
        calibrationId: found.id,
        candidateId: input.candidateId,
        userId: ctx.userId,
        view: input.view,
        reason: input.reason,
        origin: input.origin,
        recordedAt: ports.now(),
      });
      await ports.auditView(ctx, input.candidateId, {
        calibrationId: found.id,
        jobId: found.jobId,
        view: input.view,
        origin: input.origin,
      });
    },
  };
}
