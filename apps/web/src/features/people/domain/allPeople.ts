import { liveJobCounts, type Apart } from '@/features/ranking/domain/ranking.ts';
import type { Stage } from '@credalent/intake';
import { z } from 'zod';

// AIV-P2-139: everyone in the workspace, one row per person, whatever their stage. No score and no rank: a score
// belongs to one job's scoring guide (AGENTS.md 1.5).

export const PAGE_SIZE = 10;

export const PEOPLE_FILTERS = ['all', 'saved', 'applied', 'hired'] as const;
export type PeopleOnly = (typeof PEOPLE_FILTERS)[number];

/** The search action's input: the text stays in the request body, never the URL (AGENTS.md 1.2). */
export const searchPeopleSchema = z.strictObject({
  query: z.string().max(200),
  page: z.number().int().min(0).max(10_000),
  /** The "Archived" filter (AIV-P2-140): the archived people instead of the others. */
  archived: z.boolean(),
  /** One of the filters (AIV-P2-154), or everyone. */
  only: z.enum(PEOPLE_FILTERS).default('all'),
});
export type SearchPeopleInput = z.input<typeof searchPeopleSchema>;

/**
 * Where a person stands on one job, in words: saved for later (from that job), a closed job, or the application's stage.
 * Pool wins over closed: a person moved to the pool is still in the pool when the job closes.
 */
export type Place = {
  jobId: string;
  jobTitle: string;
  /**
   * Set when another job has the same title (AIV-P1-475): its team when that tells them apart, otherwise when it was
   * created.
   */
  apart?: { team: string } | { createdAt: Date };
  kind: 'stage' | 'pool' | 'closed';
  stage: Stage;
};

export type AllPeopleRow = {
  personId: string;
  /** Null while the name is not read from a CV yet. */
  name: string | null;
  firstArrived: Date;
  /** The newest application's arrival; null for a person on no job. */
  latestArrival: Date | null;
  /** One per job, newest arrival first; empty for a person on no job. */
  places: Place[];
  /** The places that are live applications (AIV-P1-527): the "In N jobs" figure, which leaves removed and withdrawn out. */
  liveJobs: number;
  /** Under "Archived" (AIV-P2-140): when, by whom (null for a member no longer known) and why. */
  archived: { at: Date; by: string | null; reason: string } | null;
  /** Someone else on the page has the same name (`tellApart`, AIV-P1-782). */
  apart?: Apart;
  /** When a new application ended an archive: "Was archived on 3 Dec 2026". */
  wasArchivedAt: Date | null;
};

/** `anyArchived`: someone is archived, so the "Archived" filter has a use (AIV-P1-782). */
export type AllPeoplePage = { total: number; rows: AllPeopleRow[]; anyArchived?: boolean };

type Job = { id: string; title: string; closed: boolean; team: string | null; createdAt: Date };

/** What tells a job apart from others of the same title: its team if no namesake shares it, else its creation date. */
function apart(job: Job, jobs: Job[]): Place['apart'] {
  const namesakes = jobs.filter((j) => j.title === job.title);
  if (namesakes.length < 2) return undefined;
  return job.team && namesakes.filter((j) => j.team === job.team).length === 1
    ? { team: job.team }
    : { createdAt: job.createdAt };
}

/**
 * "Was archived on …" as a recruiter in a group reads it (AIV-P2-219): only an archive that began after the first
 * application they see. An earlier one would say the person was known before she added them.
 */
export const archiveNoteSince = (wasArchivedAt: Date | null | undefined, firstSeen: Date | undefined): Date | null =>
  wasArchivedAt && firstSeen && wasArchivedAt >= firstSeen ? wasArchivedAt : null;

/**
 * The page's people, in the order given (newest first), each with their applications as places. `ownJobsOnly` is set
 * for a recruiter in a group, whose `applications` are those on the jobs they see: "First arrived" is then the first
 * of those, never the day another group first held the person (ADR-029 point 11, "nothing says the person was known").
 */
export function toAllPeopleRows(
  people: {
    id: string;
    name: string | null;
    createdAt: Date;
    archived?: AllPeopleRow['archived'];
    wasArchivedAt?: Date | null;
  }[],
  applications: { personId: string; jobId: string; stage: Stage; receivedAt: Date }[],
  jobs: Job[],
  ownJobsOnly = false,
): AllPeopleRow[] {
  const byId = new Map(jobs.map((job) => [job.id, job]));
  return people.map(({ id, name, createdAt, archived = null, wasArchivedAt = null }) => {
    // Applications arrive newest first, so places and latestArrival follow without sorting.
    const own = applications.filter((a) => a.personId === id && byId.has(a.jobId));
    return {
      personId: id,
      name,
      archived,
      wasArchivedAt: ownJobsOnly ? archiveNoteSince(wasArchivedAt, own.at(-1)?.receivedAt) : wasArchivedAt,
      firstArrived: (ownJobsOnly && own.at(-1)?.receivedAt) || createdAt,
      latestArrival: own[0]?.receivedAt ?? null,
      liveJobs: liveJobCounts(own)[id] ?? 0,
      places: own.map(({ jobId, stage }) => {
        const job = byId.get(jobId) as Job;
        const kind = stage === 'in_pool' ? 'pool' : job.closed ? 'closed' : 'stage';
        const tell = apart(job, jobs);
        return { jobId, jobTitle: job.title, ...(tell && { apart: tell }), kind, stage };
      }),
    };
  });
}

/** The number of pages for a total, at least one. */
export const pageCount = (total: number, size = PAGE_SIZE) => Math.max(1, Math.ceil(total / size));

/** What the all-people list shows and can do: from `useAllPeopleController`. */
export type AllPeopleView = {
  status: 'loading' | 'ready' | 'error';
  data: AllPeoplePage;
  /** The "Archived" filter is on. */
  archived: boolean;
  onArchivedChange: (archived: boolean) => void;
  only: PeopleOnly;
  onOnlyChange: (only: PeopleOnly) => void;
  /** Ticked rows, for Archive or Restore on several at once; cleared when the list changes. */
  selectedIds: readonly string[];
  onSelectedIdsChange: (ids: readonly string[]) => void;
  query: string;
  /** The text the shown rows were searched with. */
  searched: string;
  page: number;
  pages: number;
  onQueryChange: (query: string) => void;
  onPage: (page: number) => void;
  onRetry: () => void;
};
