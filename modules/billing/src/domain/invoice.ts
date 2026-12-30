// Invoices and credit notes to workspaces (AIV-P5-046 to AIV-P5-051, AIV-P5-069, ADR-032). Pure: no database, clock,
// PDF or email. Money is integer minor units in AED (AGENTS.md 3.8). Paying never changes ranking: nothing in assessment
// or ranking reads an invoice (AGENTS.md 1.8).
import { PRINTABLE, printed } from './billingDetails.ts';
import type { Money } from './plan.ts';
import { addMonths } from './subscriptionChange.ts';
import { addDays, divRound, type FirstInvoice, type SubscriptionPeriod } from './workspaceSubscription.ts';
import { isIsoDay } from './vat.ts';

export const INVOICE_KINDS = ['invoice', 'credit_note'] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];
export const INVOICE_STATUSES = ['draft', 'sent', 'paid'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
/** "On receipt", "14 days", "30 days" (artboard 2.8). */
export const INVOICE_TERMS = [0, 14, 30] as const;
export type InvoiceTerms = (typeof INVOICE_TERMS)[number];
/** An email cannot be taken back, so it waits this long before it leaves (owner's default, AIV-P5-051). */
export const UNDO_SECONDS = 30;
/** At most one payment reminder per invoice in this many days. */
export const REMINDER_DAYS = 7;
export const MAX_LINES = 40;
export const MAX_QUANTITY = 100_000;
/** AED 10 million a unit: above it is a typo. With the line cap, no total leaves the safe integers. */
export const MAX_UNIT_MINOR = 1_000_000_000;
export const MAX_LINE_NAME = 120;

/** What a line is for. The words are the reader's (packages/i18n); `name` is the plan's, the add-on's or the typed text. */
export const LINE_KINDS = ['plan_monthly', 'plan_yearly', 'extra_members', 'addon', 'overage', 'manual'] as const;
export type LineKind = (typeof LINE_KINDS)[number];
export type InvoiceLine = {
  kind: LineKind;
  name: string | null;
  /** Members the plan includes, on an `extra_members` line. */
  included: number | null;
  quantity: number;
  unitMinor: number;
};
export type StoredLine = InvoiceLine & { id: string };
/** A line an operator types. */
export type ManualLine = { name: string; quantity: number; unitMinor: number };

export type InvoiceErrorCode =
  | 'not_found'
  | 'not_draft'
  | 'not_sent'
  | 'no_lines'
  | 'line_invalid'
  | 'period_invalid'
  | 'terms_invalid'
  | 'settings_missing'
  | 'details_missing'
  | 'undo_too_late'
  | 'undo_open'
  | 'not_overdue'
  | 'reminded_recently'
  | 'paid_on_invalid'
  | 'reference_required'
  | 'credit_invalid'
  | 'credit_too_much'
  | 'reason_required'
  | 'reason_has_contact'
  | 'changed'
  | 'name_unprintable'
  | 'country_unknown'
  | 'reverse_charge_wording';

export class InvoiceError extends Error {
  readonly code: InvoiceErrorCode;
  constructor(code: InvoiceErrorCode) {
    super(code);
    this.name = 'InvoiceError';
    this.code = code;
  }
}

export type Totals = { subtotalMinor: number; vatMinor: number; totalMinor: number };

/** The one place an invoice's amounts are made: from its lines, VAT on the subtotal, half up to the fils. */
export function totalsOf(lines: readonly Pick<InvoiceLine, 'quantity' | 'unitMinor'>[], vatRateBp: number): Totals {
  const subtotalMinor = lines.reduce((sum, line) => sum + line.quantity * line.unitMinor, 0);
  const vatMinor = divRound(subtotalMinor * vatRateBp, 10_000);
  return { subtotalMinor, vatMinor, totalMinor: subtotalMinor + vatMinor };
}

/** `CR-INV-2026-0142`, or `CR-CN-2026-0007` for a credit note (owner, 11 Dec 2026). */
export const seriesOf = (kind: InvoiceKind, day: string) =>
  `${kind === 'invoice' ? 'CR-INV' : 'CR-CN'}-${day.slice(0, 4)}`;
export const numberIn = (series: string, n: number) => `${series}-${String(n).padStart(4, '0')}`;

export const dueOn = (issuedOn: string, terms: number) => addDays(issuedOn, terms);

/** Whole days past the due day; 0 when it is not late. Due today is not late. */
export const daysOverdue = (
  invoice: { kind: InvoiceKind; status: InvoiceStatus; dueOn: string | null },
  today: string,
): number =>
  invoice.kind === 'invoice' && invoice.status === 'sent' && invoice.dueOn !== null && invoice.dueOn < today
    ? Math.round((Date.parse(today) - Date.parse(invoice.dueOn)) / 86_400_000)
    : 0;

/** What one subscription owes for the month that began on or before `today`. */
export type BillingPeriod = {
  startsOn: string;
  /** The last day the plan's price covers. */
  endsOn: string;
  /** Whether the plan's price is due: every month, or on a yearly subscription only on its anniversary. */
  planDue: boolean;
  /** The calendar month, `YYYY-MM`, whose usage above the quota is billed now; null before one has passed. */
  usageMonth: string | null;
};

/**
 * The subscription month `today` falls in, counted from the start day, so each month is billed once and in full and none
 * is split. Null before it starts and once it has ended.
 * shortcut: only the month in progress is looked at, so a month missed because the worker was down all of it, and the last
 * month's usage of a subscription that ended, are added by hand; keep a "billed to" day if that ever happens.
 */
export function billingPeriod(
  sub: { startsOn: string; endsOn?: string | null; period: SubscriptionPeriod },
  today: string,
): BillingPeriod | null {
  if (sub.startsOn > today) return null;
  let months = 0;
  while (addMonths(sub.startsOn, months + 1) <= today) months += 1;
  const startsOn = addMonths(sub.startsOn, months);
  if (sub.endsOn && sub.endsOn <= startsOn) return null;
  const planDue = sub.period === 'monthly' || months % 12 === 0;
  const usageMonth = addMonths(`${startsOn.slice(0, 7)}-01`, -1).slice(0, 7);
  return {
    startsOn,
    endsOn: addDays(addMonths(sub.startsOn, months + (planDue && sub.period === 'yearly' ? 12 : 1)), -1),
    planDue,
    usageMonth: usageMonth >= sub.startsOn.slice(0, 7) ? usageMonth : null,
  };
}

const aed = ({ amountMinor, currency }: Money) => {
  if (currency !== 'AED') throw new InvoiceError('line_invalid');
  return amountMinor;
};

/**
 * The lines of one subscription month: the plan, its extra members and add-ons as `invoiceFor` priced them, then the
 * usage above the quota. A plan whose price includes VAT is written before VAT, as every tax invoice line is.
 * Throws `InvoiceError('line_invalid')` for any currency but AED, so currencies never mix.
 */
export function subscriptionLines(
  first: FirstInvoice | null,
  plan: { included: number | null; vatIncluded: boolean },
  usage: { units: number; amount: Money } | null,
): InvoiceLine[] {
  // shortcut: each unit price is rounded to the fils before VAT, so a price that includes VAT can come back a few fils
  // apart, and a draft keeps the price before VAT it was made with when its customer's country changes the rate; workspace
  // plans are sold before VAT, so neither happens today. Price the lines again in `send` once a plan includes VAT.
  const net = (minor: number) =>
    first && plan.vatIncluded ? divRound(minor * 10_000, 10_000 + first.vatRateBp) : minor;
  const lines: InvoiceLine[] = [];
  if (first) {
    lines.push({
      kind: first.period === 'yearly' ? 'plan_yearly' : 'plan_monthly',
      name: printed(first.planName),
      included: null,
      quantity: 1,
      unitMinor: net(aed(first.base)),
    });
    if (first.extra)
      lines.push({
        kind: 'extra_members',
        name: null,
        included: plan.included,
        quantity: first.extra.count,
        unitMinor: net(aed(first.extra.amount) / first.extra.count),
      });
    for (const { label, amount } of first.addOns)
      lines.push({ kind: 'addon', name: printed(label), included: null, quantity: 1, unitMinor: net(aed(amount)) });
  }
  if (usage && usage.units > 0 && aed(usage.amount) > 0) {
    // The price of a unit can change inside a month (a plan change): then the whole amount is one line.
    const even = usage.amount.amountMinor % usage.units === 0;
    lines.push({
      kind: 'overage',
      name: null,
      included: null,
      quantity: even ? usage.units : 1,
      unitMinor: even ? usage.amount.amountMinor / usage.units : usage.amount.amountMinor,
    });
  }
  return lines;
}

const isWhole = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;

/** An operator's own lines, checked and trimmed. Throws `InvoiceError('line_invalid')`. */
export function checkManualLines(lines: readonly ManualLine[]): InvoiceLine[] {
  if (lines.length > MAX_LINES) throw new InvoiceError('line_invalid');
  return lines.map(({ name, quantity, unitMinor }) => {
    const text = printed(name);
    if (
      !text ||
      text.length > MAX_LINE_NAME ||
      !PRINTABLE.test(text) ||
      !isWhole(quantity, 1, MAX_QUANTITY) ||
      !isWhole(unitMinor, 0, MAX_UNIT_MINOR)
    )
      throw new InvoiceError('line_invalid');
    return { kind: 'manual', name: text, included: null, quantity, unitMinor };
  });
}

/** The supply period as an operator typed it. */
export function checkPeriod(from: string, to: string) {
  if (!isIsoDay(from) || !isIsoDay(to) || to < from) throw new InvoiceError('period_invalid');
}

export type CreditChoice = { lineId: string; quantity: number };

/**
 * What a credit note takes back: quantities of the invoice's own lines, never an amount. `credited` is what earlier notes
 * took, by line. The note that credits the rest takes exactly the VAT that is left, so rounding never leaves a fils.
 */
export function creditOf(
  invoice: { lines: readonly StoredLine[]; vatRateBp: number; vatMinor: number },
  credited: { quantities: Readonly<Record<string, number>>; vatMinor: number },
  choice: readonly CreditChoice[] | 'all',
): { lines: (InvoiceLine & { creditsLineId: string })[]; totals: Totals; whole: boolean } {
  const left = (line: StoredLine) => line.quantity - (credited.quantities[line.id] ?? 0);
  const chosen =
    choice === 'all' ? invoice.lines.map((line) => ({ lineId: line.id, quantity: left(line) })) : [...choice];
  if (new Set(chosen.map((c) => c.lineId)).size !== chosen.length) throw new InvoiceError('credit_invalid');
  const lines = chosen
    .filter((c) => c.quantity !== 0)
    .map(({ lineId, quantity }) => {
      const line = invoice.lines.find((l) => l.id === lineId);
      if (!line || !Number.isInteger(quantity) || quantity < 0) throw new InvoiceError('credit_invalid');
      if (quantity > left(line)) throw new InvoiceError('credit_too_much');
      const { kind, name, included, unitMinor } = line;
      return { kind, name, included, unitMinor, quantity, creditsLineId: lineId };
    });
  if (lines.length === 0) throw new InvoiceError('credit_invalid');
  const whole = invoice.lines.every(
    (line) => left(line) === (lines.find((l) => l.creditsLineId === line.id)?.quantity ?? 0),
  );
  const totals = totalsOf(lines, invoice.vatRateBp);
  const vatLeft = invoice.vatMinor - credited.vatMinor;
  const vatMinor = whole ? vatLeft : Math.min(totals.vatMinor, vatLeft);
  return { lines, whole, totals: { ...totals, vatMinor, totalMinor: totals.subtotalMinor + vatMinor } };
}

/**
 * What a payment marked on `paidOn` amounts to (AIV-P2-246). The paid amount is not stored and there are no part
 * payments (owner, 30 Dec 2026), so it is the invoice total less the credit notes issued on or before that day.
 */
export function paidMinor(
  totalMinor: number,
  paidOn: string,
  notes: readonly { issuedOn: string | null; totalMinor: number }[],
): number {
  return notes.reduce(
    (left, note) => (note.issuedOn && note.issuedOn <= paidOn ? left - note.totalMinor : left),
    totalMinor,
  );
}
