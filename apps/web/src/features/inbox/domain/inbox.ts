import type { FirstPass, JobFirstPasses, NextStep, RestsOn } from '@credalent/assessment';
import type { RequestState } from '@credalent/evidence';
import type { NewApplication, Source } from '@credalent/intake';

// AIV-P1-021: the Inbox. New applications (intake stage new or first pass done), one row per person: people not assessed
// yet first, then the strongest first pass first (AIV-P2-164). The order is attention only; nobody is rejected or hidden
// (AGENTS.md 1.5).

export const VIEWS = ['worth', 'needsEvidence', 'needsLook', 'severalJobs', 'submitted', 'everyone'] as const;
export type View = (typeof VIEWS)[number];

/** Rows a page of the Inbox. */
export const PAGE_SIZE = 10;

/** A first pass as a row shows it, or why there is none yet. */
export type RowFirstPass =
  | {
      status: 'done';
      backed: number;
      of: number;
      /**
       * Each shown must-have in the first pass's order, named from the job's approved scoring guide (null when it cannot
       * be read): backed counts, a claim counts zero (AGENTS.md 1.6).
       */
      mustHaves: { name: string | null; status: 'backed' | 'claim' | 'none' }[];
      nextStep: NextStep;
      restsOn: RestsOn;
    }
  | { status: 'awaiting_rubric' | 'pending' };

/**
 * What an unassessed person's CV says, before any first pass (AIV-P2-159): still being read, unreadable, or which
 * must-haves it mentions. A mention is their claim: never a score, never "backed", and it hides nobody.
 */
export type RowCv =
  /** `title`: what its file's name says of the job, for an applicant with no name yet (AIV-P1-705). */
  | { status: 'reading'; title?: string }
  /** Waited too long for a read with no result (AIV-P1-705). */
  | { status: 'not_read'; retrySourceId?: string; title?: string }
  /** `retrySourceId`: the CV whose read failed, for "Try again" (AIV-P1-134); absent when a retry would be refused. */
  /** `unreadable`: the file itself gave nothing to read (AIV-P1-776), so the step is to ask for another CV. */
  | { status: 'needs_look'; retrySourceId?: string; title?: string; unreadable?: true }
  | { status: 'mentions'; mustHaves: { name: string; mention: 'mentioned' | 'not_mentioned' | 'cannot_tell' }[] };

export type InboxRow = {
  personId: string;
  name: string | null;
  /** Every way they arrived, first arrival first, each once. */
  sources: Source[];
  /** The job shown, the best fit: their strongest first pass among jobs with an approved scoring guide, ties to the
   * latest arrival (AIV-P1-022). */
  jobId: string;
  jobTitle: string;
  /** How many jobs they have a live application on (AIV-P1-527): removed and withdrawn ones do not count. */
  jobs: number;
  /** In several jobs, every application came with a CV and all of them are the same CV (AIV-P1-022). */
  sameCv: boolean;
  /** The application on the job shown (the best fit), and every new application of theirs (AIV-P1-023). */
  applicationId: string;
  applicationIds: string[];
  firstPass: RowFirstPass;
  /** Only with no first pass; absent with no CV, or with no must-have to look for. */
  cv?: RowCv;
  /** Their latest submission to a client on any of those jobs, or null: "Already submitted, 3 Nov". */
  submittedAt: Date | null;
  /** Their latest arrival, the tie-break after the first pass. */
  latest: Date;
  /** A CV of theirs could not be read automatically, or failed: a person reads it (AIV-P1-267). */
  needsLook: boolean;
  /**
   * They answered the evidence request on the job shown (AIV-P1-276): the row says "Answered your request: review the
   * answer" instead of asking for evidence again.
   */
  answered: boolean;
  /** Their open evidence request on the job shown, as the one status chip (AIV-P2-163); absent with none. */
  request?: RequestState;
  /** A new application brought them back from the archive (AIV-P2-140): "Was archived on 3 Dec 2026". */
  wasArchivedAt?: Date;
};

export type InboxData = {
  rows: InboxRow[];
  /** "Worth your time today", in row order: the assessment contract's `worthYourTime`. */
  worth: string[];
  /** The open jobs, where CVs can be added. */
  jobs?: { id: string; title: string }[];
};

const requestOf = (job: Pick<InboxJob, 'requests'>, personId: string) => {
  const request = job.requests?.get(personId);
  return request ? { request } : {};
};

/** What the page loads per job: its new applications and their first passes. */
export type InboxJob = {
  id: string;
  title: string;
  applications: NewApplication[];
  firstPasses: JobFirstPasses;
  /** The people whose CV for this job a person must read (unreadable or failed); absent: none. */
  needsLook?: ReadonlySet<string>;
  /** The people who answered this job's open evidence request (AIV-P1-276); absent: none. */
  answered?: ReadonlySet<string>;
  /** Each open request's status chip on this job, by person (AIV-P2-163); absent: none read. */
  requests?: ReadonlyMap<string, RequestState>;
  /** The approved scoring guide's competency names by id, for the must-haves' names; absent: they are numbered. */
  competencyNames?: ReadonlyMap<string, string>;
  /** What each unassessed person's CV says (AIV-P2-159), by person. */
  cv?: ReadonlyMap<string, RowCv>;
};

