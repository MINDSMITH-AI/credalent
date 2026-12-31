import type { Tx } from '@credalent/db/client';
import { and, desc, eq, isNotNull, isNull, or } from 'drizzle-orm';
import type { ModerationDecision } from '../domain/moderation.ts';
import { APPLICATIONS_TIME_ZONE, applicationsState } from '../domain/applications.ts';
import { candidateCompetencies, type PublicJob, type PublicJobLookup } from '../domain/public-job.ts';
import { jobTitle } from './repository.ts';
import { job, publicJob } from './schema.ts';

// Only the columns aivera_public is granted (grants.sql): selecting workspace_id or job_id would be refused.
const columns = {
  slug: publicJob.slug,
  title: publicJob.title,
  jobType: publicJob.jobType,
  descriptor: publicJob.descriptor,
  location: publicJob.location,
  payMinMinor: publicJob.payMinMinor,
  payMaxMinor: publicJob.payMaxMinor,
  payCurrency: publicJob.payCurrency,
  description: publicJob.description,
  contract: publicJob.contract,
  workPattern: publicJob.workPattern,
  competencies: publicJob.competencies,
  postedAt: publicJob.postedAt,
  applicationsOpenOn: publicJob.applicationsOpenOn,
  applicationsCloseOn: publicJob.applicationsCloseOn,
  moderation: publicJob.moderation,
  listed: publicJob.listed,
};

type Row = { [K in keyof typeof columns]: (typeof publicJob.$inferSelect)[K] };

const toPublicJob = ({
  payMinMinor,
  payMaxMinor,
  payCurrency,
  competencies,
  moderation,
  listed,
  ...row
}: Row): PublicJob => ({
  ...row,
  ...(!listed && { unlisted: true }),
  ...(moderation === 'no_problem' && { searchCleared: true }),
  competencies: candidateCompetencies(competencies),
  payBand:
    payMinMinor !== null && payMaxMinor !== null && payCurrency !== null
      ? { minMinor: payMinMinor, maxMinor: payMaxMinor, currency: payCurrency }
      : null,
});

/**
 * Every open job of a workspace that is not suspended and taking applications at `at`, newest first. `tx` runs as
 * aivera_public (composition.ts).
 */
export const listOpen = async (tx: Tx, at: Date): Promise<PublicJob[]> =>
  (
    await tx
      .select(columns)
      .from(publicJob)
      .where(and(eq(publicJob.open, true), eq(publicJob.paused, false), eq(publicJob.listed, true)))
      .orderBy(desc(publicJob.postedAt), publicJob.slug)
  )
    .filter((row) => applicationsState(row, APPLICATIONS_TIME_ZONE, at) === 'open')
    .map(toPublicJob);

/**
 * The job at this slug at `at`: open, closed to applications (with the job), or no longer open (a suspended workspace's
 * job reads so); null when no job ever had it, or its applications open later. `tx` runs as aivera_public.
 */
export async function findBySlug(tx: Tx, slug: string, at: Date): Promise<PublicJobLookup> {
  const [row] = await tx
    .select({ ...columns, open: publicJob.open, paused: publicJob.paused })
    .from(publicJob)
    .where(eq(publicJob.slug, slug));
  if (!row) return null;
  const { open, paused, ...listing } = row;
  const state = applicationsState(listing, APPLICATIONS_TIME_ZONE, at);
  // SAFETY: first, so a job closed before its opening day, never shown to anyone, reads as no job (AIV-P1-785).
  // shortcut: once that day has passed it reads "closed"; keep the day it was taken down if that must stay hidden.
  if (state === 'not_open_yet') return null;
  if (!open || paused) return { open: false };
  return state === 'open' ? { open: true, job: toPublicJob(listing) } : { open: false, job: toPublicJob(listing) };
}

/** The workspace of an open job at this slug, or null. `tx` runs as aivera_public, which may read this column only for this. */
export async function workspaceOfOpenSlug(tx: Tx, slug: string): Promise<string | null> {
  const [row] = await tx
    .select({ workspaceId: publicJob.workspaceId })
    .from(publicJob)
    .where(and(eq(publicJob.slug, slug), eq(publicJob.open, true), eq(publicJob.paused, false)));
  return row?.workspaceId ?? null;
}

/**
 * The job's id, title and application days for an open slug, in the workspace's scoped transaction (the tenant
 * policy); the caller applies `applicationsState`.
 */
