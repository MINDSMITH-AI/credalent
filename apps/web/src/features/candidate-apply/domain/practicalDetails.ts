import type { FactAsk } from '@credalent/evidence';
import { practicalFactsSchema, type PracticalFacts, type Shift } from '@credalent/intake';

// AIV-P2-163: practical facts as typed in a form: the candidate's "Practical details (optional)" on the apply page and
// the request form's block on the upload page, and the recruiter's facts dialog on the profile, which imports these.
// Pure. Every field may be left empty; nothing here is ever scored, and leaving a field empty never hides anyone. Never
// nationality, age, gender or a photo. They live in this candidate feature so the candidate site takes in no recruiter
// feature's code or messages (clientMessages.test.ts).

/**
 * The request form block's parts, in the order the upload page asks them: the evidence module's FACT_ASKS, held equal by
 * evidence-requests/domain/facts.test.ts (a copy, since a value import would bring that module's contracts in).
 */
export const FACT_PARTS = [
  'salary',
  'notice',
  'rightToWork',
  'location',
  'shifts',
] as const satisfies readonly FactAsk[];

// A typed number, null when empty; anything but plain digits ("1e3", "0x10") is NaN, which the schema refuses.
const DECIMAL = /^-?\d+(?:\.\d+)?$/;
/** A number as typed in a field: null when empty, NaN when not plain digits, for the schema to refuse. */
export const numberOf = (typed: string) =>
  typed.trim() === '' ? null : DECIMAL.test(typed.trim()) ? Number(typed) : Number.NaN;
// Major to minor units; more than two decimals stays fractional, so the schema refuses it (AGENTS.md 3.8).
const minor = (typed: string) => {
  const major = numberOf(typed);
  return major === null ? null : Number((major * 100).toFixed(6));
};
/**
 * A monthly salary expectation as typed in major units ("35000"), shared with the decision pack's member facts. The
 * forms ask one amount (AIV-P1-723): `max` is not shown and follows `min` as it is typed, so only a range recorded
 * earlier has two different ends. Both empty is none.
 */
export const salaryOf = <C extends string>(min: string, max: string, currency: C) =>
  min.trim() === '' && max.trim() === '' ? null : { minMinor: minor(min), maxMinor: minor(max), currency };

/** The fields as typed: amounts in major units ("35000"), yes or no as "yes", "no" or "" (not given). */
export type FactsDraft = {
  salary: { min: string; max: string; currency: 'AED' | 'SAR' };
  negotiable: '' | 'yes' | 'no';
  noticeDays: string;
  rightToWork: '' | 'yes' | 'needs_sponsorship';
  location: string;
  canWorkFromJobLocation: '' | 'yes' | 'no';
  shifts: Shift[];
};

const yesNoDraft = (value: boolean | null) => (value === null ? '' : value ? 'yes' : 'no');
const yesNoOf = (typed: string) => (typed === '' ? null : typed === 'yes');

/** Stored facts as the fields show them, empty where not given. */
export const factsDraft = (facts: PracticalFacts | null): FactsDraft => ({
  salary: {
    min: facts?.salary ? String(facts.salary.minMinor / 100) : '',
    max: facts?.salary ? String(facts.salary.maxMinor / 100) : '',
    currency: facts?.salary?.currency ?? 'AED',
  },
  negotiable: yesNoDraft(facts?.negotiable ?? null),
  noticeDays: facts?.noticeDays?.toString() ?? '',
  rightToWork: facts?.rightToWork ?? '',
  location: facts?.location ?? '',
  canWorkFromJobLocation: yesNoDraft(facts?.canWorkFromJobLocation ?? null),
  shifts: facts?.shifts ?? [],
});

/** What a form sends: an empty amount is no salary expectation. */
export const factsOfDraft = (draft: FactsDraft) => ({
  salary: salaryOf(draft.salary.min, draft.salary.max, draft.salary.currency),
  negotiable: yesNoOf(draft.negotiable),
  noticeDays: numberOf(draft.noticeDays),
  rightToWork: draft.rightToWork === '' ? null : draft.rightToWork,
  location: draft.location,
  canWorkFromJobLocation: yesNoOf(draft.canWorkFromJobLocation),
  // React Hook Form gives one checkbox's value as a string and none as false.
  shifts: ([] as unknown[]).concat(draft.shifts || []),
});

/** Every field empty: what the candidate's section starts from. */
export const NO_DETAILS: FactsDraft = factsDraft(null);

/** Each refused field's message key (a full i18n key, `applicationFacts.…`), by field: never the value (AGENTS.md 1.2). */
export type DetailsErrors = Partial<Record<keyof FactsDraft, string>>;

/** The facts the candidate typed, by intake's schema, or the first message of each field it refuses. */
export function detailsOf(
  draft: FactsDraft,
): { facts: PracticalFacts; errors: null } | { facts: null; errors: DetailsErrors } {
  const parsed = practicalFactsSchema.safeParse(factsOfDraft(draft));
  if (parsed.success) return { facts: parsed.data, errors: null };
  const errors: DetailsErrors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0] as keyof FactsDraft;
    errors[field] ??= issue.message;
  }
  return { facts: null, errors };
}
