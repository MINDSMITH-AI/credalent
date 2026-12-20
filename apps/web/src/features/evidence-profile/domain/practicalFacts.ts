import {
  practicalFactsSchema,
  type FactField,
  type PracticalFacts,
  type SalaryView,
  type Shift,
  type StoredPracticalFacts,
} from '@credalent/intake';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { z } from 'zod';

// AIV-P2-163: the "Practical facts" panel on the profile. Pure; the intake module holds the rules, the job scope and the
// audit. Practical facts are for a person: nothing here reaches the score, the ranking or the AI.

export { LOCATION_MAX, NOTICE_MAX_DAYS, RIGHT_TO_WORK, SALARY_CURRENCIES, SHIFTS } from '@credalent/intake';

/** What the page hands the panel: plain data, decided on the server. */
export type PracticalFactsData = {
  applicationId: string;
  /** Null when nothing is recorded. */
  facts: StoredPracticalFacts | null;
  /** The salary expectation against the job's band. */
  band: SalaryView;
  /** Admins and recruiters (`candidate.create`); intake checks it again. */
  canEdit: boolean;
};

/** The dialog's fields as typed: amounts in major units ("35000"), yes or no as "yes", "no" or "" (not given). */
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
const number = (typed: string) => (typed.trim() === '' ? null : Number(typed));
// Major to minor units; more than two decimals stays fractional, so the schema refuses it (AGENTS.md 3.8).
const minor = (typed: string) => (typed.trim() === '' ? null : Number((Number(typed) * 100).toFixed(6)));

/** The stored facts as the dialog shows them, empty where not given. */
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

/** What the dialog sends: both amounts empty is no salary expectation; one alone is refused by the schema. */
export const factsOfDraft = (draft: FactsDraft) => ({
  salary:
    draft.salary.min.trim() === '' && draft.salary.max.trim() === ''
      ? null
      : { minMinor: minor(draft.salary.min), maxMinor: minor(draft.salary.max), currency: draft.salary.currency },
  negotiable: yesNoOf(draft.negotiable),
  noticeDays: number(draft.noticeDays),
  rightToWork: draft.rightToWork === '' ? null : draft.rightToWork,
  location: draft.location,
  canWorkFromJobLocation: yesNoOf(draft.canWorkFromJobLocation),
  // React Hook Form gives one checkbox's value as a string and none as false.
  shifts: ([] as unknown[]).concat(draft.shifts || []),
});

/** The dialog's resolver: the draft as typed, then the intake schema the server checks again (AGENTS.md 3.7). */
export const factsDraftSchema = z
  .custom<FactsDraft>()
  // Unknown: the draft's numbers may be null or fractional here, and the schema refuses what it must.
  .transform((draft): unknown => factsOfDraft(draft))
  .pipe(practicalFactsSchema);

/** The server action's input: the application and the facts, by the same schema. */
export const setFactsInputSchema = z.strictObject({ applicationId: z.uuid(), facts: practicalFactsSchema });

/** A refused save names the field and its message's i18n key, never the value; 'failed' is anything else. */
export type FactsResult =
  { ok: true } | { ok: false; error: 'invalid'; field: string; message: string } | { ok: false; error: 'failed' };

/** Whether nothing at all is recorded: the panel reads its empty line. */
export const noneGiven = (facts: PracticalFacts | null) =>
  !facts ||
  (Object.entries(facts) as [string, unknown][]).every(
    ([, value]) => value === null || (Array.isArray(value) && value.length === 0),
  );

/** The panel's rows, in form order. */
export const FACT_ROWS = [
  'salary',
  'negotiable',
  'noticeDays',
  'rightToWork',
  'location',
  'canWorkFromJobLocation',
  'shifts',
] as const satisfies readonly FactField[];

/** The dialog, built by the controller hook; the component only renders it. */
export type FactsView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  register: UseFormRegister<FactsDraft>;
  /** Each refused field's message key, by field name (`salary`, `noticeDays`). */
  errors: Partial<Record<keyof FactsDraft, string>>;
  pending: boolean;
  /** The last save failed: nothing changed. */
  failed: boolean;
  onSubmit: () => Promise<void>;
};

type ErrorNode = { message?: unknown } | undefined;
const messageIn = (node: ErrorNode) => (typeof node?.message === 'string' && node.message ? node.message : undefined);

/** The message key of each refused top-level field (a salary's from its first refused part), from React Hook Form. */
export function errorKeys(errors: FieldErrors<FactsDraft>): FactsView['errors'] {
  return Object.fromEntries(
    Object.entries(errors).flatMap(([field, node]) => {
      // One level down: `salary.maxMinor`, `shifts.0`; never into `ref`, the DOM element.
      const parts = node && typeof node === 'object' ? Object.entries(node).filter(([key]) => key !== 'ref') : [];
      const message =
        messageIn(node as ErrorNode) ??
        parts
          .map(([, part]) => (part && typeof part === 'object' ? messageIn(part as ErrorNode) : undefined))
          .find(Boolean);
      return message ? [[field, message]] : [];
    }),
  );
}
