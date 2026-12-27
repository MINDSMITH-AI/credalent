import type { Action, JobResource, WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { ARCHIVE_MAX, ARCHIVE_REASON_MAX, archiveBlock, type ArchiveBlock } from '../domain/archive.ts';
import { personAccess, type PeopleInReach } from './reach.ts';
import { CandidateError } from '../domain/person.ts';
import type { Ports as PeoplePorts } from './people.ts';

/**
 * What the live-process check reads from the modules that run a process (AIV-P2-140), wired by the app from their
 * contracts in the same request transaction, so every read is the member's own and under row-level security.
 */
export type LiveProcessReads = {
  /** Every application of the people, on any job (intake's `listApplicationsOfPeople`). */
  applications(
    ctx: WorkspaceContext,
    personIds: string[],
  ): Promise<{ personId: string; jobId: string; stage: string }[]>;
  /** The workspace's jobs (the jobs contract's `listJobs`). */
  jobs(ctx: WorkspaceContext): Promise<{ id: string; title: string; closed: boolean }[]>;
  /** Interviews not completed or cancelled (the interviews contract's `listInterviews(ctx, 'ongoing')`). */
  ongoingInterviews(ctx: WorkspaceContext): Promise<{ candidateId: string; jobId: string }[]>;
  /** The candidates in a pack of the job with no recorded decision (decisions' `listPacks`, status `ready`). */
  undecidedInPacks(ctx: WorkspaceContext, jobId: string): Promise<string[]>;
  /** The candidates with a request on the job that is not closed (evidence's `listOpenRequests`). */
  openRequests(ctx: WorkspaceContext, jobId: string): Promise<string[]>;
};

export type ArchivePorts = {
  storeFor: PeoplePorts['storeFor'];
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  /** The people a recruiter in a group reaches (ADR-029 point 11); see `personAccess`. */
  peopleInReach?: PeopleInReach;
  reads: LiveProcessReads;
  /** Appends `candidate.archived` or `candidate.restored` to the audit log in `ctx.tx`, as the member, with the reason. */
  audit(
    ctx: WorkspaceContext,
    action: 'candidate.archived' | 'candidate.restored',
    personId: string,
    reason: string,
  ): Promise<void>;
  now(): Date;
};

/** Validated in the use case whatever the caller checked (AGENTS.md 3.7); the reason is checked after trimming. */
const archiveInputSchema = z.strictObject({
  personIds: z.array(z.uuid()).min(1).max(ARCHIVE_MAX),
  reason: z.string(),
});
export type ArchiveInput = z.input<typeof archiveInputSchema>;
export type ArchiveResult = { archived: string[]; blocked: { personId: string; block: ArchiveBlock }[] };

function parse(input: ArchiveInput) {
  const { personIds, reason } = archiveInputSchema.parse(input);
  const trimmed = reason.trim();
  if (!trimmed || trimmed.length > ARCHIVE_REASON_MAX) throw new CandidateError('archive_reason');
  return { personIds: [...new Set(personIds)], reason: trimmed };
}

/**
 * Archive and restore (AIV-P2-140): admins and recruiters (`candidate.archive`). Only the person's archive state
 * changes: no score, rank, stage, file or message. Each person is audited last, as the member, with the reason.
 */
export function archiveUseCases({ storeFor, authorize, peopleInReach, reads, audit, now }: ArchivePorts) {
  // The role first, then the input, as ever; a recruiter in a group is checked on the people once they are known.
  // An archive and a restore touch the person whole: someone also on a job a recruiter in a group does not see is an
  // admin's to archive (`ask_admin`), so a live process there is never overlooked.
  const { onPeople } = personAccess({ authorize, ...(peopleInReach && { peopleInReach }) });
  /** Each listed person who cannot be archived now, and why: read at the call, so a confirm checks again. */
  async function blocks(ctx: WorkspaceContext, personIds: string[]): Promise<Map<string, ArchiveBlock>> {
    const applications = await reads.applications(ctx, personIds);
    if (applications.length === 0) return new Map();
    const jobs = new Map((await reads.jobs(ctx)).map((job) => [job.id, job]));
    const interviews = new Set((await reads.ongoingInterviews(ctx)).map((i) => `${i.candidateId}:${i.jobId}`));
    const packs = new Set<string>();
    const requests = new Set<string>();
    for (const jobId of new Set(applications.map((a) => a.jobId))) {
      if (jobs.get(jobId)?.closed === false)
        for (const id of await reads.undecidedInPacks(ctx, jobId)) packs.add(`${id}:${jobId}`);
      for (const id of await reads.openRequests(ctx, jobId)) requests.add(`${id}:${jobId}`);
    }
    const found = new Map<string, ArchiveBlock>();
    for (const personId of personIds) {
      const block = archiveBlock(
        applications
          .filter((a) => a.personId === personId)
          .map((a) => {
            const key = `${personId}:${a.jobId}`;
            const job = jobs.get(a.jobId);
            return {
              jobTitle: job?.title ?? '',
              jobOpen: job?.closed === false,
              stage: a.stage,
              ongoingInterview: interviews.has(key),
              undecidedPack: packs.has(key),
              openRequest: requests.has(key),
            };
          }),
      );
      if (block) found.set(personId, block);
    }
    return found;
  }

  return {
    async previewArchive(ctx: WorkspaceContext, personIds: string[]) {
      if (!ctx.reach) await authorize(ctx, 'candidate.archive');
      const ids = archiveInputSchema.shape.personIds.parse(personIds);
      if (ctx.reach) await onPeople(ctx, 'candidate.archive', ids, true);
      return [...(await blocks(ctx, ids))].map(([personId, block]) => ({ personId, block }));
    },

    async archivePeople(ctx: WorkspaceContext, input: ArchiveInput): Promise<ArchiveResult> {
      if (!ctx.reach) await authorize(ctx, 'candidate.archive');
      const { personIds, reason } = parse(input);
      if (ctx.reach) await onPeople(ctx, 'candidate.archive', personIds, true);
      // SAFETY: mutation check: skipped blocks() in archivePeople -> archive.test.ts and archive-restore.test.ts "live process" failed
      const blocked = await blocks(ctx, personIds);
      // shortcut: a choose-for-interview or add-to-pack that commits between this read and the update below is not
      // seen (READ COMMITTED); run archivePeople serializable (AGENTS.md 3.5) if pilots ever hit it.
      const allowed = personIds.filter((id) => !blocked.has(id));
      // Only people not archived yet are written, so two confirms at once archive and audit each person once.
      const archived = allowed.length
        ? await storeFor(ctx.tx).archive(ctx.workspaceId, allowed, { at: now(), by: ctx.userId, reason })
        : [];
      // The last statements before commit (AGENTS.md 3.6).
      for (const id of archived) await audit(ctx, 'candidate.archived', id, reason);
      return { archived, blocked: [...blocked].map(([personId, block]) => ({ personId, block })) };
    },

    async restorePeople(ctx: WorkspaceContext, input: ArchiveInput): Promise<{ restored: string[] }> {
      if (!ctx.reach) await authorize(ctx, 'candidate.archive');
      const { personIds, reason } = parse(input);
      if (ctx.reach) await onPeople(ctx, 'candidate.archive', personIds, true);
      const restored = await storeFor(ctx.tx).restore(ctx.workspaceId, personIds);
      for (const id of restored) await audit(ctx, 'candidate.restored', id, reason);
      return { restored };
    },
  };
}