const backed = (row: Pick<InboxRow, 'firstPass'>) => (row.firstPass.status === 'done' ? row.firstPass.backed : -1);
// A job still waiting for its scoring guide ranks below one whose first pass is merely not run yet: best fit is only
// among jobs with an approved guide.
const rank = (row: InboxRow) => (row.firstPass.status === 'awaiting_rubric' ? -2 : backed(row));
export const mentionedCount = ({ cv }: Pick<InboxRow, 'cv'>) =>
  cv?.status === 'mentions' ? cv.mustHaves.filter((m) => m.mention === 'mentioned').length : 0;
// Unassessed people tie on rank, so the must-haves their CV mentions order them next (AIV-P2-159), then newest.
const stronger = (a: InboxRow, b: InboxRow) =>
  rank(b) - rank(a) ||
  mentionedCount(b) - mentionedCount(a) ||
  b.latest.getTime() - a.latest.getTime() ||
  a.personId.localeCompare(b.personId);
// AIV-P2-164: the Inbox is a to-do list, so a CV that arrived and is not assessed yet (held, or its first pass still
// running) comes before the first passes, never pages below them. A job still waiting for its guide stays last.
const inboxOrder = (a: InboxRow, b: InboxRow) =>
  Number(b.firstPass.status === 'pending') - Number(a.firstPass.status === 'pending') || stronger(a, b);
const latestOf = (dates: (Date | null)[]) => {
  const times = dates.filter((d) => d !== null).map((d) => d.getTime());
  return times.length > 0 ? new Date(Math.max(...times)) : null;
};

// Every application carries a CV hash, and there is only one hash among them all.
const sameCv = (applications: NewApplication[]) => {
  const hashes = applications.map((a) => new Set(a.arrivals.flatMap((r) => (r.cvHash ? [r.cvHash] : []))));
  return hashes.every((h) => h.size > 0) && new Set(hashes.flatMap((h) => [...h])).size === 1;
};

const shown = (
  firstPasses: JobFirstPasses,
  candidateId: string,
  names: ReadonlyMap<string, string> | undefined,
): RowFirstPass => {
  if (firstPasses.status === 'awaiting_rubric') return { status: 'awaiting_rubric' };
  const found: FirstPass | undefined = firstPasses.firstPasses.find((f) => f.candidateId === candidateId);
  return found
    ? {
        status: 'done',
        backed: found.backed,
        of: found.mustHaves.length,
        mustHaves: found.mustHaves.map((m) => ({ name: names?.get(m.competencyId) ?? null, status: m.status })),
        nextStep: found.nextStep,
        restsOn: found.restsOn,
      }
    : { status: 'pending' };
};

/**
 * Folds each job's new applications into one row per person, under their strongest first pass: not assessed yet first,
 * then strongest first.
 * `worthYourTime` is the assessment contract's rule, passed in so this stays free of module code.
 */
