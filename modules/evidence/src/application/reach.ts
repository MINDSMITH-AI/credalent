import {
  ForbiddenError,
  JOBS_IN_REACH,
  type Action,
  type JobResource,
  type WorkspaceContext,
} from '@credalent/workspaces';

/**
 * Each person a recruiter in a group reaches, by person id, with the jobs they see them on (the intake module's
 * `createPeopleInReach`); null for anyone a group does not narrow.
 */
export type PeopleInReach = (ctx: WorkspaceContext) => Promise<ReadonlyMap<string, { jobs: JobResource[] }> | null>;

export type ReachPorts = {
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** Without it a recruiter in a group reaches nobody: fails closed. */
  peopleInReach?: PeopleInReach | undefined;
};

/**
 * How a use case that names a candidate but no job authorises (ADR-029 point 11): anyone but a recruiter in a group as
 * before, with no job; a recruiter in a group on a job they see the candidate on. Evidence rows carry no job and no
 * row-level security narrows them by person, so this is the control.
 */
export function candidateAccess({ authorize, peopleInReach }: ReachPorts) {
  const reached = async (ctx: WorkspaceContext) =>
    ctx.reach ? ((await peopleInReach?.(ctx)) ?? new Map<string, { jobs: JobResource[] }>()) : null;

  /**
   * For a recruiter in a group only, once the stored record's candidate is known: `ForbiddenError` for a candidate on
   * no job they see, and for no record alike; a write needs a job they do not only look at.
   */
  const onRecord = async (ctx: WorkspaceContext, action: Action, candidateId: string | null | undefined) => {
    const mine = await reached(ctx);
    if (!mine) return;
    const jobs = (candidateId && mine.get(candidateId.toLowerCase())?.jobs) || [];
    const job = jobs.find((j) => !ctx.reach?.lookJobIds.includes(j.jobId)) ?? jobs[0];
    if (!job) throw new ForbiddenError();
    await authorize(ctx, action, job);
  };

  return {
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
