'use server';

import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { evidenceAnchor, profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import { preview, searchResults, searchSchema, type SearchResults } from '../domain/search.ts';

const NONE: SearchResults = { jobs: [], candidates: [], evidence: [], evidenceUnavailable: false };

/**
 * The top-bar search (AIV-P1-049): the jobs this member can see by title, and their applicants by name; and their
 * applicants' evidence by meaning (AIV-P1-162), which the evidence contract redacts, embeds and authorises per job.
 * Only the active workspace is read, through contracts that apply its row-level security and the member's job scope
 * (ADR-005), so another workspace's "Sara" is never returned. When evidence cannot be searched (no model, an outage,
 * a spent AI budget) Jobs and Candidates still return. The query arrives in the action's body, never a URL, and is not
 * logged: the log line carries counts and error names only (AGENTS.md 1.2). Null with no workspace or a refused read.
 */
export async function searchWorkspace(input: unknown): Promise<SearchResults | null> {
  const parsed = searchSchema.safeParse(input);
  if (!parsed.success) return NONE;
  const { query } = parsed.data;
  try {
    const result = await inActiveWorkspace(async (ctx) => {
      const jobs = [];
      // shortcut: one applicant read per job, in memory; a name index in intake when a workspace passes ~50 open jobs.
      for (const job of await getJobs().listJobs(ctx))
        jobs.push({ id: job.id, title: job.title, applicants: await getIntake().listApplicationsForJob(ctx, job.id) });
      const applicants = jobs.flatMap((job) => job.applicants.map((a) => ({ ...a, jobId: job.id })));
      const evidence = await getEvidence().searchEvidence(ctx, {
        query,
        // Every applicant the member sees, so "Sara harness" loses "Sara" too, not only a full name the query matches.
        names: [...new Set(applicants.flatMap((a) => (a.displayName ? [a.displayName] : [])))],
        applications: applicants.map((a) => ({ candidateId: a.personId, jobId: a.jobId })),
      });
      return { jobs, applicants, evidence };
    });
    if (!result) return null;
    const { jobs, applicants, evidence } = result.value;
    const nameOf = new Map(applicants.map((a) => [a.personId, a.displayName]));
    const results: SearchResults = {
      ...searchResults(query, jobs, { job: (jobId) => `/app/jobs/${jobId}`, person: profileHref }),
      evidence:
        evidence.status === 'found'
          ? evidence.hits.map((hit) => ({
              itemId: hit.itemId,
              name: nameOf.get(hit.candidateId) ?? null,
              label: hit.label,
              excerpt: preview(hit.excerpt),
              provenance: hit.provenance,
              href: `${profileHref(hit.candidateId, hit.jobId)}#${evidenceAnchor(hit.itemId)}`,
            }))
          : [],
      evidenceUnavailable: evidence.status === 'unavailable',
    };
    log.info(
      {
        area: 'search',
        'credalent.search.jobs': results.jobs.length,
        'credalent.search.candidates': results.candidates.length,
        'credalent.search.evidence': results.evidenceUnavailable ? -1 : results.evidence.length,
      },
      'workspace searched',
    );
    return results;
  } catch (error) {
    unstable_rethrow(error);
    log.error({ area: 'search', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'search failed');
    return null;
  }
}
