import {
  formatMetric,
  type MetricKey,
  type MetricReading,
  type MetricValue,
  type ThinCompetency,
} from '@credalent/insights';
import { z } from 'zod';
import type { Desk } from '@/features/desk/domain/desk.ts';

export { formatMetric, type MetricKey, type MetricReading, type MetricValue, type ThinCompetency };

/**
 * The value a supporting card shows: the observed figure, else the projection, else the baseline, else none. Hiring owner
 * hours with nothing observed or projected is missing data: never the baseline in its place (AIV-P1-491).
 */
export function shownValue(reading: MetricReading): MetricValue {
  const { actual, projection, baseline } = reading;
  if (actual.value !== null) return actual;
  if (projection.value !== null) return projection;
  return baseline.value !== null && reading.key !== 'hiring_manager_hours_per_hire'
    ? baseline
    : { basis: 'not_yet_available', value: null };
}

/** A thin competency with the names of the top-ranked candidates its real work does not back yet (whom to ask). */
export type ThinRow = ThinCompetency & { candidates: { candidateId: string; name: string | null }[] };

/** A thin row's key: its job and competency. */
export const thinKey = (row: Pick<ThinCompetency, 'jobId' | 'competencyId'>) => `${row.jobId}:${row.competencyId}`;

/** Thin rows shown under each job before "Show all". */
export const THIN_PER_JOB = 10;

/** The thin rows under their job, in the order the jobs first appear (open jobs only: insights lists no other). */
export function groupByJob(rows: readonly ThinRow[]) {
  const groups = new Map<string, { jobId: string; jobTitle: string; rows: ThinRow[] }>();
  for (const row of rows) {
    const group = groups.get(row.jobId) ?? { jobId: row.jobId, jobTitle: row.jobTitle, rows: [] };
    group.rows.push(row);
    groups.set(row.jobId, group);
  }
  return [...groups.values()];
}

/** The anchor of a job's group, which the summary links to. */
export const thinGroupId = (jobId: string) => `thin-job-${jobId}`;

/** The North Star card, the supporting metrics and the thin evidence, or the error they share when insights failed. */
export type Metrics =
  | {
      status: 'ready';
      northStar: MetricReading;
      passLine: MetricValue;
      /** The figures count the reader's groups' jobs only (a recruiter in a group): the page says "Your group's jobs". */
      groupJobsOnly?: boolean;
      supporting: MetricReading[];
      declined: number;
      thin: ThinRow[];
    }
  | { status: 'error' };

/** The value dashboard as the server hands it to the browser: plain data. */
export type ValueDashboard = {
  /** "4 open jobs, 1 draft, no completed hires yet. As of 17 Nov 2026." */
  headline: { open: number; drafts: number; asOf: Date };
  metrics: Metrics;
  /** Undecided decision packs, oldest job first: the time to decision row's next step opens the first. */
  waitingPacks: { jobId: string; packId: string }[];
  /** The open jobs' interview rounds, as the Interviews page reads them: what the projection note rests on. */
  rounds: Rounds;
  /** "Needs a human decision": My desk's own list (AIV-P1-326), so the two never disagree; null with no workspace. */
  desk: Pick<Desk, 'you' | 'answered' | 'clientsReceived'> | null;
};

/** Open jobs with an interview scheduled or under way, and open jobs whose interviews are all held. */
export type Rounds = { underWay: number; held: number };

/** `MetricValue.basis` as the shared `ValueBasis` marker names it. */
export const basisKind = (value: MetricValue): 'observed' | 'baseline' | 'projection' | 'not-available' =>
  value.basis === 'not_yet_available' ? 'not-available' : value.basis;

/** How many hires the North Star rests on: its observed sample's `of`, 0 before the first. */
export const hiresOf = (northStar: MetricReading) =>
  northStar.actual.basis === 'observed' ? (northStar.actual.sample?.of ?? 0) : 0;

/** The baseline's place among the North Star's bars, in whole percent of the longest; 0 with no figure. */
export function barWidths(values: readonly MetricValue[]): number[] {
  const max = Math.max(0, ...values.map((v) => v.value ?? 0));
  return values.map((v) => (max === 0 || v.value === null ? 0 : Math.round((v.value / max) * 100)));
}

