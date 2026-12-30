// Metrics that state their basis (AIV-P2-024, AGENTS.md 1.7). Pure: the counts come from the read models.

export const BASES = ['observed', 'baseline', 'projection', 'not_yet_available'] as const;
export type Basis = (typeof BASES)[number];

/** A note the page shows with the value, as an i18n key under `insights.note`. */
export type MetricNote = 'small_sample' | 'illustrative_baseline' | 'no_owner_interview';

/**
 * A figure and its basis. The union makes a number without a basis, and a figure while there is none ("not yet
 * available" is null, never 0), impossible to build. `sample` is the count the figure rests on: `n` of `of`.
 */
export type MetricValue =
  | { basis: 'not_yet_available'; value: null; /** Why, where it is not simply "nothing yet". */ note?: MetricNote }
  | {
      basis: Exclude<Basis, 'not_yet_available'>;
      value: number;
      /** `held`: how many of `n` interviews were already held, where the page says so (the North Star's projection). */
      sample?: { n: number; of: number; held?: number };
      note?: MetricNote;
      /** A baseline the workspace entered: where it came from, in their words. */
      source?: string;
    };

/** One metric as the pages read it: the workspace's own figure, the baseline it is compared with, and the estimate. */
export type MetricReading = { key: MetricKey; actual: MetricValue; baseline: MetricValue; projection: MetricValue };

/** How long an interview holds its interviewer: the interviews module's clash window (`INTERVIEW_MINUTES`). */
const INTERVIEW_HOURS = 1;

/** Below this many in the sample, an observed figure says "Small sample". */
export const MIN_SAMPLE = 10;

/**
 * Below this many decided packs, the time to decision says "Small sample". Lower than MIN_SAMPLE: a decision closes a
 * whole pack, so a workspace reaches five long before ten assessed people.
 */
const MIN_DECISIONS = 5;

export const NOT_YET_AVAILABLE = { basis: 'not_yet_available', value: null } as const satisfies MetricValue;

