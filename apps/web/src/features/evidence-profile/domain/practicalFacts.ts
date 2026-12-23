import {
  practicalFactsSchema,
  type FactField,
  type PracticalFacts,
  type SalaryView,
  type StoredPracticalFacts,
} from '@credalent/intake';
import type { FieldErrors, UseFormRegister, UseFormRegisterReturn } from 'react-hook-form';
import { z } from 'zod';
import { factsOfDraft, type FactsDraft } from '@/features/candidate-apply/domain/practicalDetails.ts';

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
  /** The one salary amount's field (AIV-P1-723): typing it sets both ends of the stored range. */
  salaryAmount: UseFormRegisterReturn<'salary.min'>;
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
