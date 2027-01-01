import type { Stage } from '@credalent/intake';
import { nextAction } from '@/features/ranking/domain/nextAction.ts';
import type { CandidateRow } from '@/features/ranking/domain/ranking.ts';

// AIV-P1-048: everyone in a live process on one of the workspace's jobs, one row per person.

/**
 * A live process, least to furthest along; saved for later and withdrawn are outside it and not listed. Not advanced
 * stays on its live job and can join a later pack (intake's domain), so it is listed, last: its Round 1 ended in a no.
 * In process has no setter yet; it sits with assessment, before anyone is chosen for interview.
 */
const PROGRESS: readonly Stage[] = [
  'not_advanced',
  'new',
  'first_pass_done',
  'assessing',
  'in_process',
  'interview',
  'round2_shortlist',
];

/** One job a person is assessed on, with that job's ranking row. */
export type PersonJob = { jobId: string; jobTitle: string; row: CandidateRow };

/** A person's row: the job it shows, and the person's other live jobs, furthest along first. */
export type PersonRow = {
  personId: string;
  job: PersonJob;
  others: PersonJob[];
  /** The person's live applications in every job (AIV-P1-527), the "In N jobs" figure; at least the jobs listed here. */
  liveJobs: number;
};

/** Rows per page of "In a live process": the list is paged, never one long scroll (owner, 19 Dec 2026). */
export const LIVE_PAGE_SIZE = 10;

/** A job tab: its live people, never zero. */
export type JobTab = { id: string; title: string; count: number };

export type PeopleData = { jobs: JobTab[]; live: Readonly<Record<string, number>>; people: PersonRow[] };

/** "All jobs", the tab value when no job is chosen. */
export const ALL_JOBS = 'all';

/**
 * An archived person is out of "In a live process" (AIV-P2-140), unless someone chose or packed them since: then they are
 * in a live process again and shown. The job's own ranking keeps them either way, badged.
 */
export const inLiveView = (row: CandidateRow) =>
  !row.archived ||
  row.hired === true ||
  row.inPack === true ||
  row.stage === 'interview' ||
  row.stage === 'round2_shortlist';

// An undecided shortlist pack is past Round 1 interviews (the Gherkin "Sorted furthest along first") but not past a
// recorded Round 2 shortlist, which a decided pack leads to; then the higher backed score.
const IN_PACK = PROGRESS.indexOf('interview') + 0.5;
const progress = ({ row }: PersonJob) =>
  row.hired
    ? PROGRESS.length
    : row.inPack
      ? Math.max(IN_PACK, PROGRESS.indexOf(row.stage))
      : PROGRESS.indexOf(row.stage);
const backed = ({ row }: PersonJob) => row.score?.backedScore ?? -1;
const furtherFirst = (a: PersonJob, b: PersonJob) => progress(b) - progress(a) || backed(b) - backed(a);
// AIV-P1-776: a row with nothing cited is listed after every scored one, never left out (AGENTS.md 1.5); the same order
// picks the job a person is shown on, so a real score is never hidden behind an empty one.
const scoredFirst = (a: PersonJob, b: PersonJob) =>
  Number(b.row.score !== null) - Number(a.row.score !== null) || furtherFirst(a, b);

/** Other jobs with nothing cited where the person is chosen for interview or later, past the job shown. */
export const unscoredAhead = ({ job, others }: PersonRow) =>
  others.filter(
    (other) => !other.row.score && progress(other) >= PROGRESS.indexOf('interview') && progress(other) > progress(job),
  );

/**
 * Folds each job's ranking rows into one row per person, showing their furthest-along job. Only assessed people at a
 * live stage are listed, with or without a score: the Inbox's not yet assessed and saved for later are not mixed in.
 */
