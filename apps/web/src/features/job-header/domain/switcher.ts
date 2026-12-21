import { LOCKED_BEFORE_APPROVAL, jobPageHref, type JobPage } from './jobHeader.ts';

/** A job the member may switch to (AIV-P1-712): the jobs the Jobs list shows, so never one they cannot reach. */
export type SwitchJob = { id: string; title: string; approved: boolean; closed: boolean };

/** Where a switch lands: the same step when the destination has it open, else the nearest open one and why. */
export type SwitchTarget = { page: JobPage; lockedFrom: JobPage | null };

/**
 * Keeps the equivalent step (Senior AI Engineer / Interviews to QA Automation Engineer / Interviews). A step that needs an
 * approved scoring guide falls back to the Scoring guide, and `lockedFrom` says which step it stood for. With no step
 * (the job's own page) it opens where the Jobs list would.
 */
export function switchTarget(current: JobPage | null, to: Pick<SwitchJob, 'approved'>): SwitchTarget {
  if (!current) return { page: to.approved ? 'candidates' : 'rubric', lockedFrom: null };
  if (!to.approved && LOCKED_BEFORE_APPROVAL.includes(current)) return { page: 'rubric', lockedFrom: current };
  return { page: current, lockedFrom: null };
}

/** The `?locked=` value is an allowlisted step name, never free text. */
export const lockedStep = (value: string | null) => LOCKED_BEFORE_APPROVAL.find((page) => page === value) ?? null;

/** No filter or other query of the page you left comes along: they belong to the job. */
export const switchHref = (jobId: string, { page, lockedFrom }: SwitchTarget) =>
  `${jobPageHref(jobId, page)}${lockedFrom ? `?locked=${lockedFrom}` : ''}`;

/** Search is by title, in the browser, and never leaves the component (it is not in the URL). */
export const findJobs = (jobs: readonly SwitchJob[], query: string) => {
  const needle = query.trim().toLocaleLowerCase();
  return jobs.filter((job) => job.title.toLocaleLowerCase().includes(needle));
};

/** Open jobs first, then closed ones, each by title. */
export const inSwitchOrder = (jobs: readonly SwitchJob[]) =>
  jobs.toSorted((a, b) => Number(a.closed) - Number(b.closed) || a.title.localeCompare(b.title));

/** What the switcher's dialog draws and calls: built by `useJobSwitcherController`. */
export type JobSwitcherView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  /** The jobs matching the search, in order. */
  shown: SwitchJob[];
  /** The option the input names as active (arrow keys). */
  active: number;
  onKeyDown: (event: { key: string; preventDefault: () => void }) => void;
  onPick: (job: SwitchJob) => void;
  /** The hidden link a pick clicks, so the unsaved-changes guard sees the navigation. */
  go: { current: HTMLAnchorElement | null };
  goHref: string;
};
