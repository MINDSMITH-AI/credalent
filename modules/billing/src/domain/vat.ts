// Master data for countries and VAT (AIV-P5-074): a country is data, not code. Rules are only ever added, each in the
// next published version, so a country or rate change never alters an invoice that stored the version it read.
import { MIN_REASON_LENGTH } from './feature.ts';

export const VAT_TREATMENTS = ['standard', 'reverse_charge'] as const;
export type VatTreatmentKind = (typeof VAT_TREATMENTS)[number];

/** 10000 basis points is 100%; 500 is the UAE's 5%. */
export const MAX_RATE_BP = 10_000;

export type VatErrorCode =
  | 'key_invalid'
  | 'key_taken'
  | 'label_required'
  | 'treatment_invalid'
  | 'rate_invalid'
  | 'currency_invalid'
  | 'date_invalid'
  | 'date_in_past'
  | 'reason_required'
  | 'not_found'
  | 'retired'
  | 'stale';

export class VatError extends Error {
  readonly code: VatErrorCode;
  constructor(code: VatErrorCode) {
    super(code);
    this.name = 'VatError';
    this.code = code;
  }
}

/** One country's treatment from `effectiveFrom` (a UTC date, `YYYY-MM-DD`). `rateBp` is null for reverse charge. */
export type VatRule = {
  countryKey: string;
  label: string;
  treatment: VatTreatmentKind;
  rateBp: number | null;
  currency: string;
  effectiveFrom: string;
  retired: boolean;
};

/** A rule with the published version that added it: what an invoice stores. */
export type VatTreatment = VatRule & { version: number; versionId: string };

export const reasonOf = (raw: string): string => {
  const reason = raw.trim();
  if (reason.length < MIN_REASON_LENGTH) throw new VatError('reason_required');
  return reason;
};

// shortcut: the key and currency are checked by shape, not against the ISO 3166-1 and 4217 lists; add the lists when an
// operator typo that fits the shape ("xx") becomes a real risk.
const COUNTRY_KEY = /^[a-z]{2}$/;
const CURRENCY = /^[A-Z]{3}$/;

/** A real calendar day as `YYYY-MM-DD`: "2026-02-30" and "2026-1-5" are not. */
export function isIsoDay(day: string): boolean {
  const parsed = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

/** Checks a rule an operator adds. `today` is the injected clock's UTC date; a rule never starts in the past. */
export function checkRule(rule: VatRule, today: string): VatRule {
  if (!COUNTRY_KEY.test(rule.countryKey)) throw new VatError('key_invalid');
  const label = rule.label.trim();
  if (!label) throw new VatError('label_required');
  if (!VAT_TREATMENTS.includes(rule.treatment)) throw new VatError('treatment_invalid');
  const { rateBp } = rule;
  const rateOk =
    rule.treatment === 'reverse_charge'
      ? rateBp === null
      : rateBp !== null && Number.isInteger(rateBp) && rateBp >= 0 && rateBp <= MAX_RATE_BP;
  if (!rateOk) throw new VatError('rate_invalid');
  if (!CURRENCY.test(rule.currency)) throw new VatError('currency_invalid');
  if (!isIsoDay(rule.effectiveFrom)) throw new VatError('date_invalid');
  if (rule.effectiveFrom < today) throw new VatError('date_in_past');
  return { ...rule, label };
}

/** The latest rule of a country by start date, then version; null when the country is not in the master. */
export function latestOf<T extends VatRule & { version: number }>(rules: T[], countryKey: string): T | null {
  return newest(rules.filter((r) => r.countryKey === countryKey));
}

/** What applies to a supply on `supplyDate`: the newest rule already started, retired or not; null before the first. */
export function treatmentOn<T extends VatRule & { version: number }>(
  rules: T[],
  countryKey: string,
  supplyDate: string,
): T | null {
  return newest(rules.filter((r) => r.countryKey === countryKey && r.effectiveFrom <= supplyDate));
}

// A retirement is permanent and always dated today, so once one has started it outranks every other rule, including a
// rate scheduled for later; otherwise the newest start date wins, then the later version.
const newest = <T extends VatRule & { version: number }>(rules: T[]): T | null => {
  const retired = rules.filter((r) => r.retired);
  return (retired.length > 0 ? retired : rules).reduce<T | null>(
    (best, r) =>
      !best ||
      r.effectiveFrom > best.effectiveFrom ||
      (r.effectiveFrom === best.effectiveFrom && r.version > best.version)
        ? r
        : best,
    null,
  );
};
