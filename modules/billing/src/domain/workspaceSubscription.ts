// Workspace subscriptions (AIV-P5-028): a platform record of what a workspace buys, started by an operator after a
// preview. Pure: no database, clock or Stripe. Money is integer minor units plus the ISO currency (AGENTS.md 3.8).
// Paying never changes ranking: nothing in assessment or ranking reads a subscription (AGENTS.md 1.8).
import { MIN_REASON_LENGTH, type Feature } from './feature.ts';
import type { Money, Plan } from './plan.ts';
import { SubscriptionError } from './subscriptionError.ts';
import { checkExtras, type AddOn, type Override } from './subscriptionExtras.ts';
import { isIsoDay, treatmentOn, type VatTreatment, type VatTreatmentKind } from './vat.ts';

export const SUBSCRIPTION_PERIODS = ['monthly', 'yearly'] as const;
export type SubscriptionPeriod = (typeof SUBSCRIPTION_PERIODS)[number];
/** Invoice only: a card on file needs Stripe (AIV-P4-004, AIV-P4-005), which is not built. */
export const PAYMENT_METHODS = ['invoice'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** "Invoice, due in 30 days" (artboard 2.5). */
export const INVOICE_DUE_DAYS = 30;
/** Where Credalent is, and where a customer is while its billing details name no other country. */
export const VAT_COUNTRY = 'ae';
/** A workspace of more members than this is a typo, not a customer. */
export const MAX_MEMBERS = 10_000;

export { SubscriptionError };
export type { SubscriptionErrorCode } from './subscriptionError.ts';

/** What an operator chooses for a workspace. The amount is never in it: the server computes it from the plan. */
export type WorkspaceSubscriptionFields = {
  workspaceId: string;
  planId: string;
  members: number;
  period: SubscriptionPeriod;
  /** A UTC day, `YYYY-MM-DD`. */
  startsOn: string;
  payment: PaymentMethod;
  /** Keys of features the plan offers as an add-on. */
  addOns: string[];
  overrides: Override[];
  /** Why, kept as the audit note (ADR-023 point 8). */
  reason: string;
};

/** The first invoice as the preview shows it: computed here, never read from a request. */
export type FirstInvoice = {
  planName: string;
  members: number;
  period: SubscriptionPeriod;
  /** The plan's price for the period, before VAT. */
  base: Money;
  /** Members above the plan's limit, at its extra member price; null when there are none. */
  extra: { count: number; amount: Money } | null;
  /** Each add-on's price for the period. */
  addOns: { key: string; label: string; amount: Money }[];
  /** Before VAT. */
  net: Money;
  /** The customer's country, by name, and how VAT applies there; the rate is 0 for reverse charge. */
  country: string;
  vatTreatment: VatTreatmentKind;
  vatRateBp: number;
  vat: Money;
  total: Money;
  /** The day the invoice falls due, a UTC day. */
  dueOn: string;
};

/** The subscription row; its add-ons and overrides are their own records. */
export type WorkspaceSubscription = Omit<WorkspaceSubscriptionFields, 'addOns' | 'overrides' | 'reason'> & {
  id: string;
  /** The version of the VAT master the rate came from, so a later change never alters this subscription. */
  vatVersionId: string;
  vatRateBp: number;
  /** The first UTC day it no longer counts, once an operator has ended it (AIV-P5-079); absent or null before. */
  endsOn?: string | null;
};

const isCount = (n: number, max: number) => Number.isInteger(n) && n >= 1 && n <= max;

/** The plan's price for a period, or null when the plan is not sold for it. */
export function priceFor(plan: Plan, period: SubscriptionPeriod): Money | null {
  if (period === 'monthly')
    return plan.period === 'monthly' || plan.period === 'monthly_and_yearly' ? plan.price : null;
  if (plan.period === 'yearly') return plan.price;
  return plan.period === 'monthly_and_yearly' ? plan.yearlyPrice : null;
}

export const addDays = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

// Half up on whole minor units, in integers: no float ever holds an amount.
export const divRound = (n: number, d: number) => Math.floor((2 * n + d) / (2 * d));

/** A reason for the audit note: at least 10 characters once trimmed, and no contact detail (see `holdsContact`). */
export function checkReason(text: string): string {
  const reason = text.trim();
  if (reason.length < MIN_REASON_LENGTH) throw new SubscriptionError('reason_required');
  if (holdsContact(reason)) throw new SubscriptionError('reason_has_contact');
  return reason;
}

/**
 * Checks the choice against the plan and computes the first invoice. Throws `SubscriptionError`: `plan_not_on_sale`
 * (a draft, or a candidate plan), `period_invalid` (the plan is not sold for it), `members_invalid`, `starts_on_invalid`
 * (not a real day, or before `today`), `payment_invalid`, `vat_missing` (no rule of the country started by the start day),
 * `reason_required`, `reason_has_contact`, and what `checkExtras` throws for an add-on or an override.
 */
export function checkWorkspaceSubscription(
  fields: WorkspaceSubscriptionFields,
  plan: Plan,
  vatRules: readonly VatTreatment[],
  today: string,
  master: readonly Feature[],
  country: string,
): { invoice: FirstInvoice; vat: VatTreatment; overrides: Override[]; addOns: AddOn[]; reason: string } {
  if (plan.audience !== 'workspace' || plan.status !== 'on_sale' || plan.deleted)
    throw new SubscriptionError('plan_not_on_sale');
  if (!(SUBSCRIPTION_PERIODS as readonly string[]).includes(fields.period))
    throw new SubscriptionError('period_invalid');
  const base = priceFor(plan, fields.period);
  if (!base) throw new SubscriptionError('period_invalid');
  if (!isCount(fields.members, MAX_MEMBERS)) throw new SubscriptionError('members_invalid');
  // Seats above the plan's limit are priced from its extra member price: a plan without one cannot take more.
  const extraCount =
    plan.membersIncluded === 'unlimited' ? 0 : Math.max(0, fields.members - (plan.membersIncluded ?? 0));
  if (extraCount > 0 && !plan.extraMember) throw new SubscriptionError('members_invalid');
  if (!isIsoDay(fields.startsOn) || fields.startsOn < today) throw new SubscriptionError('starts_on_invalid');
  if (!(PAYMENT_METHODS as readonly string[]).includes(fields.payment)) throw new SubscriptionError('payment_invalid');
  const vat = vatOn(vatRules, country, fields.startsOn);
  const { addOns, overrides } = checkExtras(fields, plan, master);
  const reason = checkReason(fields.reason);
  return { vat, addOns, overrides, reason, invoice: invoiceFor(plan, fields, addOns, vat, fields.startsOn) };
}

/**
 * The invoice one period of these terms makes, dated `from`: the one place an amount is computed. Throws `SubscriptionError`
 * (`period_invalid`, `members_invalid`, `vat_missing`).
 */
export function invoiceFor(
  plan: Plan,
  { members, period }: { members: number; period: SubscriptionPeriod },
  addOns: readonly AddOn[],
  vat: VatTreatment,
  from: string,
): FirstInvoice {
  const base = priceFor(plan, period);
  if (!base) throw new SubscriptionError('period_invalid');
  if (!isCount(members, MAX_MEMBERS)) throw new SubscriptionError('members_invalid');
  // Seats above the plan's limit are priced from its extra member price: a plan without one cannot take more.
  const extraCount = plan.membersIncluded === 'unlimited' ? 0 : Math.max(0, members - (plan.membersIncluded ?? 0));
  if (extraCount > 0 && !plan.extraMember) throw new SubscriptionError('members_invalid');
  const { currency } = base;
  // shortcut: an extra member costs its monthly price times 12 on a yearly subscription (no yearly extra price is stored);
  // revisit with the plan price versions (AIV-P5-072, #1388).
  const extraMinor = extraCount * (plan.extraMember?.amountMinor ?? 0) * (period === 'yearly' ? 12 : 1);
  // shortcut: a yearly add-on is its monthly price times 12, as an extra member is (AIV-P5-072, #1388).
  const months = period === 'yearly' ? 12 : 1;
  const addOnLines = addOns.map(({ key, label, price }) => ({
    key,
    label,
    amount: { amountMinor: price.amountMinor * months, currency },
  }));
  const priced = base.amountMinor + extraMinor + addOnLines.reduce((sum, line) => sum + line.amount.amountMinor, 0);
  // A price that includes VAT already holds it: take the VAT out of it, never add it again.
  const included = plan.vat === 'included';
  // Reverse charge has no rate: the customer accounts for the VAT, and nothing comes out of a price that includes it.
  const rateBp = vat.rateBp ?? 0;
  const netMinor = included ? divRound(priced * 10_000, 10_000 + rateBp) : priced;
  const vatMinor = included ? priced - netMinor : divRound(priced * rateBp, 10_000);
  return {
    planName: plan.name,
    members,
    period,
    base,
    extra: extraCount > 0 ? { count: extraCount, amount: { amountMinor: extraMinor, currency } } : null,
    addOns: addOnLines,
    net: { amountMinor: netMinor, currency },
    country: vat.label,
    vatTreatment: vat.treatment,
    vatRateBp: rateBp,
    vat: { amountMinor: vatMinor, currency },
    total: { amountMinor: netMinor + vatMinor, currency },
    dueOn: addDays(from, INVOICE_DUE_DAYS),
  };
}

/** The country's VAT rule in force on `day`: never a retired one. Throws `SubscriptionError('vat_missing')`. */
export function vatOn(rules: readonly VatTreatment[], country: string, day: string): VatTreatment {
  const vat = treatmentOn(rules as VatTreatment[], country, day);
  if (!vat || vat.retired) throw new SubscriptionError('vat_missing');
  return vat;
}

/** A complimentary Plus for a candidate account (AIV-P5-028): always ends, always has a reason. */
export type ComplimentaryFields = { accountId: string; endsOn: string; reason: string };

// An audit note outlives a deletion request, so a reason names no contact detail: an "@" (after NFKC, so the full-width
// "＠" counts) or 9 or more digits (any script: `\p{Nd}`) once dates and year ranges are taken out is refused. A date or a
// year range is digits too, and so is an order number, which stay allowed: 8 digits or fewer, and no "@".
// shortcut: catches digits and "@" only. A spelled-out email or number, or a name, gets through; the hint beside the field
// asks for the rest. A contact check on every platform note belongs in audit's `assertValidPlatformEntry` (a follow-up).
const DATES = [
  /\b\d{4}-\d{2}-\d{2}\b/g, // 2026-12-01
  /\b\d{1,2}[.-]\d{1,2}[.-]\d{4}\b/g, // 01.12.2026, 01-12-2026
  /\b(?:19|20)\d{2}\s?[-\u2013/]\s?(?:19|20)\d{2}\b/g, // 2026-2027, 2026/2027
];
export const holdsContact = (text: string): boolean => {
  const plain = text.normalize('NFKC');
  if (plain.includes('@')) return true;
  const rest = DATES.reduce((left, date) => left.replaceAll(date, ' '), plain);
  return (rest.match(/\p{Nd}/gu) ?? []).length >= 9;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Checks a complimentary Plus. `endsOn` is the last day Plus is on, a UTC day after `today`; the reason is trimmed.
 * Throws `SubscriptionError`: `account_invalid`, `ends_on_required`, `ends_on_invalid`, `reason_required`, `reason_has_contact`.
 */
export function checkComplimentary(fields: ComplimentaryFields, today: string): ComplimentaryFields {
  if (!UUID.test(fields.accountId)) throw new SubscriptionError('account_invalid');
  if (!fields.endsOn) throw new SubscriptionError('ends_on_required');
  if (!isIsoDay(fields.endsOn) || fields.endsOn <= today) throw new SubscriptionError('ends_on_invalid');
  return { ...fields, reason: checkReason(fields.reason) };
}

/** When Plus stops: the start of the day after the last day, so Plus is on through `endsOn` (UTC). */
export const plusEndsAt = (endsOn: string): Date => new Date(`${addDays(endsOn, 1)}T00:00:00Z`);