export async function findApplyJob(tx: Tx, workspaceId: string, slug: string) {
  const [row] = await tx
    .select({
      jobId: publicJob.jobId,
      title: publicJob.title,
      descriptor: publicJob.descriptor,
      applicationsOpenOn: publicJob.applicationsOpenOn,
      applicationsCloseOn: publicJob.applicationsCloseOn,
    })
    .from(publicJob)
    .where(
      and(
        eq(publicJob.workspaceId, workspaceId),
        eq(publicJob.slug, slug),
        eq(publicJob.open, true),
        eq(publicJob.paused, false),
      ),
    );
  return row ?? null;
}

/**
 * A job's public listing for a candidate who applied to it (AIV-P3-012), in the workspace's scoped transaction: kept after
 * the job is taken down, then with no slug to open. A job never published (its candidate came another way, AIV-P3-013) has
 * its title only, as the upload portal shows it. Null when the workspace has no such job.
 */
export async function listingForApplicant(tx: Tx, workspaceId: string, jobId: string) {
  const [row] = await tx
    .select({
      title: publicJob.title,
      descriptor: publicJob.descriptor,
      location: publicJob.location,
      slug: publicJob.slug,
      open: publicJob.open,
      paused: publicJob.paused,
    })
    .from(publicJob)
    .where(and(eq(publicJob.workspaceId, workspaceId), eq(publicJob.jobId, jobId)));
  if (!row) {
    const title = await jobTitle(tx, workspaceId, jobId);
    return title === null ? null : { title, descriptor: null, location: null, slug: null };
  }
  const { open, paused, slug, ...listing } = row;
  return { ...listing, slug: open && !paused ? slug : null };
}

/**
 * The workspace's published listings no person has decided yet as they read now (#530), for the operator console's
 * moderation queue, each with its job's creator (the owner who is told the decision). In the workspace's scoped
 * transaction as aivera_app with the job scope set to all (composition.ts). With `jobId`, that one listing; a decision
 * locks the job row first, as every listing write does, so no lock is needed here.
 */
export async function undecidedListings(tx: Tx, workspaceId: string, jobId?: string) {
  const rows = await tx
    .select({ ...columns, jobId: publicJob.jobId, ownerUserId: job.createdBy })
    .from(publicJob)
    .innerJoin(job, and(eq(job.workspaceId, publicJob.workspaceId), eq(job.id, publicJob.jobId)))
    .where(
      and(
        eq(publicJob.workspaceId, workspaceId),
        eq(publicJob.open, true),
        eq(publicJob.paused, false),
        isNull(publicJob.moderation),
        jobId === undefined ? undefined : eq(publicJob.jobId, jobId),
      ),
    )
    .orderBy(publicJob.postedAt, publicJob.jobId);
  return rows.map(({ jobId: id, ownerUserId, ...row }) => ({ jobId: id, ownerUserId, job: toPublicJob(row) }));
}

/**
 * Every workspace's published listings no person has decided yet, and every listing with an open appeal, with the workspace's opaque id, for the operator bell's
 * count (AIV-P2-230): one query instead of one per workspace. `tx` runs as aivera_public (composition.ts), so it reads
 * public columns and nothing else.
 */
export async function undecidedEverywhere(tx: Tx) {
  const rows = await tx
    .select({
      ...columns,
      workspaceId: publicJob.workspaceId,
      appealedAt: publicJob.appealedAt,
      open: publicJob.open,
      paused: publicJob.paused,
    })
    .from(publicJob)
    .where(
      or(
        isNotNull(publicJob.appealedAt),
        and(eq(publicJob.open, true), eq(publicJob.paused, false), isNull(publicJob.moderation)),
      ),
    )
    .orderBy(publicJob.postedAt);
  return rows.map(({ workspaceId, appealedAt, open, paused, ...row }) => ({
    workspaceId,
    appealedAt,
    undecided: open && !paused && row.moderation === null,
    job: toPublicJob(row),
  }));
}

/** Stores an operator's decision on the listing until its next write (#530), in the workspace's scoped transaction. */
export async function setModeration(tx: Tx, workspaceId: string, jobId: string, decision: ModerationDecision) {
  await tx
    .update(publicJob)
    .set({ moderation: decision })
    .where(and(eq(publicJob.workspaceId, workspaceId), eq(publicJob.jobId, jobId)));
}
