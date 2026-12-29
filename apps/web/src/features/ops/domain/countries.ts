// Countries and VAT in the console (AIV-P5-074). Pure: no React, no I/O (ADR-003). The rules come from the server as plain
// data; nothing of the billing module's code is needed in the browser, so only its types are imported.
import type { VatCountry, VatErrorCode, VatRecord, VatTreatmentKind } from '@credalent/billing';
import { z } from 'zod';
import { reasonReady } from './workspaces.ts';

export const COUNTRIES_PAGE = '/ops/billing/countries';
export const ROWS_PER_PAGE = 10;

export type VatRuleWords = Pick<VatRecord, 'treatment' | 'rateBp'>;
export type CountryRow = VatRuleWords &
  Pick<VatCountry, 'countryKey' | 'label' | 'currency' | 'effectiveFrom' | 'version' | 'status'>;
/** What the row's actions are for: a country's first line. A start still to come, and a retired country, have none. */
export type ListedCountry = CountryRow & { changeable: boolean };
/** Credalent's own country always has a rate: it is never retired nor reverse charge (the server refuses both). */
export const HOME_COUNTRY = 'ae';
export type ChangeKind = 'added' | 'rate' | 'retired';
export type CountryChange = {
  version: number;
  at: Date;
  /** Null for the launch data; an empty name for an operator who is gone. */
  who: string | null;
  kind: ChangeKind;
  country: string;
  reason: string;
};

export function listed(countries: readonly CountryRow[]): ListedCountry[] {
  const seen = new Set<string>();
  // Field by field: this goes to the browser, and a stored rule also names its publisher.
  return countries.map(({ countryKey, label, treatment, rateBp, currency, effectiveFrom, version, status }) => {
    const first = !seen.has(countryKey);
    seen.add(countryKey);
    return {
      countryKey,
      label,
      treatment,
      rateBp,
      currency,
      effectiveFrom,
      version,
      status,
      changeable: first && status !== 'retired',
    };
  });
}

/** Every change, newest first. A country's first version added it, and a version is one change to one country. */
export function historyOf(rules: readonly (VatRecord & { publisher: string | null })[]): CountryChange[] {
  const added = new Set<string>();
  return rules
    .toSorted((a, b) => a.version - b.version)
    .map((rule) => {
      const first = !added.has(rule.countryKey);
      added.add(rule.countryKey);
      return {
        version: rule.version,
        at: rule.publishedAt,
        who: rule.publisher,
        kind: rule.retired ? ('retired' as const) : first ? ('added' as const) : ('rate' as const),
        country: rule.label,
        reason: rule.reason,
      };
    })
    .toReversed();
}

export type CountryChoice = { kind: 'add' } | { kind: 'rate' | 'retire'; countryKey: string };
export type CountryField = 'countryKey' | 'rate' | 'effectiveFrom' | 'reason';
export type CountryValues = Record<CountryField, string> & { treatment: VatTreatmentKind };
export type CountryError =
  'code' | 'unknown' | 'taken' | 'rate' | 'tooHigh' | 'date' | 'past' | 'after' | 'reason' | 'failed';
export type CountryErrors = Partial<Record<CountryField, CountryError>>;

export const EMPTY_VALUES: CountryValues = {
  countryKey: '',
  treatment: 'standard',
  rate: '',
  effectiveFrom: '',
  reason: '',
};
export const countryKeyOf = (typed: string) => typed.trim().toLowerCase();

/** "5", "5.5" or "12.25" in basis points; null for anything else. */
const basisPoints = (typed: string) =>
  /^\d{1,4}(\.\d{1,2})?$/.test(typed.trim()) ? Math.round(Number(typed.trim()) * 100) : null;

// What the browser may send: never the country's name, its currency or a version of its own. The master checks it again.
const change = {
  expectedVersion: z.int().min(0),
  countryKey: z.string().regex(/^[a-z]{2}$/),
  reason: z.string().max(500),
};
export const countryRuleSchema = z.strictObject({
  ...change,
  treatment: z.enum(['standard', 'reverse_charge']),
  rateBp: z.int().nullable(),
  effectiveFrom: z.iso.date(),
});
export const retireCountrySchema = z.strictObject(change);
export type CountryRuleRequest = z.infer<typeof countryRuleSchema>;
export type RetireCountryRequest = z.infer<typeof retireCountrySchema>;

