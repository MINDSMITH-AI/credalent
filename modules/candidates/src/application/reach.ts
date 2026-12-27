import { ForbiddenError, type Action, type JobResource, type WorkspaceContext } from '@credalent/workspaces';
import { CandidateError } from '../domain/person.ts';

/**
 * A person as a recruiter in a group reaches them (ADR-029 point 11): the jobs they see the person on, and whether the
 * person is also on a job they do not see. `since` is the first application the recruiter sees.
 */
export type ReachedPerson = { jobs: JobResource[]; elsewhere: boolean; since: Date };

/** Each person on a job the caller sees, by person id; null for anyone a group does not narrow. */
export type PeopleInReach = (ctx: WorkspaceContext) => Promise<Map<string, ReachedPerson> | null>;

export type ReachPorts = {
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** The intake module's read of the caller's people; without it a recruiter in a group reaches nobody. */
  peopleInReach?: PeopleInReach;
};

/** How every use case on a person authorises, so a recruiter in a group reaches a person only through their jobs. */
export function personAccess({ authorize, peopleInReach }: ReachPorts) {
  const reached = async (ctx: WorkspaceContext) =>
    ctx.reach ? ((await peopleInReach?.(ctx)) ?? new Map<string, ReachedPerson>()) : null;

  return {
    reached,
    /**
     * Authorises `action` on each person. Anyone but a recruiter in a group is authorised as before, with no job. A
     * recruiter in a group needs each person on a job they see (`ForbiddenError` otherwise), a job they do not only
     * look at when the action writes, and, when the action touches every application of the person (`whole`: a merge,
     * an archive, a restore), nobody who is also on a job they do not see (`ask_admin`, which names no job).
     */
    async onPeople(ctx: WorkspaceContext, action: Action, personIds: readonly string[], whole = false): Promise<void> {
      const mine = await reached(ctx);
      if (!mine) return authorize(ctx, action);
      for (const id of personIds) {
        const found = mine.get(id.toLowerCase());
        if (!found) throw new ForbiddenError();
        const job = found.jobs.find((j) => !ctx.reach?.lookJobIds.includes(j.jobId)) ?? found.jobs[0];
        await authorize(ctx, action, job);
        if (whole && found.elsewhere) throw new CandidateError('ask_admin');
      }
    },
  };
}
