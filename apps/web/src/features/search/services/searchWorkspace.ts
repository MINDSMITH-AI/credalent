'use server';

import type { WorkspaceContext } from '@credalent/workspaces';
import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { evidenceAnchor, profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { preview, searchResults, searchSchema, type EvidenceFound, type SearchResults } from '../domain/search.ts';

// The top-bar search (AIV-P1-049, AIV-P1-162). Only the active workspace is read, through contracts that apply its
// row-level security and the member's job scope (ADR-005), so another workspace's "Sara" is never returned. The query
// arrives in an action's body, never a URL, and is not logged: log lines carry counts and error names only (AGENTS.md
// 1.2). Each action is null with no workspace or a refused read.

/** The jobs this member can see, each with its applicants. */
async function visibleJobs(ctx: WorkspaceContext) {
  const jobs = [];
  // shortcut: one applicant read per job, in memory, and twice per search (names and evidence each read them); a name
  // index in intake when a workspace passes ~50 open jobs.
  for (const job of await getJobs().listJobs(ctx))
    jobs.push({ id: job.id, title: job.title, applicants: await getIntake().listApplicationsForJob(ctx, job.id) });
  return jobs;
}

const failed = (error: unknown, what: string) => {
  unstable_rethrow(error);
  log.error({ area: 'search', 'error.type': error instanceof Error ? error.name : 'unknown' }, `${what} failed`);
  return null;
};

/** Jobs by title and their applicants by name. */
export async function searchWorkspace(input: unknown): Promise<Omit<SearchResults, 'evidence'> | null> {
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) return { jobs: [], candidates: [] };
  try {
    const result = await inActiveWorkspace(visibleJobs);
    if (!result) return null;
    const results = searchResults(parsed.data.query, result.value, {
      job: (jobId) => `/app/jobs/${jobId}`,
      person: profileHref,
    });
    log.info(
      {
        area: 'search',
        'credalent.search.jobs': results.jobs.length,
        'credalent.search.candidates': results.candidates.length,
      },
      'workspace searched',
    );
    return results;
  } catch (error) {
    return failed(error, 'search');
  }
}

/**
 * The member's applicants' evidence by meaning (AIV-P1-162), which the evidence contract redacts, embeds and authorises
 * per job. Its own action, so Jobs and Candidates never wait on the model; `unavailable` when it cannot run (no model,
 * an outage, a spent AI budget). Each result links to the item its job's profile shows, or to the profile alone.
 */
// shortcut: the embedding call and the index's own `withWorkspace` (a second main-pool connection) run inside this
// request's transaction, so a burst of searches waits for connections and fails after the pool's 10 s acquire time
// (AIV-P1-421) instead of deadlocking; split it into steps as `explainRanking` does if pilot recruiters see it.
export async function searchEvidence(input: unknown): Promise<EvidenceFound | null> {
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) return { evidence: [], unavailable: false };
  try {
    const result = await inActiveWorkspace(async (ctx) => {
      const jobs = await visibleJobs(ctx);
      const applications = jobs.flatMap((job) =>
        job.applicants.map((a) => ({ candidateId: a.personId, jobId: job.id })),
      );
      const found = await getEvidence().searchEvidence(ctx, { query: parsed.data.query, applications });
      return { found, nameOf: new Map(jobs.flatMap((job) => job.applicants.map((a) => [a.personId, a.displayName]))) };
    });
    if (!result) return null;
    const { found, nameOf } = result.value;
    if (found.status === 'unavailable') {
      log.info({ area: 'search' }, 'evidence search unavailable');
      return { evidence: [], unavailable: true };
    }
    log.info({ area: 'search', 'credalent.search.evidence': found.hits.length }, 'evidence searched');
    return {
      evidence: found.hits.map((hit) => ({
        itemId: hit.itemId,
        name: nameOf.get(hit.candidateId) ?? null,
        label: hit.label,
        excerpt: preview(hit.excerpt),
        provenance: hit.provenance,
        href: `${profileHref(hit.candidateId, hit.jobId)}${hit.anchorItemId ? `#${evidenceAnchor(hit.anchorItemId)}` : ''}`,
      })),
      unavailable: false,
    };
  } catch (error) {
    return failed(error, 'evidence search');
  }
}