/** Who saved first, for the message that says this change was not saved. */
export type StaleBy = { name: string | null; version: number; at: Date };
export type CountryResult = { ok: true } | { ok: false; error: VatErrorCode; by?: StaleBy };

/** Where a refusal of the master is said; null for one no field can answer. */
export const FIELD_OF: Partial<Record<VatErrorCode, [CountryField, CountryError]>> = {
  key_invalid: ['countryKey', 'unknown'],
  key_taken: ['countryKey', 'taken'],
  rate_invalid: ['rate', 'rate'],
  date_invalid: ['effectiveFrom', 'date'],
  date_in_past: ['effectiveFrom', 'past'],
  date_not_after_today: ['effectiveFrom', 'after'],
  reason_required: ['reason', 'reason'],
};

export type CountryRequest = Omit<CountryRuleRequest, 'expectedVersion'>;

/** The form as a request, or what to correct in it. */
export function checkCountry(
  choice: CountryChoice,
  values: CountryValues,
  { names, taken, today }: { names: Record<string, string>; taken: ReadonlySet<string>; today: string },
): { ok: true; request: CountryRequest } | { ok: false; errors: CountryErrors } {
  const errors: CountryErrors = {};
  const countryKey = choice.kind === 'add' ? countryKeyOf(values.countryKey) : choice.countryKey;
  if (choice.kind === 'add') {
    if (!/^[a-z]{2}$/.test(countryKey)) errors.countryKey = 'code';
    else if (taken.has(countryKey)) errors.countryKey = 'taken';
    else if (!names[countryKey]) errors.countryKey = 'unknown';
  }
  const rateBp = values.treatment === 'standard' ? basisPoints(values.rate) : null;
  if (choice.kind !== 'retire') {
    if (values.treatment === 'standard' && rateBp === null) errors.rate = 'rate';
    if (rateBp !== null && rateBp > 10_000) errors.rate = 'tooHigh';
    if (!z.iso.date().safeParse(values.effectiveFrom).success) errors.effectiveFrom = 'date';
    else if (choice.kind === 'rate' && values.effectiveFrom <= today) errors.effectiveFrom = 'after';
    else if (values.effectiveFrom < today) errors.effectiveFrom = 'past';
  }
  if (!reasonReady(values.reason)) errors.reason = 'reason';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    request: {
      countryKey,
      treatment: values.treatment,
      rateBp,
      effectiveFrom: choice.kind === 'retire' ? today : values.effectiveFrom,
      reason: values.reason.trim(),
    },
  };
}

export type CountriesPage = {
  rows: ListedCountry[];
  history: CountryChange[];
  version: number;
  /** Every country that can be added, by code. */
  names: Record<string, string>;
  /** Credalent's own day, in the Gulf. */
  today: string;
  /** The signed-in operator, for "Saved by". */
  operator: string | null;
};
type Paged<Row> = { rows: Row[]; page: number; total: number; onPage: (page: number) => void };
export type CountriesView = {
  step: 'list' | 'form' | 'preview';
  countries: Paged<ListedCountry>;
  history: Paged<CountryChange>;
  /** The change that was just saved, for the message that says so. */
  done: { status: 'active' | 'scheduled' | 'retired'; country: string; version: number; date: string } | null;
  choice: CountryChoice;
  /** The country's own line; null while adding one. */
  current: ListedCountry | null;
  /** The country's starts still to come, which retiring it drops. */
  scheduled: ListedCountry[];
  /** The country's name, as soon as its code is known. */
  name: string | null;
  values: CountryValues;
  errors: CountryErrors;
  /** What Save sends. */
  request: CountryRequest | null;
  nextVersion: number;
  today: string;
  operator: string | null;
  saving: boolean;
  failed: boolean;
  staleBy: StaleBy | null;
  onOpen: (choice: CountryChoice) => void;
  onChange: (field: CountryField | 'treatment', value: string) => void;
  onCancel: () => void;
  onPreview: () => void;
  onBack: () => void;
  onSave: () => void;
  onLoadLatest: () => void;
};
