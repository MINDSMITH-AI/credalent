import type { NewPlatformEntry, PlatformAction } from '@credalent/audit';
import { gulfDay } from '@credalent/i18n/gulf-day';
import { VAT_COUNTRY } from '../domain/workspaceSubscription.ts';
import {
  checkRule,
  countriesOn,
  isIsoDay,
  latestOf,
  reasonOf,
  treatmentOn,
  VatError,
  type VatCountry,
  type VatRecord,
  type VatRule,
  type VatTreatment,
} from '../domain/vat.ts';

/** The master over one transaction, with the platform audit write in it. */
export type VatStore = {
  /** One save at a time, so the second finds the version moved on (`stale`). Held until commit. */
  lock(): Promise<void>;
  /** Every rule of every published version. */
  rules(): Promise<VatRecord[]>;
  /** Publishes the next version holding this one rule. */
  publish(
    rule: VatRule,
    by: { operatorId: string; reason: string; at: Date },
  ): Promise<{ version: number; versionId: string }>;
  /** The platform audit log, in this transaction (last statement before commit, AGENTS.md 3.6). */
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};

export type Ports = {
  inTransaction<T>(work: (store: VatStore) => Promise<T>): Promise<T>;
  now: () => Date;
};

/** An operator's change: the id comes from the session; `expectedVersion` is the version the page showed. */
export type VatChange = { operatorId: string; reason: string; expectedVersion: number };
export type AddCountryInput = VatChange & { rule: Omit<VatRule, 'retired'> };
export type AddRateInput = VatChange & { countryKey: string } & Pick<VatRule, 'treatment' | 'rateBp' | 'effectiveFrom'>;
export type RetireCountryInput = VatChange & { countryKey: string };

const versionOf = (rules: VatTreatment[]) => rules.reduce((max, r) => Math.max(max, r.version), 0);

// Platform audit values are strings, numbers, booleans and null only.
const valuesOf = (r: VatRule, version?: number) => ({
  countryKey: r.countryKey,
  countryLabel: r.label,
  vatTreatment: r.treatment,
  vatRateBp: r.rateBp,
  vatCurrency: r.currency,
  effectiveFrom: r.effectiveFrom,
  vatRetired: r.retired,
  ...(version === undefined ? {} : { vatVersion: version }),
});

/** The country's latest rule, which must exist and not be retired. */
const live = (rules: VatTreatment[], countryKey: string) => {
  const latest = latestOf(rules, countryKey);
  if (!latest) throw new VatError('not_found');
  if (latest.retired) throw new VatError('retired');
  return latest;
};

/**
 * SAFETY: Credalent's own country keeps a rate: every customer with no billing details, and candidate Plus, is billed in
 * it, and a retirement can never be taken back.
 */
const notHome = (countryKey: string) => {
  if (countryKey === VAT_COUNTRY) throw new VatError('home_country');
};

export function vatUseCases({ inTransaction, now }: Ports) {
  // The day an invoice carries (invoices.ts): a rate that starts "tomorrow" can never start on a day already billed.
  const today = () => gulfDay(now());

  /** Publishes the one rule `build` makes as the next version; the audit write is the last statement. */
  const change = (
    action: PlatformAction,
    { operatorId, reason: raw, expectedVersion }: VatChange,
    build: (rules: VatTreatment[], today: string) => { rule: VatRule; before?: VatRule },
  ) => {
    const reason = reasonOf(raw);
    return inTransaction(async (store) => {
      await store.lock();
      const rules = await store.rules();
      if (versionOf(rules) !== expectedVersion) throw new VatError('stale');
      const { rule, before } = build(rules, today());
      const published = await store.publish(rule, { operatorId, reason, at: now() });
      await store.recordPlatform({
        actorId: operatorId,
        action,
        subject: { type: 'vat_version', id: published.versionId },
        note: reason,
        ...(before && { before: valuesOf(before) }),
        after: valuesOf(rule, published.version),
      });
    });
  };

  return {
    /** What applies today and what starts later, and every rule, which is the history. */
    async list(): Promise<{ version: number; countries: VatCountry[]; rules: VatRecord[] }> {
      const rules = await inTransaction((store) => store.rules());
      return { version: versionOf(rules), countries: countriesOn(rules, today()), rules };
    },

    /** What an invoice for a supply on `supplyDate` (a Gulf calendar day, `YYYY-MM-DD`) stores: null when no rule had started. */
    vatTreatmentFor: async (countryKey: string, supplyDate: string): Promise<VatTreatment | null> => {
      if (!isIsoDay(supplyDate)) throw new VatError('date_invalid');
      return treatmentOn(await inTransaction((store) => store.rules()), countryKey, supplyDate);
    },

    addCountry: (input: AddCountryInput) =>
      change('vat.country_added', input, (rules, day) => {
        const rule = checkRule({ ...input.rule, retired: false }, day);
        if (latestOf(rules, rule.countryKey)) throw new VatError('key_taken');
        return { rule };
      }),

    addRate: (input: AddRateInput) =>
      change('vat.rate_added', input, (rules, day) => {
        if (input.treatment === 'reverse_charge') notHome(input.countryKey);
        const before = live(rules, input.countryKey);
        const rule = checkRule(
          { ...before, treatment: input.treatment, rateBp: input.rateBp, effectiveFrom: input.effectiveFrom },
          day,
        );
        // An invoice may already have gone out today at today's rate.
        if (rule.effectiveFrom === day) throw new VatError('date_not_after_today');
        return { rule, before };
      }),

    retireCountry: (input: RetireCountryInput) =>
      change('vat.country_retired', input, (rules, day) => {
        notHome(input.countryKey);
        const before = live(rules, input.countryKey);
        return { rule: { ...before, retired: true, effectiveFrom: day }, before };
      }),
  };
}
