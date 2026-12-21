import { z } from 'zod';
import type { InterviewRow } from './interviews.ts';

// AIV-P1-713: the global Interviews page's tabs and filters. Pure. The filters that reach the URL (and so the origin
// token) are opaque ids and fixed values only; the candidate search is state in the browser tab and never leaves it
// (AGENTS.md 1.2), so `Filters` has no field for it and `applyFilters` takes it apart.

export const TABS = ['today', 'upcoming', 'to_schedule', 'due', 'completed', 'cancelled'] as const;
export type Tab = (typeof TABS)[number];
export const parseTab = (value: unknown): Tab | null => TABS.find((tab) => tab === value) ?? null;

const STATUSES = ['to_schedule', 'scheduled', 'in_progress', 'scorecard_due', 'completed', 'cancelled'] as const;

/** The filter keys the URL and the origin token may hold. */
export const FILTER_KEYS = ['job', 'interviewer', 'round', 'status'] as const;

export const FiltersSchema = z.strictObject({
  job: z.uuid().optional(),
  interviewer: z.uuid().optional(),
  round: z.coerce.number().int().min(1).max(20).optional(),
  status: z.enum(STATUSES).optional(),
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

/** Which tab a row belongs to: what is under way or on today, what is coming, no time yet, a scorecard overdue. */
export function tabOf(row: Pick<InterviewRow, 'status' | 'today'>, completed: boolean, cancelled: boolean): Tab {
  if (cancelled) return 'cancelled';
  if (completed) return 'completed';
  if (row.status === 'to_schedule') return 'to_schedule';
  if (row.status === 'scorecard_due') return 'due';
  return row.status === 'in_progress' || row.today ? 'today' : 'upcoming';
}

type Lists = { ongoing: InterviewRow[]; completed: InterviewRow[]; cancelled: InterviewRow[] };

/** Every tab's rows; the most overdue scorecard comes first in "due" so it is easy to find. */
export function splitTabs({ ongoing, completed, cancelled }: Lists): Record<Tab, InterviewRow[]> {
  const out: Record<Tab, InterviewRow[]> = { today: [], upcoming: [], to_schedule: [], due: [], completed, cancelled };
  for (const row of ongoing) out[tabOf(row, false, false)].push(row);
  out.due = out.due.toSorted((a, b) => (b.dueDays ?? 0) - (a.dueDays ?? 0));
  return out;
}

/** The tab to open on: the first with rows, in the order a day is worked. */
export const firstTab = (by: Record<Tab, InterviewRow[]>): Tab => TABS.find((tab) => by[tab].length > 0) ?? 'today';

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