export function toInbox(
  jobs: readonly InboxJob[],
  worthYourTime: <T extends { backed: number }>(rows: readonly T[]) => T[],
  live: Readonly<Record<string, number>> = {},
): InboxData {
  const byPerson = new Map<string, { row: InboxRow; application: NewApplication }[]>();
  for (const job of jobs)
    for (const application of job.applications) {
      // Intake always returns an arrival; the guard keeps the latest-arrival max below off an empty list.
      if (application.arrivals.length === 0) continue;
      const firstPass = shown(job.firstPasses, application.personId, job.competencyNames);
      const cv = firstPass.status === 'done' ? undefined : job.cv?.get(application.personId);
      const row: InboxRow = {
        personId: application.personId,
        name: application.displayName,
        sources: [],
        jobId: job.id,
        jobTitle: job.title,
        jobs: 0,
        sameCv: false,
        applicationId: application.applicationId,
        applicationIds: [],
        firstPass,
        ...(cv && { cv }),
        submittedAt: null,
        latest: new Date(Math.max(...application.arrivals.map((a) => a.receivedAt.getTime()))),
        needsLook: job.needsLook?.has(application.personId) ?? false,
        answered: job.answered?.has(application.personId) ?? false,
        ...requestOf(job, application.personId),
        ...(application.wasArchivedAt && { wasArchivedAt: application.wasArchivedAt }),
      };
      byPerson.set(application.personId, [...(byPerson.get(application.personId) ?? []), { row, application }]);
    }
  const rows = [...byPerson.values()]
    .map((entries) => {
      const best = entries.map((e) => e.row).toSorted(stronger)[0] as InboxRow;
      const arrivals = entries
        .flatMap((e) => e.application.arrivals)
        .toSorted((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
      const submittedAt = latestOf(entries.map((e) => e.application.submittedToClientAt));
      // Submitted to a client on any job, even after the first pass ran: check before a second submission.
      // shortcut: a submitted person with no first pass yet gets the flag but no next step; give the row a "Check before
      // acting" step of its own if pilot recruiters act on such rows.
      const firstPass: RowFirstPass =
        submittedAt && best.firstPass.status === 'done'
          ? { ...best.firstPass, nextStep: 'check_before_acting' }
          : best.firstPass;
      return {
        ...best,
        sources: [...new Set(arrivals.map((a) => a.source))],
        // The person's live applications in every job (AIV-P1-527), at least the new ones listed here.
        jobs: Math.max(live[best.personId] ?? 0, entries.length),
        sameCv: entries.length > 1 && sameCv(entries.map((e) => e.application)),
        applicationIds: entries.map((e) => e.application.applicationId),
        firstPass,
        submittedAt,
        latest: new Date(Math.max(...entries.map((e) => e.row.latest.getTime()))),
        needsLook: entries.some((e) => e.row.needsLook),
      };
    })
    .toSorted(inboxOrder);
  return {
    jobs: jobs.map(({ id, title }) => ({ id, title })),
    rows,
    worth: worthYourTime(rows.map((row) => ({ personId: row.personId, backed: backed(row) }))).map((r) => r.personId),
  };
}

/** The first pass asks for evidence or a work sample. */
const asksForEvidence = (row: Pick<InboxRow, 'firstPass'>) =>
  row.firstPass.status === 'done' &&
  (row.firstPass.nextStep === 'request_evidence' || row.firstPass.nextStep === 'request_work_sample');

/** AIV-P1-276: they answered the request, so the step is to review the answer, never to ask again. */
export const reviewsAnswer = (row: Pick<InboxRow, 'firstPass' | 'answered'>) => row.answered && asksForEvidence(row);

/** A CV is still being read: the page refreshes until none is, so the row becomes the person (AIV-P1-705). */
export const anyReading = (rows: readonly Pick<InboxRow, 'cv'>[]) => rows.some((row) => row.cv?.status === 'reading');

/** The rows a view lists, in the Inbox's order. */
export function rowsInView(data: InboxData, view: View): InboxRow[] {
  switch (view) {
    case 'worth': {
      const worth = new Set(data.worth);
      return data.rows.filter((row) => worth.has(row.personId));
    }
    case 'needsEvidence':
      return data.rows.filter((row) => asksForEvidence(row) && !row.answered);
    case 'needsLook':
      return data.rows.filter((row) => row.needsLook);
    case 'severalJobs':
      return data.rows.filter((row) => row.jobs > 1);
    case 'submitted':
      return data.rows.filter((row) => row.submittedAt !== null);
    case 'everyone':
      return data.rows;
  }
}

/** AIV-P1-333: the views with people in them, and the open one even when empty (a move may have just emptied it). */
/** The people who arrived by `source` (a person may have several arrivals), or everyone for null. Filters only; never ranks (AGENTS.md 1.5). */
export const rowsFromSource = (rows: InboxRow[], source: Source | null): InboxRow[] =>
  source ? rows.filter((row) => row.sources.includes(source)) : rows;

/** The sources present among the Inbox's people, for the filter's options. */
export const sourcesIn = (data: InboxData): Source[] => [...new Set(data.rows.flatMap((row) => row.sources))];

export const shownViews = (data: InboxData, open: View): View[] =>
  VIEWS.filter((view) => view === open || rowsInView(data, view).length > 0);

const COLUMNS = ['person', 'appliedTo', 'firstPass', 'restsOn', 'flags', 'nextStep'] as const;
type Column = (typeof COLUMNS)[number];

// What a row draws in each column: "What it rests on" and the next step only once its first pass ran.
const drawsIn: Record<Column, (row: InboxRow) => boolean> = {
  person: () => true,
  appliedTo: () => true,
  firstPass: () => true,
  restsOn: (row) => row.firstPass.status === 'done',
  flags: (row) => row.jobs > 1 || row.submittedAt !== null || row.wasArchivedAt !== undefined,
  nextStep: (row) => row.firstPass.status === 'done',
};

/** AIV-P1-333: the columns some shown row draws something in; with no row, every column, under the empty message. */
export const shownColumns = (rows: readonly InboxRow[]): Column[] =>
  COLUMNS.filter((column) => rows.length === 0 || rows.some(drawsIn[column]));

/** A view from the URL; anything else is "Everyone", the artboard's default. */
export const parseView = (value: string | null): View =>
  (VIEWS as readonly string[]).includes(value ?? '') ? (value as View) : 'everyone';