export const METRIC_KEYS = [
  'interviews_per_completed_hire',
  'shortlist_acceptance_rate',
  // AIV-P2-026: the supporting metrics.
  'evidence_coverage',
  'time_to_decision',
  'candidates_interviewed_per_completed_hire',
  'hiring_manager_hours_per_hire',
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

/** The counts behind interviews per completed hire, from `insights.interview` and `insights.hire`. */
export type HireCounts = {
  /** Hires completed in the workspace. */
  hires: number;
  /** Interviews held on jobs with at least one completed hire. */
  interviewsOnHiredJobs: number;
  /** Jobs with an interview scheduled or held and no completed hire yet: their rounds are under way. */
  jobsUnderWay: number;
  /** Interviews scheduled or held on those jobs. */
  interviewsOnJobsUnderWay: number;
  /** Of those, the interviews already held (AIV-P1-E23); the rest were scheduled, a later cancelled one included. */
  heldOnJobsUnderWay: number;
  /** Distinct applications with an interview held on jobs with a completed hire (AIV-P2-026). */
  candidatesOnHiredJobs: number;
  /** Distinct applications with an interview scheduled or held on jobs under way. */
  candidatesOnJobsUnderWay: number;
  /** Interviews the job's hiring owner held on jobs with a completed hire. */
  ownerInterviewsOnHiredJobs: number;
  /** Interviews the job's hiring owner holds or held on jobs under way. */
  ownerInterviewsOnJobsUnderWay: number;
};

/** Decided packs and the median days from ready to their decision, from `insights.pack` and `shortlist_decision`. */
export type DecisionCounts = { decided: number; medianDays: number | null };

/** Every job with an approved rubric: the people assessed, and those with a competency backed by evidence (AIV-P1-326). */
export type CoverageCounts = { backed: number; assessed: number };

/**
 * The counts behind the shortlist acceptance rate, from `insights.shortlist_decision`. `declined` is the members the hiring owner did not advance and did not put on hold: held candidates are not declined. */
export type ShortlistCounts = { decided: number; accepted: number; declined: number };

export type Counts = {
  interviews_per_completed_hire: HireCounts;
  shortlist_acceptance_rate: ShortlistCounts;
  evidence_coverage: CoverageCounts;
  time_to_decision: DecisionCounts;
  candidates_interviewed_per_completed_hire: HireCounts;
  hiring_manager_hours_per_hire: HireCounts;
};

type Definition<K extends MetricKey> = {
  format: 'number' | 'percent' | 'days' | 'hours';
  /** Shown as the baseline until the workspace enters its own, labelled illustrative; null: no baseline at all. */
  illustrativeBaseline: number | null;
  actual(counts: Counts[K]): MetricValue;
  projection(counts: Counts[K]): MetricValue;
};

/** `n / of` as a figure with its sample, or not yet available when nothing was counted. */
const measured = (basis: 'observed' | 'projection', n: number, of: number): MetricValue => {
  if (of === 0) return NOT_YET_AVAILABLE;
  const value: MetricValue = { basis, value: n / of, sample: { n, of } };
  return basis === 'observed' && of < MIN_SAMPLE ? { ...value, note: 'small_sample' } : value;
};

export const METRICS: { [K in MetricKey]: Definition<K> } = {
  // The North Star (PRODUCT.md): interviews held on hired jobs / hires completed. Observed only once a hire completes.
  // Projection: interviews scheduled or held on jobs whose rounds are under way / those jobs.
  // shortcut: the projection counts one hire per job and keeps a scheduled interview that was later cancelled (no
  // cancellation event yet); count openings and cancellations when the jobs and interviews modules publish them.
  interviews_per_completed_hire: {
    format: 'number',
    illustrativeBaseline: 18,
    actual: (c) => measured('observed', c.interviewsOnHiredJobs, c.hires),
    // With how many were held, so the page can say the figure is not only what the Interviews page lists (AIV-P1-E23).
    projection: (c) => {
      const value = measured('projection', c.interviewsOnJobsUnderWay, c.jobsUnderWay);
      return value.basis === 'projection' && value.sample
        ? { ...value, sample: { ...value.sample, held: c.heldOnJobsUnderWay } }
        : value;
    },
  },
  // Submitted candidates the hiring manager agreed to interview: pack members decided `advance` / members decided, on jobs
  // that had a hiring owner.
  shortlist_acceptance_rate: {
    format: 'percent',
    illustrativeBaseline: null,
    actual: (c) => measured('observed', c.accepted, c.decided),
    projection: () => NOT_YET_AVAILABLE,
  },
  // "Evidence found" (AIV-P1-326): assessed people with a competency backed by evidence / people assessed, on every job
  // with an approved scoring guide, as the Jobs list counts them; its sample is "5 of 8".
  evidence_coverage: {
    format: 'percent',
    illustrativeBaseline: null,
    actual: (c) => measured('observed', c.backed, c.assessed),
    projection: () => NOT_YET_AVAILABLE,
  },
  // Shortlist to go or no-go: the median days from a pack made ready to its decision; its sample is the decided packs.
  time_to_decision: {
    format: 'days',
    illustrativeBaseline: null,
    // Under MIN_DECISIONS decided packs it says "Small sample" (AIV-P1-491).
    actual: (c) =>
      c.medianDays === null || c.decided === 0
        ? NOT_YET_AVAILABLE
        : {
            basis: 'observed',
            value: c.medianDays,
            sample: { n: c.decided, of: c.decided },
            ...(c.decided < MIN_DECISIONS && { note: 'small_sample' as const }),
          },
    projection: () => NOT_YET_AVAILABLE,
  },
  // Distinct candidates interviewed on hired jobs / hires; projection as the North Star's, one hire per job.
  candidates_interviewed_per_completed_hire: {
    format: 'number',
    illustrativeBaseline: 8,
    actual: (c) => measured('observed', c.candidatesOnHiredJobs, c.hires),
    projection: (c) => measured('projection', c.candidatesOnJobsUnderWay, c.jobsUnderWay),
  },
  // The hiring owner's interview hours per hire, at INTERVIEW_HOURS each.
  // shortcut: counts only the interviews the hiring owner holds, at one hour each (the interviews module's clash
  // window), not their review time; count it when the decision pack records time spent.
  hiring_manager_hours_per_hire: {
    format: 'hours',
    illustrativeBaseline: 24,
    // No interview by a hiring owner is missing data, not 0 hours (AGENTS.md 1.7, AIV-P1-491); the note says so only once
    // a hire completed (before that nothing is missing yet), and says "no interview", as assignment is not read here.
    actual: (c) =>
      c.ownerInterviewsOnHiredJobs === 0
        ? c.hires > 0
          ? { ...NOT_YET_AVAILABLE, note: 'no_owner_interview' }
          : NOT_YET_AVAILABLE
        : measured('observed', c.ownerInterviewsOnHiredJobs * INTERVIEW_HOURS, c.hires),
    projection: (c) =>
      c.ownerInterviewsOnJobsUnderWay === 0
        ? NOT_YET_AVAILABLE
        : measured('projection', c.ownerInterviewsOnJobsUnderWay * INTERVIEW_HOURS, c.jobsUnderWay),
  },
};

/** The workspace's own baseline wins; otherwise the illustrative one, labelled so; otherwise none. */
export function baselineOf(key: MetricKey, entered: { value: number; source: string } | null): MetricValue {
  if (entered) return { basis: 'baseline', value: entered.value, source: entered.source };
  const illustrative = METRICS[key].illustrativeBaseline;
  return illustrative === null
    ? NOT_YET_AVAILABLE
    : { basis: 'baseline', value: illustrative, note: 'illustrative_baseline' };
}

export function readMetric<K extends MetricKey>(
  key: K,
  counts: Counts[K],
  entered: { value: number; source: string } | null,
): MetricReading {
  const definition: Definition<K> = METRICS[key];
  return {
    key,
    actual: definition.actual(counts),
    baseline: baselineOf(key, entered),
    projection: definition.projection(counts),
  };
}

/**
 * The figure as text ("78%", "9.5", "24 h"), or null when there is none: the page then shows the "Not yet available"
 * marker, never a 0. An illustrative baseline is approximate: the page words it ("about 18", AIV-P1-326), every one the
 * same way, so it is never marked here.
 */
export function formatMetric(key: MetricKey, metric: MetricValue, locale = 'en'): string | null {
  if (metric.value === null) return null;
  const { format } = METRICS[key];
  const text = new Intl.NumberFormat(locale, {
    ...(format === 'percent' && { style: 'percent' }),
    ...(format === 'days' && { style: 'unit', unit: 'day', unitDisplay: 'long' }),
    maximumFractionDigits: format === 'number' || format === 'hours' ? 1 : 0,
  }).format(metric.value);
  return format === 'hours' ? `${text} h` : text;
}
