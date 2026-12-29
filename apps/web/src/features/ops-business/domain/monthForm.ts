// The Owner's monthly form (AIV-P2-223): typed text to the stored figures and back, without floating-point maths. Pure.
// The server action reads the same draft again; the browser's check is only a convenience.
import { COST_KEYS, monthSchema, SOURCES, type MonthFields } from '@credalent/ops';
import { z } from 'zod';
import { reasonReady } from '../../ops/domain/plans.ts';

export const GOAL_KEYS = ['salesMinor', 'profitMinor', 'newCompanies', 'lostCompanies'] as const;
export const COST_FIELDS = COST_KEYS.map((key) => `costs.${key}` as const);
export const SPEND_FIELDS = SOURCES.map((key) => `spend.${key}` as const);
export const GOAL_FIELDS = GOAL_KEYS.map((key) => `goals.${key}` as const);
export const MONTH_FIELD_IDS = [...COST_FIELDS, 'bank' as const, ...SPEND_FIELDS, ...GOAL_FIELDS];
export type FieldId = (typeof MONTH_FIELD_IDS)[number];

export const MAX_REASON_LENGTH = 500;
/** Every field must be sent: a missing one would save as "not entered". An unknown one is refused. */
export const monthDraftSchema = z.strictObject({
  month: z.string().max(7),
  values: z.record(z.enum(MONTH_FIELD_IDS), z.string().max(30)),
  reason: z.string().max(MAX_REASON_LENGTH),
});
export type MonthDraft = z.infer<typeof monthDraftSchema>;

export type MonthError =
  'amount' | 'signed' | 'count' | 'incomplete' | 'over_marketing' | 'reason' | 'month' | 'month_ahead';
export type MonthErrors = Partial<Record<FieldId | 'month' | 'reason', MonthError>>;
export type MonthSaveResult = { errors?: MonthErrors; error?: 'invalid' | 'failed' };

export const isMoney = (id: FieldId) => id !== 'goals.newCompanies' && id !== 'goals.lostCompanies';
/** The bank balance and the profit goal may be below zero. */
const isSigned = (id: FieldId) => id === 'bank' || id === 'goals.profitMinor';

// The bounds of `monthFieldsSchema`.
const MAX_FILS = 10_000_000_000;
const MAX_COUNT = 100_000;
const AMOUNT = /^(-)?(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/;

/** "1,234.56" AED to 123456 fils, from the digits alone; null when it is not an amount with at most two decimals. */
export function filsOf(text: string, signed = false): number | null {
  const match = AMOUNT.exec(text.trim());
  if (!match || (match[1] && !signed)) return null;
  const fils = Number((match[2] as string).replaceAll(',', '') + (match[3] ?? '').padEnd(2, '0'));
  return fils <= MAX_FILS ? (match[1] ? -fils : fils) || 0 : null;
}

/** Fils as the text a person types; `filsOf` reads it back exactly. */
export function aedText(fils: number): string {
  const size = Math.abs(fils);
  const rest = size % 100;
  return `${fils < 0 ? '-' : ''}${(size - rest) / 100}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}

/** A month's figures, or the parts of them a reader may see. */
type Figures = {
  costs: MonthFields['costs'];
  bankMinor: number | null;
  spend: MonthFields['spend'];
  goals: { [K in (typeof GOAL_KEYS)[number]]: number | null } | null;
};

export function valueAt(figures: Figures | undefined, id: FieldId): number | null {
  if (!figures) return null;
  if (id === 'bank') return figures.bankMinor;
  const [group, key] = id.split('.') as ['costs' | 'spend' | 'goals', string];
  return (figures[group] as Record<string, number | null> | null)?.[key] ?? null;
}

/** The form for a month, filled with what is stored for it. */
export function draftOf(month: string, stored?: Figures): MonthDraft {
  const text = (id: FieldId) => {
    const value = valueAt(stored, id);
    return value === null ? '' : isMoney(id) ? aedText(value) : String(value);
  };
  return {
    month,
    values: Object.fromEntries(MONTH_FIELD_IDS.map((id) => [id, text(id)])) as MonthDraft['values'],
    reason: '',
  };
}

/** What the draft would save, and what is wrong with it. Use `fields` only when `errors` is empty. */
export function readDraft({ month, values, reason }: MonthDraft): { fields: MonthFields; errors: MonthErrors } {
  const errors: MonthErrors = {};
  const read = (id: FieldId): number | null => {
    const text = values[id].trim();
    if (!text) return null;
    if (isMoney(id)) {
      const fils = filsOf(text, isSigned(id));
      if (fils === null) errors[id] = isSigned(id) ? 'signed' : 'amount';
      return fils;
    }
    const count = /^\d+$/.test(text) && Number(text) <= MAX_COUNT ? Number(text) : null;
    if (count === null) errors[id] = 'count';
    return count;
  };
  // Costs and goals are saved whole: all of them, or none (null, never 0).
  const group = (ids: readonly FieldId[]) => {
    const found = ids.map((id) => [id.split('.')[1] as string, read(id)] as const);
    const empty = ids.filter((id) => !values[id].trim());
    if (empty.length === ids.length) return null;
    for (const id of empty) errors[id] = 'incomplete';
    return Object.fromEntries(found);
  };
  const spent = SPEND_FIELDS.flatMap((id) => {
    const value = read(id);
    return value === null ? [] : [[id.split('.')[1] as string, value] as const];
  });
  const fields = {
    costs: group(COST_FIELDS),
    bankMinor: read('bank'),
    spend: spent.length > 0 ? Object.fromEntries(spent) : null,
    goals: group(GOAL_FIELDS),
  } as MonthFields;
  // The sources are a part of the sales and marketing cost, so together they cannot be more than it.
  const spentMinor = Object.values(fields.spend ?? {}).reduce((sum, fils) => sum + (fils ?? 0), 0);
  const marketing = fields.costs?.marketing;
  if (typeof marketing === 'number' && spentMinor > marketing) errors['costs.marketing'] ??= 'over_marketing';
  if (!monthSchema.safeParse(month).success) errors.month = 'month';
  if (!reasonReady(reason)) errors.reason = 'reason';
  return { fields, errors };
}

/** What saving would change, for the preview. */
export const changesOf = (stored: Figures | undefined, next: Figures) =>
  MONTH_FIELD_IDS.map((id) => ({ id, before: valueAt(stored, id), after: valueAt(next, id) })).filter(
    (change) => change.before !== change.after,
  );

/** What the form does, from `useMonthFormController`. */
export type MonthFormActions = {
  open: boolean;
  draft: MonthDraft;
  /** The months that can be picked, newest first. */
  monthOptions: string[];
  errors: MonthErrors;
  failure: NonNullable<MonthSaveResult['error']> | null;
  /** Null while editing; what saving would change while previewing. */
  preview: ReturnType<typeof changesOf> | null;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onMonth: (month: string) => void;
  onValue: (id: FieldId, text: string) => void;
  onReason: (text: string) => void;
  onReview: () => void;
  onBack: () => void;
  onSave: () => void;
};
