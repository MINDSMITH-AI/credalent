import { INTERVIEW_STATUSES } from '@credalent/interviews';
import { z } from 'zod';
import type { InterviewRow } from './interviews.ts';

// AIV-P1-713: the global Interviews page's tabs and filters. Pure. The filters that reach the URL (and so the origin
// token) are opaque ids and fixed values only; the candidate search is state in the browser tab and never leaves it
// (AGENTS.md 1.2), so `Filters` has no field for it and `applyFilters` takes it apart.

/** The tab values are the URL's too (`?tab=scorecards-due`). */
export const TABS = ['all', 'today', 'upcoming', 'to-schedule', 'scorecards-due', 'completed', 'cancelled'] as const;
export type Tab = (typeof TABS)[number];
/** A job's own tab has no "Today": what is on today reads Upcoming there. */
export const JOB_TABS = ['to-schedule', 'upcoming', 'scorecards-due', 'completed', 'cancelled'] as const;
export type Scope = 'all' | 'job';
const tabsOf = (scope: Scope): readonly Tab[] => (scope === 'job' ? JOB_TABS : TABS);
/** The tab a URL value names; an unknown one, or one the scope has no tab for, is null: the default opens. */
export const parseTab = (value: unknown, scope: Scope = 'all'): Tab | null =>
  tabsOf(scope).find((tab) => tab === value) ?? null;

/** The filter keys the URL and the origin token may hold. */
export const FILTER_KEYS = ['job', 'interviewer', 'round', 'status'] as const;

export const FiltersSchema = z.strictObject({
  job: z.uuid().optional(),
  interviewer: z.uuid().optional(),
  round: z.coerce.number().int().min(1).max(20).optional(),
  status: z.enum(INTERVIEW_STATUSES).optional(),
});
export type Filters = z.infer<typeof FiltersSchema>;

/** The filters in `params`; a value that is not an id or a fixed value is dropped, never kept as text. */
export function parseFilters(params: { get(name: string): string | null }): Filters {
  const out: Filters = {};
  for (const key of FILTER_KEYS) {
    const value = params.get(key);
    if (value === null) continue;
    const one = FiltersSchema.safeParse({ [key]: value });
    if (one.success) Object.assign(out, one.data);
  }
  return out;
}

// shortcut: the status filter narrows across every tab, so a status outside the open tab leaves that tab empty (with
// "Clear filters" offered); derive the status choices from the tab when people trip on it.
export const hasFilters = (filters: Filters, search: string) => Object.keys(filters).length > 0 || search.trim() !== '';

/** Rows that pass every filter; `search` matches part of the candidate's name, in this tab only. */
export function applyFilters<R extends InterviewRow>(rows: R[], filters: Filters, search = ''): R[] {
  const needle = search.trim().toLocaleLowerCase();
  return rows.filter(
    (row) =>
      (!filters.job || row.jobId === filters.job) &&
      (!filters.interviewer || row.interviewerUserId === filters.interviewer) &&
      (!filters.round || row.round === filters.round) &&
      (!filters.status || row.status === filters.status) &&
      (!needle || (row.candidate ?? '').toLocaleLowerCase().includes(needle)),
  );
}

function tabOf(row: Pick<InterviewRow, 'status' | 'today'>, scope: Scope): Tab {
  if (row.status === 'to_schedule') return 'to-schedule';
  if (row.status === 'scorecard_due') return 'scorecards-due';
  return scope === 'all' && (row.status === 'in_progress' || row.today) ? 'today' : 'upcoming';
}

type Lists = { ongoing: InterviewRow[]; completed: InterviewRow[]; cancelled: InterviewRow[] };

/** Every tab's rows; the most overdue scorecard comes first so it is easy to find. */
export function splitTabs({ ongoing, completed, cancelled }: Lists, scope: Scope = 'all'): Record<Tab, InterviewRow[]> {
  const out: Record<Tab, InterviewRow[]> = {
    all: ongoing,
    today: [],
    upcoming: [],
    'to-schedule': [],
    'scorecards-due': [],
    completed,
    cancelled,
  };
  for (const row of ongoing) out[tabOf(row, scope)].push(row);
  out['scorecards-due'] = out['scorecards-due'].toSorted((a, b) => (b.dueDays ?? 0) - (a.dueDays ?? 0));
  return out;
}

/** The tab to open on: a job's first with rows; the global page's All, or Completed when nothing is ongoing (AIV-P1-321). */
export const firstTab = (by: Record<Tab, InterviewRow[]>, scope: Scope = 'all'): Tab =>
  scope === 'job'
    ? (JOB_TABS.find((tab) => by[tab].length > 0) ?? 'to-schedule')
    : by.all.length === 0 && by.completed.length > 0
      ? 'completed'
      : 'all';

/** The tabs drawn: Cancelled only once there is one. */
export const shownTabs = (by: Record<Tab, InterviewRow[]>, scope: Scope = 'all') =>
  tabsOf(scope).filter((tab) => tab !== 'cancelled' || by.cancelled.length > 0);

/** The job filter only when it names a job among the member's own rows: an unknown or ungranted id is dropped. */
export function knownFilters(filters: Filters, jobs: { value: string }[]): Filters {
  if (!filters.job || jobs.some((job) => job.value === filters.job)) return filters;
  return FiltersSchema.parse(Object.fromEntries(Object.entries(filters).filter(([key]) => key !== 'job')));
}

/** The job's Interviews tab, where "Open job workspace" and a row's job link go (RX-Interviews.dc.html). */
export const jobInterviewsPath = (jobId: string) => `/app/jobs/${jobId}/interviews`;

/** What the filter bar draws and calls: the controller's view model (hooks/useInterviewFiltersController). */
export type InterviewFiltersView = {
  filters: Filters;
  search: string;
  active: boolean;
  onFilter: (key: keyof Filters, value: string) => void;
  onSearch: (search: string) => void;
  onClear: () => void;
};

/** The distinct jobs, rounds and interviewers among `rows`: the only choices the filters offer. */
export function filterOptions(rows: InterviewRow[]) {
  const jobs = new Map<string, string>();
  const interviewers = new Map<string, string | null>();
  const rounds = new Map<number, string | null>();
  for (const row of rows) {
    jobs.set(row.jobId, row.job);
    interviewers.set(row.interviewerUserId, row.interviewer);
    rounds.set(row.round, row.roundName);
  }
  return {
    jobs: [...jobs].map(([value, label]) => ({ value, label })).toSorted((a, b) => a.label.localeCompare(b.label)),
    interviewers: [...interviewers].map(([value, label]) => ({ value, label })),
    rounds: [...rounds].map(([round, name]) => ({ round, name })).toSorted((a, b) => a.round - b.round),
  };
}
