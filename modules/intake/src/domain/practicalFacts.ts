// An application's practical facts (AIV-P2-163, from AIV-P2-107): salary expectation, notice period, right to work,
// location and shifts, for the job this application is to. For a person to read beside the evidence: never a score,
// never a filter that hides anyone, never read by assessment, ranking or AI (`facts-not-ranking`, AGENTS.md 1.5, 1.6).
// Never nationality, visa type, age, gender, marital status, a photo or any other protected trait.
// Candidate personal data (AGENTS.md 1.2): each message is an i18n key naming the field, never the value.
import { z } from 'zod';

export const NOTICE_MAX_DAYS = 180;
export const LOCATION_MAX = 80;
export const SALARY_CURRENCIES = ['AED', 'SAR'] as const;
export const RIGHT_TO_WORK = ['yes', 'needs_sponsorship'] as const;
export const SHIFTS = ['day', 'evening', 'night', 'weekend'] as const;
/** Who gave a value: the candidate (apply page, request form) or a member (the profile). */
export const FACT_SOURCES = ['candidate', 'recruiter'] as const;
export type FactSource = (typeof FACT_SOURCES)[number];
export type Shift = (typeof SHIFTS)[number];

const minor = z
  .number({ error: 'applicationFacts.salary.amount' })
  .int('applicationFacts.salary.amount')
  .positive('applicationFacts.salary.amount')
  // The columns are int4: a larger amount would fail in the database as a generic error, not this field's message.
  .max(2_147_483_647, 'applicationFacts.salary.amount');

/** A monthly range in integer minor units (AGENTS.md 3.8): `0 < minMinor <= maxMinor`. The decision pack's too. */
export const salarySchema = z
  .strictObject({
    minMinor: minor,
    maxMinor: minor,
    currency: z.enum(SALARY_CURRENCIES, { error: 'applicationFacts.salary.currency' }),
  })
  .refine((s) => s.minMinor <= s.maxMinor, { message: 'applicationFacts.salary.range', path: ['maxMinor'] });
export type Salary = z.output<typeof salarySchema>;

const yesNo = z.boolean({ error: 'applicationFacts.yesNo.invalid' }).nullable();

/** Every field may be not given: null, or no shifts. */
export const practicalFactsSchema = z.strictObject({
  salary: salarySchema.nullable(),
  /** "Negotiable" on the salary expectation. */
  negotiable: yesNo,
  /** Whole days; 0 reads "Available now". */
  noticeDays: z
    .number({ error: 'applicationFacts.notice.range' })
    .int('applicationFacts.notice.range')
    .min(0, 'applicationFacts.notice.range')
    .max(NOTICE_MAX_DAYS, 'applicationFacts.notice.range')
    .nullable(),
  /** Right to work where the job is. */
  rightToWork: z.enum(RIGHT_TO_WORK, { error: 'applicationFacts.rightToWork.invalid' }).nullable(),
  /** Trimmed; empty is not given. */
  location: z
    .string({ error: 'applicationFacts.location.max' })
    .trim()
    .max(LOCATION_MAX, 'applicationFacts.location.max')
    .nullable()
    .transform((s) => s || null),
  /** "Can work from the job's location". */
  canWorkFromJobLocation: yesNo,
  /** Any of SHIFTS, stored once each in SHIFTS order, so the same choice is never a change. */
  shifts: z
    .array(z.enum(SHIFTS, { error: 'applicationFacts.shifts.invalid' }))
    .transform((chosen) => SHIFTS.filter((s) => chosen.includes(s))),
});
export type PracticalFactsInput = z.input<typeof practicalFactsSchema>;
export type PracticalFacts = z.output<typeof practicalFactsSchema>;
export type FactField = keyof PracticalFacts;

export const NO_PRACTICAL_FACTS: PracticalFacts = {
  salary: null,
  negotiable: null,
  noticeDays: null,
  rightToWork: null,
  location: null,
  canWorkFromJobLocation: null,
  shifts: [],
};

/** Who gave each value that is given, and when (ISO): the latest value wins. */
export type FactSources = Partial<Record<FactField, { source: FactSource; by: string; at: string }>>;

/** The fields whose value differs between `before` and `after`, in form order: what the audit entry names. */
export const changedFactFields = (before: PracticalFacts, after: PracticalFacts): FactField[] =>
  (Object.keys(NO_PRACTICAL_FACTS) as FactField[]).filter(
    (f) => JSON.stringify(before[f]) !== JSON.stringify(after[f]),
  );

const notGiven = (value: unknown) => value === null || (Array.isArray(value) && value.length === 0);

/**
 * What the candidate gave laid over what is recorded: a field she left empty keeps its value (her silence never clears a
 * recruiter's note, and leaving a field empty never hides anyone).
 */
export const givenFacts = (before: PracticalFacts, given: PracticalFacts): PracticalFacts =>
  Object.fromEntries(
    (Object.keys(NO_PRACTICAL_FACTS) as FactField[]).map((f) => [f, notGiven(given[f]) ? before[f] : given[f]]),
  ) as PracticalFacts;

/** `sources` after a save: each changed field is now the saver's, and a field no longer given has no source. */
export function nextSources(
  sources: FactSources,
  after: PracticalFacts,
  changed: readonly FactField[],
  given: { source: FactSource; by: string; at: string },
): FactSources {
  const next: FactSources = { ...sources };
  for (const field of changed) {
    if (notGiven(after[field])) delete next[field];
    else next[field] = given;
  }
  return next;
}

/** How a salary expectation reads against the job's band. A view for a person: never a score, never hides anyone. */
export type SalaryView = 'within' | 'above_negotiable' | 'above' | 'not_comparable' | 'no_band' | 'not_given';

/**
 * The salary expectation against the job's band (`jobFacts.salary`): within when the expectation's minimum is at or
 * below the band's maximum. A yearly band is compared at one twelfth, in integers (the minimum times 12 against it);
 * another currency, or a band with no period or one other than month or year is not comparable; a job with no band says so.
 */
export function salaryAgainstBand(
  facts: Pick<PracticalFacts, 'salary' | 'negotiable'> | null,
  band: { maxMinor: number; currency: string; period?: string | undefined } | null | undefined,
): SalaryView {
  const salary = facts?.salary;
  if (!salary) return 'not_given';
  if (!band) return 'no_band';
  if (band.currency !== salary.currency) return 'not_comparable';
  const perYear = band.period === 'month' ? 12n : band.period === 'year' ? 1n : null;
  if (perYear === null) return 'not_comparable';
  // BigInt: a band amount may be any safe integer, and twelve times one is not.
  if (BigInt(salary.minMinor) * 12n <= BigInt(band.maxMinor) * perYear) return 'within';
  return facts.negotiable ? 'above_negotiable' : 'above';
}