/** "About half the typical interview load": the projection against the baseline, in words. */
export function projectionFraction(projection: MetricValue, baseline: MetricValue) {
  if (projection.value === null || baseline.value === null || baseline.value === 0) return null;
  const ratio = projection.value / baseline.value;
  if (ratio < 0.3) return 'quarter';
  if (ratio < 0.42) return 'third';
  if (ratio < 0.6) return 'half';
  if (ratio < 0.7) return 'two_thirds';
  if (ratio < 0.9) return 'three_quarters';
  if (ratio < 1.1) return 'same';
  return 'more';
}

/**
 * What the North Star's "What it means." says about the projection (AIV-P1-326), from the real interview state, so it
 * never says no round is under way while the Interviews page shows one: the projection against the baseline and the
 * interviews it rests on; or, before insights has counted any, that rounds are under way (or held) and the projection
 * follows; or, with no interview on an open job, that there is none.
 */
export type ProjectionNote =
  | {
      key: 'projection';
      fraction: NonNullable<ReturnType<typeof projectionFraction>>;
      interviews: number;
      /** Of `interviews`, the ones already held (AIV-P1-E23); the rest were scheduled, a later cancelled one included. */
      held: number;
      jobs: number;
    }
  | { key: 'counting'; state: 'under_way' | 'held'; jobs: number }
  | { key: 'none' };

export function projectionNote(projection: MetricValue, baseline: MetricValue, rounds: Rounds): ProjectionNote {
  const fraction = projectionFraction(projection, baseline);
  if (fraction && projection.basis === 'projection' && projection.sample?.held !== undefined)
    return {
      key: 'projection',
      fraction,
      interviews: projection.sample.n,
      held: projection.sample.held,
      jobs: projection.sample.of,
    };
  if (rounds.underWay > 0) return { key: 'counting', state: 'under_way', jobs: rounds.underWay };
  if (rounds.held > 0) return { key: 'counting', state: 'held', jobs: rounds.held };
  return { key: 'none' };
}

/** What a supporting metric's row points to: an i18n key under `value.supporting.next`, a count and where it opens. */
export type NextStep = { key: string; count?: number; href?: string };

export function nextStep(
  reading: MetricReading,
  context: { declined: number; thin: number; waitingPacks: ValueDashboard['waitingPacks'] },
): NextStep {
  switch (reading.key) {
    case 'shortlist_acceptance_rate':
      return context.declined > 0 ? { key: 'reviewDeclined', count: context.declined } : { key: 'none' };
    case 'evidence_coverage':
      return context.thin > 0 ? { key: 'closeThin', count: context.thin, href: '#thin-evidence' } : { key: 'none' };
    case 'time_to_decision': {
      const [first] = context.waitingPacks;
      if (!first) return { key: 'none' };
      const count = context.waitingPacks.length;
      // One pack opens itself; several open the packs list, narrowed to the waiting ones.
      return {
        key: 'packsWaiting',
        count,
        href: count === 1 ? `/app/jobs/${first.jobId}/packs/${first.packId}` : '/app/packs?decision=waiting',
      };
    }
    default:
      // With no hiring owner interview on the hire, the figure is missing after a hire too (AIV-P1-785).
      return reading.actual.basis === 'not_yet_available' && reading.actual.note !== 'no_owner_interview'
        ? { key: 'afterFirstHire' }
        : { key: 'none' };
  }
}

/** An illustrative baseline is approximate: every page writes it "about 18" (`value.about`), one way (AIV-P1-326). */
export const isApproximate = (value: MetricValue) =>
  value.basis === 'baseline' && value.note === 'illustrative_baseline';

/** The figure, or null when there is none: the page then shows "Not yet available", never a 0. */
export const figure = (key: MetricKey, value: MetricValue) => formatMetric(key, value, 'en');

/** "Add your baseline": a positive number and where it came from (the insights contract checks it again). */
export const baselineFormSchema = z.object({
  value: z.coerce.number<string>().positive().max(10_000),
  source: z.string().trim().min(1).max(200),
});
export type BaselineForm = { value: string; source: string };
export type BaselineErrors = Partial<Record<keyof BaselineForm, true>>;

export function baselineErrors(form: BaselineForm): BaselineErrors {
  const result = baselineFormSchema.safeParse(form);
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((issue) => [issue.path[0], true]));
}

export type SaveBaselineResult = { ok: true } | { ok: false; error: 'invalid' | 'failed' };

/** The "Add your baseline" dialog as its controller hands it to the card. */
export type BaselineView = {
  open: boolean;
  onOpenChange(open: boolean): void;
  values: BaselineForm;
  onChange(field: keyof BaselineForm, value: string): void;
  errors: BaselineErrors;
  pending: boolean;
  failed: boolean;
  onSave(): Promise<void>;
};
