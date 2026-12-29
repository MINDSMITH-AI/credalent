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
  | 'date_not_after_today'
  | 'reason_required'
  | 'not_found'
  | 'home_country'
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

/** One country's treatment from `effectiveFrom` (a Gulf calendar day, `YYYY-MM-DD`). `rateBp` is null for reverse charge. */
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

/** A rule with who published it, when and why: the console's history. `publishedBy` is an opaque id, or `system:seed`. */
export type VatRecord = VatTreatment & { publishedBy: string; publishedAt: Date; reason: string };

/** One line of the console's list: what applies today, or what starts later. */
export type VatCountry = VatTreatment & { status: 'active' | 'scheduled' | 'retired' };

export const reasonOf = (raw: string): string => {
  const reason = raw.trim();
  if (reason.length < MIN_REASON_LENGTH) throw new VatError('reason_required');
  return reason;
};

// ISO 3166-1 alpha-2, the assigned codes only: "uk", "eu" and "xx" are not countries.
const COUNTRY_KEYS: ReadonlySet<string> = new Set(
  `
  ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by
  bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk
  fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir
  is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk
  ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm
  pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf
  tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw
  `
    .trim()
    .split(/\s+/),
);
const regions = new Intl.DisplayNames(['en'], { type: 'region' });
/** Every country an operator can add, by key, with its English name. */
export const countryNames = (): Record<string, string> =>
  Object.fromEntries([...COUNTRY_KEYS].map((key) => [key, regions.of(key.toUpperCase()) ?? key]));

// shortcut: the currency is checked by shape, not against ISO 4217; the console sends AED only, so add the list when it
// offers a second currency.
const CURRENCY = /^[A-Z]{3}$/;

/** A real calendar day as `YYYY-MM-DD`: "2026-02-30" and "2026-1-5" are not. */
export function isIsoDay(day: string): boolean {
  const parsed = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}

/** Checks a rule an operator adds. `today` is the injected clock's Gulf day; a rule never starts in the past. */
export function checkRule(rule: VatRule, today: string): VatRule {
  if (!COUNTRY_KEYS.has(rule.countryKey)) throw new VatError('key_invalid');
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

/**
 * The console's list, by name: per country what applies on `today`, then each start still to come. A retired country is
 * one line, with the rule it had when it was retired.
 */
export function countriesOn<T extends VatTreatment>(rules: T[], today: string): VatCountry[] {
  const keys = [...new Set(rules.map((r) => r.countryKey))];
  return keys
    .flatMap((key): VatCountry[] => {
      const own = rules.filter((r) => r.countryKey === key);
      const retired = own.find((r) => r.retired);
      const live = own.filter((r) => !r.retired);
      const now = newest(live.filter((r) => r.effectiveFrom <= today));
      if (retired) return [{ ...(now ?? newest(live) ?? retired), version: retired.version, status: 'retired' }];
      const days = [...new Set(live.map((r) => r.effectiveFrom))].filter((day) => day > today).toSorted();
      return [
        ...(now ? [{ ...now, status: 'active' as const }] : []),
        ...days.flatMap((day) => {
          const next = newest(live.filter((r) => r.effectiveFrom === day));
          return next ? [{ ...next, status: 'scheduled' as const }] : [];
        }),
      ];
    })
    .toSorted((a, b) => a.label.localeCompare(b.label, 'en'));
}
