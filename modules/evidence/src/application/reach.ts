import {
  ForbiddenError,
  JOBS_IN_REACH,
  type Action,
  type JobResource,
  type WorkspaceContext,
} from '@credalent/workspaces';
import type { Tx } from '@credalent/db';
import type { EvidenceStore } from './evidence.ts';

/**
 * Each person a recruiter in a group reaches, by person id, with the jobs they see them on (the intake module's
 * `createPeopleInReach`); null for anyone a group does not narrow.
 */
export type PeopleInReach = (ctx: WorkspaceContext) => Promise<ReadonlyMap<string, { jobs: JobResource[] }> | null>;

export type ReachPorts = {
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** Without it a recruiter in a group reaches nobody: fails closed. */
  peopleInReach?: PeopleInReach | undefined;
  storeFor(tx: Tx): Pick<EvidenceStore, 'jobBound'>;
};

/**
 * How a use case that names a candidate but no job authorises (ADR-029 point 11): anyone but a recruiter in a group as
 * before, with no job; a recruiter in a group on a job they see the candidate on. Evidence rows carry no job and no
 * row-level security narrows them by person, so this is the control.
 */
export function candidateAccess({ authorize, peopleInReach, storeFor }: ReachPorts) {
  const reached = async (ctx: WorkspaceContext) =>
    ctx.reach ? ((await peopleInReach?.(ctx)) ?? new Map<string, { jobs: JobResource[] }>()) : null;

  /**
   * For a recruiter in a group, the candidates' sources that entered through a job they do not see the candidate on:
   * the other job's evidence request answers, reference calls and interview notes. A person on two groups' jobs is
   * one record with the shared proof (their CV, repositories, documents sent with no request), and these are not it.
   * Empty for anyone else.
   */
  const otherJobSources = async (
    ctx: WorkspaceContext,
    candidateIds: readonly string[],
  ): Promise<ReadonlySet<string>> => {
    const mine = await reached(ctx);
    if (!mine) return new Set();
    const seen = new Set(candidateIds.flatMap((id) => mine.get(id.toLowerCase())?.jobs.map((j) => j.jobId) ?? []));
    const bound = Map.groupBy(
      await storeFor(ctx.tx).jobBound(ctx.workspaceId, [...new Set(candidateIds)]),
      (b) => b.sourceId,
    );
    return new Set([...bound].flatMap(([sourceId, jobs]) => (jobs.some((b) => seen.has(b.jobId)) ? [] : [sourceId])));
  };

  /**
   * For a recruiter in a group only, once the stored record's candidate is known: `ForbiddenError` for a candidate on
   * no job they see, for a source that entered through a job they do not see, and for no record alike; a write needs
   * a job they do not only look at.
   */
  const onRecord = async (
    ctx: WorkspaceContext,
    action: Action,
    candidateId: string | null | undefined,
    sourceId?: string,
  ) => {
    const mine = await reached(ctx);
    if (!mine) return;
    const jobs = (candidateId && mine.get(candidateId.toLowerCase())?.jobs) || [];
    const job = jobs.find((j) => !ctx.reach?.lookJobIds.includes(j.jobId)) ?? jobs[0];
    if (!job || !candidateId) throw new ForbiddenError();
    await authorize(ctx, action, job);
    if (sourceId && (await otherJobSources(ctx, [candidateId])).has(sourceId.toLowerCase())) throw new ForbiddenError();
  };

  /**
   * Whether a stored record read by its id is the caller's to see, for a read that answers null for no such record: a
   * recruiter in a group gets the same null for a record they do not see, so the two are told apart by nobody, and a
   * source with no read yet is no refusal. True for anyone else, whom `open` has authorised.
   */
  const sees = async (ctx: WorkspaceContext, action: Action, candidateId: string, sourceId?: string) => {
    try {
      await onRecord(ctx, action, candidateId, sourceId);
      return true;
    } catch (error) {
      if (error instanceof ForbiddenError) return false;
      throw error;
    }
  };

  return {
    otherJobSources,
    sees,
    /** Before a record is read by its id: everyone but a recruiter in a group, whom `onRecord` checks on the record. */
    open: async (ctx: WorkspaceContext, action: Action) => {
      if (!ctx.reach) await authorize(ctx, action);
    },
    onRecord,
    /** `action` on a candidate named in the call. */
    onCandidate: (ctx: WorkspaceContext, action: Action, candidateId: string) =>
      ctx.reach ? onRecord(ctx, action, candidateId) : authorize(ctx, action),
    /**
     * Authorises a read of many candidates. Null for anyone but a recruiter in a group; for them, whether they see the
     * candidate (on `jobId`, when one is given), for the caller to drop every other row.
     */
    async narrowed(ctx: WorkspaceContext, action: Action) {
      const mine = await reached(ctx);
      if (!mine) {
        await authorize(ctx, action);
        return null;
      }
      await authorize(ctx, action, JOBS_IN_REACH);
      return (candidateId: string, jobId?: string) =>
        mine.get(candidateId.toLowerCase())?.jobs.some((j) => !jobId || j.jobId === jobId.toLowerCase()) ?? false;
    },
  };
}