export function toPeople(
  jobs: { id: string; title: string; rows: CandidateRow[] }[],
  live: Readonly<Record<string, number>> = {},
): PeopleData {
  const byPerson = new Map<string, PersonJob[]>();
  const tabs: JobTab[] = [];
  for (const { id, title, rows } of jobs) {
    let count = 0;
    for (const row of rows) {
      if ((!row.score && !row.noEvidence) || !PROGRESS.includes(row.stage)) continue;
      const job = { jobId: id, jobTitle: title, row };
      byPerson.set(row.personId, [...(byPerson.get(row.personId) ?? []), job]);
      count++;
    }
    if (count > 0) tabs.push({ id, title, count });
  }
  return { jobs: tabs, live, people: rowsFor([...byPerson], () => true, live) };
}

/** The rows a tab shows: every person, or the people on that job with that job's figures. */
export function peopleOnTab(data: PeopleData, tab: string): PersonRow[] {
  if (tab === ALL_JOBS) return data.people;
  return rowsFor(
    data.people.map(({ personId, job, others }) => [personId, [job, ...others]] as const),
    (job) => job.jobId === tab,
    data.live,
  );
}

function rowsFor(
  people: (readonly [string, PersonJob[]])[],
  shown: (job: PersonJob) => boolean,
  live: Readonly<Record<string, number>>,
): PersonRow[] {
  return people
    .flatMap(([personId, jobs]) => {
      const sorted = jobs.toSorted(scoredFirst);
      const job = sorted.find(shown);
      return job
        ? [
            {
              personId,
              job,
              others: sorted.filter((other) => other !== job),
              liveJobs: Math.max(live[personId] ?? 0, sorted.length),
            },
          ]
        : [];
    })
    .toSorted((a, b) => scoredFirst(a.job, b.job));
}

/** A tab value from the URL; an unknown job is "All jobs". */
export const parseTab = (value: string | null, data: PeopleData) =>
  data.jobs.find((job) => job.id === value)?.id ?? ALL_JOBS;

/**
 * The status tabs (R-People): "Ready" is a person's step to take (review an answer, invite, record a decision, the pack),
 * "Awaiting evidence" a gap to close (request evidence, never a rejection); "All" is everyone, so a person with another
 * step (a round to book) is in All only.
 */
const TABS = ['all', 'ready', 'awaiting'] as const;
export type StatusTab = (typeof TABS)[number];
export const parseStatusTab = (value: string | null): StatusTab => TABS.find((tab) => tab === value) ?? 'all';

export function statusOf(row: PersonRow): Exclude<StatusTab, 'all'> | null {
  const next = nextAction(row.job.row)?.kind;
  if (next === 'requestEvidence') return 'awaiting';
  return next === 'reviewAnswers' || next === 'invite' || next === 'recordDecision' || next === 'openPack'
    ? 'ready'
    : null;
}

export const onStatusTab = (rows: PersonRow[], tab: StatusTab) =>
  tab === 'all' ? rows : rows.filter((row) => statusOf(row) === tab);

/** Where a person stands now, by the job their row shows. */
export const STAGES = ['applied', 'evidence', 'interview', 'decision', 'hired'] as const;
export type StageGroup = (typeof STAGES)[number];
export const parseStage = (value: string | null): StageGroup | null => STAGES.find((s) => s === value) ?? null;

export function stageGroup({ job: { row } }: PersonRow): StageGroup | null {
  if (row.hired) return 'hired';
  if (row.inPack) return 'decision';
  switch (row.stage) {
    case 'new':
    case 'first_pass_done':
      return 'applied';
    case 'assessing':
    case 'in_process':
      return 'evidence';
    case 'interview':
    case 'round2_shortlist':
      return 'interview';
    default:
      return null;
  }
}

/** The live view's search: by name, on what is already loaded, never in the URL (AGENTS.md 1.2). */
export const onSearch = (rows: PersonRow[], query: string) => {
  const needle = query.trim().toLocaleLowerCase();
  return needle ? rows.filter((row) => row.job.row.name?.toLocaleLowerCase().includes(needle)) : rows;
};

export const onStage = (rows: PersonRow[], stage: StageGroup | null) =>
  stage ? rows.filter((row) => stageGroup(row) === stage) : rows;
