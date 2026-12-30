import type { NewPlatformEntry, PlatformAction } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { gulfDay } from '@credalent/i18n/gulf-day';
import {
  billingDetailsSchema,
  financeSettingsSchema,
  PRINTABLE,
  type BillingDetails,
  type FinanceSettings,
  type IssuedAs,
} from '../domain/billingDetails.ts';
import {
  billingPeriod,
  checkManualLines,
  checkPeriod,
  creditOf,
  daysOverdue,
  dueOn,
  INVOICE_TERMS,
  InvoiceError,
  numberIn,
  REMINDER_DAYS,
  seriesOf,
  subscriptionLines,
  totalsOf,
  UNDO_SECONDS,
  type CreditChoice,
  type InvoiceKind,
  type InvoiceLine,
  type InvoiceStatus,
  type InvoiceTerms,
  type ManualLine,
  type StoredLine,
  type Totals,
} from '../domain/invoice.ts';
import { SubscriptionError } from '../domain/subscriptionError.ts';
import { isIsoDay, treatmentOn, type VatTreatmentKind } from '../domain/vat.ts';
import { addDays, checkReason, vatOn } from '../domain/workspaceSubscription.ts';
import { renewalInvoice, type WorkspaceSubscriptionStore } from './subscriptions.ts';
import type { UsageStore } from './usage.ts';

/** One invoice or credit note as the list shows it. Opaque ids, a number, days and money: no contact detail. */
export type InvoiceRow = Totals & {
  id: string;
  workspaceId: string;
  kind: InvoiceKind;
  status: InvoiceStatus;
  number: string | null;
  periodFrom: string;
  periodTo: string;
  issuedOn: string | null;
  dueOn: string | null;
  paidOn: string | null;
  /** Whole days past the due day; 0 when it is not late. */
  overdueDays: number;
  /** How much of an invoice its credit notes took back. */
  credited: 'none' | 'part' | 'whole';
  creditedMinor: number;
  /** The treatment of the VAT version it was made or issued under, which never changes; the rate is 0 for reverse charge. */
  vatTreatment: VatTreatmentKind;
  /** `pdf` refuses this draft: it, or its customer's country today, is reverse charge, whose wording is not there yet. */
  pdfHeld: boolean;
  /** The bank's reference of a transfer marked paid; null until then. */
  paidReference: string | null;
  /** On a credit note: the invoice it is against. */
  credits: { id: string; number: string } | null;
};
/** Everything an invoice prints and its page shows. */
export type InvoiceDocument = InvoiceRow & {
  termsDays: InvoiceTerms;
  vatRateBp: number;
  lines: StoredLine[];
  /** How many of each line, by its id, credit notes took back. */
  creditedQuantities: Record<string, number>;
  /** As issued; on a draft, today's settings, and null for what is not filled in yet. */
  seller: FinanceSettings | null;
  buyer: BillingDetails | null;
  /** Who an email about it goes to: the billing contact as it is today, who may have changed since it was issued. */
  sendTo: BillingDetails | null;
  /** The credit notes against it, oldest first. */
  notes: { id: string; number: string; totalMinor: number }[];
  /** Until when a send can be undone; null when it cannot. */
  undoUntil: Date | null;
  /** The day of the last payment reminder. */
  remindedOn: string | null;
  /**
   * ISO time of the last change to it, to the customer's billing details or to finance's own: an action names the version
   * it was confirmed on, so nothing goes to a contact, or with a bank account, that was not on the page.
   */
  version: string;
};

/** The invoice row as stored, with what its credit notes took back. */
export type StoredInvoice = Omit<
  InvoiceDocument,
  'seller' | 'buyer' | 'sendTo' | 'overdueDays' | 'undoUntil' | 'pdfHeld' | 'credited' | 'creditedMinor'
> & {
  subscriptionId: string | null;
  vatVersionId: string;
  issuedAs: IssuedAs | null;
  sentAt: Date | null;
  requestKey: string | null;
  creditedVatMinor: number;
};
export type NewInvoice = {
  id: string;
  kind: InvoiceKind;
  subscription: { id: string; month: string } | null;
  periodFrom: string;
  periodTo: string;
  termsDays: InvoiceTerms;
  vat: { versionId: string; rateBp: number };
  totals: Totals;
  creditsInvoiceId: string | null;
  createdAt: Date;
};
export type InvoiceChange = Partial<{
  status: InvoiceStatus;
  number: string;
  periodFrom: string;
  periodTo: string;
  termsDays: InvoiceTerms;
  issuedOn: string | null;
  dueOn: string | null;
  vat: { versionId: string; rateBp: number };
  totals: Totals;
  issuedAs: IssuedAs | null;
  pdf: Uint8Array | null;
  sentAt: Date | null;
  paidOn: string;
  paidReference: string;
  remindedAt: Date;
  requestKey: string;
}>;

/** One workspace's invoices over a transaction scoped to it: the workspace filter and row-level security both apply. */
export type InvoiceStore = {
  tx: Tx;
  workspaceId: string;
  /** Held until commit, so two actions on one customer's invoices run one after the other. */
  lock(): Promise<void>;
  subscriptions: Pick<
    WorkspaceSubscriptionStore,
    'byWorkspace' | 'extras' | 'plan' | 'master' | 'vatRules' | 'country'
  >;
  usage: Pick<UsageStore, 'find'>;
  settings(): Promise<FinanceSettings | null>;
  saveSettings(settings: FinanceSettings, at: Date): Promise<void>;
  details(): Promise<BillingDetails | null>;
  saveDetails(details: BillingDetails, at: Date): Promise<void>;
  /** Newest first, without lines. */
  list(): Promise<StoredInvoice[]>;
  find(id: string): Promise<StoredInvoice | null>;
  byRequestKey(requestKey: string): Promise<{ id: string } | null>;
  forMonth(subscriptionId: string, month: string): Promise<{ id: string; status: InvoiceStatus } | null>;
  /** The one hand-made draft in progress; one whose send was undone comes first, so its number is used. */
  openManualDraft(): Promise<string | null>;
  /** False, inserting nothing, when the subscription's month already has its invoice. */
  insert(invoice: NewInvoice): Promise<boolean>;
  insertLines(invoiceId: string, lines: readonly (InvoiceLine & { creditsLineId?: string })[]): Promise<void>;
  removeManualLines(invoiceId: string): Promise<void>;
  update(id: string, change: InvoiceChange, at: Date): Promise<void>;
  pdf(id: string): Promise<Uint8Array | null>;
  /** The next number of the series, whose row stays locked until commit. */
  nextNumber(series: string): Promise<number>;
  /** The platform audit log, in this transaction (last statement before commit, AGENTS.md 3.6). */
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};

export type InvoiceEmail = {
  kind: 'invoice' | 'reminder' | 'credit_note';
  document: InvoiceDocument;
  pdf: Uint8Array;
  to: BillingDetails;
  /** What the email was queued for, so an undo takes back this one. */
  causedBy: string;
  notBefore?: Date;
};

export type InvoicePorts = {
  inWorkspace<T>(workspaceId: string, work: (store: InvoiceStore) => Promise<T>): Promise<T>;
  /** The A4 PDF of a document. */
  render(document: InvoiceDocument): Promise<Uint8Array>;
  /** Queues the email in the action's transaction. Queues nothing where sending is off. */
  queueEmail(tx: Tx, workspaceId: string, email: InvoiceEmail): Promise<void>;
  /** Takes back what `causedBy` queued; false when it has already left. */
  cancelEmail(tx: Tx, workspaceId: string, causedBy: string): Promise<boolean>;
  newId(): string;
  now(): Date;
};

type Ref = { workspaceId: string; id: string };
type By = { operatorId: string };
export type SaveInvoiceInput = By &
  Ref & { version: string; lines: ManualLine[]; periodFrom: string; periodTo: string; termsDays: InvoiceTerms };
export type SendInvoiceInput = By & Ref & { requestKey: string; version: string };
export type MarkPaidInput = By & Ref & { requestKey: string; paidOn: string; reference: string };
export type RemindInput = By & Ref & { requestKey: string; version: string };
export type CreditInput = Ref & { choice: CreditChoice[] | 'all' };
export type IssueCreditInput = By &
  CreditInput & { requestKey: string; version: string; reason: string; totalMinor: number };

/** The actor of a draft the monthly run makes: Credalent itself (the platform log's nil id, as for a Stripe event). */
export const SYSTEM_ACTOR = '00000000-0000-0000-0000-000000000000';
const REFERENCE_MAX = 100;

const creditedTotal = (stored: StoredInvoice) => stored.notes.reduce((sum, note) => sum + note.totalMinor, 0);
const takenBack = (stored: StoredInvoice) => stored.notes.length > 0 && creditedTotal(stored) === stored.totalMinor;

const load = async (store: InvoiceStore, id: string) => {
  const stored = await store.find(id);
  if (!stored) throw new InvoiceError('not_found');
  return stored;
};
const asConfirmed = async (store: InvoiceStore, { id, version }: { id: string; version: string }) => {
  const stored = await load(store, id);
  if (stored.version !== version) throw new InvoiceError('changed');
  return stored;
};

const record = (
  store: InvoiceStore,
  operatorId: string,
  action: PlatformAction,
  id: string,
  more?: Partial<NewPlatformEntry>,
) => store.recordPlatform({ actorId: operatorId, action, subject: { type: 'invoice', id }, ...more });

const valuesOf = (invoice: Pick<InvoiceRow, 'number' | 'status' | 'totalMinor'>, workspaceId: string) => ({
  workspaceId,
  invoiceNumber: invoice.number,
  invoiceStatus: invoice.status,
  invoiceTotalMinor: invoice.totalMinor,
});

/** What a credit note would take back, from the invoice's own lines and rate. */
const priceCredit = (stored: StoredInvoice, choice: CreditInput['choice']) => {
  if (stored.kind !== 'invoice' || stored.status === 'draft') throw new InvoiceError('not_sent');
  return creditOf(stored, { quantities: stored.creditedQuantities, vatMinor: stored.creditedVatMinor }, choice);
};

const changeable = async (store: InvoiceStore, { id, version }: { id: string; version: string }) => {
  if ((await load(store, id)).status !== 'draft') throw new InvoiceError('not_draft');
  return asConfirmed(store, { id, version });
};

/**
 * The draft of the subscription month in progress, once per month: the plan's price when it is due, extra members,
 * add-ons, and last month's usage above the quota. Null when there is none to make or it is made already.
 */
async function draftMonth(
  store: InvoiceStore,
  { actorId, newId, now }: { actorId: string } & Pick<InvoicePorts, 'newId' | 'now'>,
): Promise<string | null> {
  const { workspaceId, subscriptions } = store;
  const subscription = await subscriptions.byWorkspace(workspaceId);
  if (!subscription) return null;
  const period = billingPeriod(subscription, gulfDay(now()));
  if (!period || (await store.forMonth(subscription.id, period.startsOn))) return null;
  const held = await subscriptions.extras(workspaceId, period.startsOn);
  const plan = held && (await subscriptions.plan(held.planId));
  if (!held || !plan) throw new SubscriptionError('plan_not_found');
  const { invoice: priced, vat } = await renewalInvoice(
    subscriptions,
    plan,
    { planId: plan.id, members: held.members },
    subscription.period,
    held.addOns,
    period.startsOn,
    gulfDay(now()),
  );
  // shortcut: the meter holds a month's total, so a subscription that replaces a deleted one bills last month's overage
  // from before its start too; count from `usage_item.counted_at` before a plan that sells overage bills a real customer.
  const metered = period.usageMonth && (await store.usage.find(workspaceId, 'evidence.checks', period.usageMonth));
  const lines = subscriptionLines(
    period.planDue ? priced : null,
    {
      included: typeof plan.membersIncluded === 'number' ? plan.membersIncluded : null,
      vatIncluded: plan.vat === 'included',
    },
    metered ? { units: metered.overageUnits, amount: metered.overage } : null,
  );
  if (lines.length === 0) return null;
  const rateBp = vat.rateBp ?? 0;
  const id = newId();
  const totals = totalsOf(lines, rateBp);
  const made = await store.insert({
    id,
    kind: 'invoice',
    subscription: { id: subscription.id, month: period.startsOn },
    periodFrom: period.startsOn,
    periodTo: period.endsOn,
    termsDays: 30,
    vat: { versionId: vat.versionId, rateBp },
    totals,
    creditsInvoiceId: null,
    createdAt: now(),
  });
  if (!made) return null;
  await store.insertLines(id, lines);
  await record(store, actorId, 'invoice.drafted', id, {
    after: valuesOf({ number: null, status: 'draft', ...totals }, workspaceId),
  });
  return id;
}

/** The monthly run for one workspace (AIV-P5-047), as Credalent itself: safe to repeat, as each month is billed once. */
export async function draftMonthAsSystem(store: InvoiceStore, clock: Pick<InvoicePorts, 'newId' | 'now'>) {
  await store.lock();
  return draftMonth(store, { actorId: SYSTEM_ACTOR, ...clock });
}

export function invoiceUseCases({ inWorkspace, render, queueEmail, cancelEmail, newId, now }: InvoicePorts) {
  const today = () => gulfDay(now());

  // SAFETY: a file titled "Tax invoice", with our bank details, leaves here only with its legal wording (#1363).
  // The customer may have moved to such a country since the draft was made.
  const pdfHeld = async ({ subscriptions }: InvoiceStore, stored: StoredInvoice) => {
    if (stored.status !== 'draft') return false;
    const rule = treatmentOn(await subscriptions.vatRules(), await subscriptions.country(), today());
    return [stored.vatTreatment, rule?.treatment].includes('reverse_charge');
  };

  const rowOf = async (store: InvoiceStore, stored: StoredInvoice): Promise<InvoiceRow> => ({
    id: stored.id,
    workspaceId: stored.workspaceId,
    kind: stored.kind,
    status: stored.status,
    number: stored.number,
    periodFrom: stored.periodFrom,
    periodTo: stored.periodTo,
    issuedOn: stored.issuedOn,
    dueOn: stored.dueOn,
    paidOn: stored.paidOn,
    paidReference: stored.paidReference,
    credits: stored.credits,
    subtotalMinor: stored.subtotalMinor,
    vatMinor: stored.vatMinor,
    totalMinor: stored.totalMinor,
    // Nothing is left to pay on an invoice taken back in full, so it is never late.
    overdueDays: takenBack(stored) ? 0 : daysOverdue(stored, today()),
    creditedMinor: creditedTotal(stored),
    vatTreatment: stored.vatTreatment,
    credited: stored.notes.length === 0 ? 'none' : takenBack(stored) ? 'whole' : 'part',
    pdfHeld: await pdfHeld(store, stored),
  });

  const undoUntil = (stored: StoredInvoice) => {
    if (stored.kind !== 'invoice' || stored.status !== 'sent' || !stored.sentAt || stored.notes.length > 0) return null;
    const until = new Date(stored.sentAt.getTime() + UNDO_SECONDS * 1000);
    return until > now() ? until : null;
  };

  async function documentOf(store: InvoiceStore, stored: StoredInvoice): Promise<InvoiceDocument> {
    const {
      subscriptionId: _s,
      vatVersionId: _r,
      issuedAs,
      sentAt: _t,
      requestKey: _k,
      creditedVatMinor: _v,
      ...rest
    } = stored;
    const details = await store.details();
    return {
      ...rest,
      ...(await rowOf(store, stored)),
      seller: issuedAs?.seller ?? (await store.settings()),
      buyer: issuedAs?.buyer ?? details,
      sendTo: details ?? issuedAs?.buyer ?? null,
      undoUntil: undoUntil(stored),
    };
  }

  return {
    /** Credalent's own details, or null until finance has filled them in. Read in any workspace's scope: platform data. */
    settings: () => inWorkspace(SYSTEM_ACTOR, (store) => store.settings()),

    async saveSettings({ operatorId, reason, settings }: By & { reason: string; settings: FinanceSettings }) {
      const checked = financeSettingsSchema.parse(settings);
      const note = checkReason(reason);
      await inWorkspace(SYSTEM_ACTOR, async (store) => {
        await store.saveSettings(checked, now());
        // SAFETY: that they changed, never what they say (AGENTS.md 1.2).
        await store.recordPlatform({ actorId: operatorId, action: 'finance.settings_changed', note });
      });
    },

    detailsOf: (workspaceId: string) => inWorkspace(workspaceId, (store) => store.details()),

    async saveDetails(input: By & { workspaceId: string; reason: string; details: BillingDetails }) {
      const details = billingDetailsSchema.parse(input.details);
      const note = checkReason(input.reason);
      await inWorkspace(input.workspaceId, async (store) => {
        // Never between a send's check of the details and its email.
        await store.lock();
        // Null before the country's first rate starts: nothing could be billed there yet.
        const country = treatmentOn(await store.subscriptions.vatRules(), details.countryKey, today());
        // A customer whose country was retired since keeps it, so its contact can still be corrected.
        if ((!country || country.retired) && (await store.details())?.countryKey !== details.countryKey)
          throw new InvoiceError('country_unknown');
        await store.saveDetails(details, now());
        await store.recordPlatform({
          actorId: input.operatorId,
          action: 'billing_details.changed',
          subject: { type: 'workspace', id: input.workspaceId },
          note,
        });
      });
    },

    /** The draft to open for a customer: this month's while it is one, else the hand-made one in progress, else a new one. */
    start: ({ operatorId, workspaceId }: By & { workspaceId: string }) =>
      inWorkspace(workspaceId, async (store) => {
        await store.lock();
        const made = await draftMonth(store, { actorId: operatorId, newId, now });
        if (made) return made;
        const subscription = await store.subscriptions.byWorkspace(workspaceId);
        const period = subscription && billingPeriod(subscription, gulfDay(now()));
        const month = period && (await store.forMonth(subscription.id, period.startsOn));
        if (month?.status === 'draft') return month.id;
        const open = await store.openManualDraft();
        if (open) return open;
        const vat = vatOn(await store.subscriptions.vatRules(), await store.subscriptions.country(), today());
        const id = newId();
        const first = `${today().slice(0, 7)}-01`;
        const totals = { subtotalMinor: 0, vatMinor: 0, totalMinor: 0 };
        await store.insert({
          id,
          kind: 'invoice',
          subscription: null,
          periodFrom: first,
          periodTo: addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1),
          termsDays: 30,
          vat: { versionId: vat.versionId, rateBp: vat.rateBp ?? 0 },
          totals,
          creditsInvoiceId: null,
          createdAt: now(),
        });
        await record(store, operatorId, 'invoice.drafted', id, {
          after: valuesOf({ number: null, status: 'draft', ...totals }, workspaceId),
        });
        return id;
      }),

    /** One workspace's invoices and credit notes, newest first. */
    listOf: (workspaceId: string) =>
      inWorkspace(workspaceId, async (store) =>
        Promise.all((await store.list()).map((stored) => rowOf(store, stored))),
      ),

    /** Null when the workspace has no invoice with this id. */
    get: ({ workspaceId, id }: Ref) =>
      inWorkspace(workspaceId, async (store) => {
        const stored = await store.find(id);
        return stored && documentOf(store, stored);
      }),

    /** Saves a draft's own lines, period and terms. The subscription's lines stay, and every amount is made again here. */
    save: (input: SaveInvoiceInput) =>
      inWorkspace(input.workspaceId, async (store) => {
        await store.lock();
        const stored = await changeable(store, input);
        const manual = checkManualLines(input.lines);
        checkPeriod(input.periodFrom, input.periodTo);
        if (!INVOICE_TERMS.includes(input.termsDays)) throw new InvoiceError('terms_invalid');
        // What the subscription's price covers is fixed: only an invoice made by hand names its own period.
        const own = stored.subscriptionId
          ? { periodFrom: stored.periodFrom, periodTo: stored.periodTo }
          : { periodFrom: input.periodFrom, periodTo: input.periodTo };
        const kept = stored.lines.filter((line) => line.kind !== 'manual');
        const totals = totalsOf([...kept, ...manual], stored.vatRateBp);
        await store.removeManualLines(stored.id);
        await store.insertLines(stored.id, manual);
        await store.update(stored.id, { ...own, termsDays: input.termsDays, totals }, now());
        await record(store, input.operatorId, 'invoice.saved', stored.id, {
          before: valuesOf(stored, input.workspaceId),
          after: valuesOf({ ...stored, ...totals }, input.workspaceId),
        });
      }),

    /**
     * Issues a draft: its number, its day, the PDF kept as sent, and the email, which waits out the undo window.
     * Idempotent on `requestKey`.
     */
    send: (input: SendInvoiceInput) =>
      inWorkspace(input.workspaceId, async (store) => {
        await store.lock();
        if ((await store.byRequestKey(input.requestKey))?.id === input.id) return;
        const stored = await changeable(store, input);
        if (stored.lines.length === 0 || stored.totalMinor === 0) throw new InvoiceError('no_lines');
        // A plan's or add-on's name is not typed here, and what is sent can never be changed.
        if (!stored.lines.every((line) => PRINTABLE.test(line.name ?? ''))) throw new InvoiceError('name_unprintable');
        const seller = await store.settings();
        if (!seller) throw new InvoiceError('settings_missing');
        const buyer = await store.details();
        if (!buyer) throw new InvoiceError('details_missing');
        const issuedOn = today();
        const vat = vatOn(await store.subscriptions.vatRules(), buyer.countryKey, issuedOn);
        const rateBp = vat.rateBp ?? 0;
        // The VAT moved since the draft: this is not the invoice that was confirmed. A rate of 0% has a reverse charge's total.
        const totals = totalsOf(stored.lines, rateBp);
        if (totals.totalMinor !== stored.totalMinor || vat.treatment !== stored.vatTreatment) {
          await store.update(stored.id, { vat: { versionId: vat.versionId, rateBp }, totals }, now());
          await record(store, input.operatorId, 'invoice.saved', stored.id, {
            before: valuesOf(stored, input.workspaceId),
            after: valuesOf({ ...stored, ...totals }, input.workspaceId),
          });
          return 'rate_changed' as const;
        }
        // SAFETY: what a reverse-charge invoice must say waits for the tax adviser (AIV-P5-036, #1363), so none is issued.
        // Remove this together with the placeholder in invoicePaper.ts, once the wording is there.
        if (vat.treatment === 'reverse_charge') throw new InvoiceError('reverse_charge_wording');
        const series = seriesOf('invoice', issuedOn);
        const number = stored.number ?? numberIn(series, await store.nextNumber(series));
        const sent: StoredInvoice = {
          ...stored,
          number,
          status: 'sent',
          issuedOn,
          dueOn: dueOn(issuedOn, stored.termsDays),
          vatTreatment: vat.treatment,
          vatRateBp: rateBp,
          issuedAs: { seller, buyer },
          sentAt: now(),
        };
        const document = await documentOf(store, sent);
        const pdf = await render(document);
        await store.update(
          stored.id,
          {
            status: 'sent',
            number,
            issuedOn,
            dueOn: sent.dueOn,
            vat: { versionId: vat.versionId, rateBp },
            issuedAs: { seller, buyer },
            pdf,
            sentAt: sent.sentAt,
            requestKey: input.requestKey,
          },
          now(),
        );
        await queueEmail(store.tx, input.workspaceId, {
          kind: 'invoice',
          document,
          pdf,
          to: buyer,
          causedBy: input.requestKey,
          notBefore: new Date(now().getTime() + UNDO_SECONDS * 1000),
        });
        await record(store, input.operatorId, 'invoice.sent', stored.id, {
          before: valuesOf(stored, input.workspaceId),
          after: valuesOf(sent, input.workspaceId),
        });
        return;
      }),

    /** Takes a send back while its email still waits: a draft again, with the number it was given. */
    undoSend: (input: By & Ref) =>
      inWorkspace(input.workspaceId, async (store) => {
        await store.lock();
        const stored = await load(store, input.id);
        if (stored.status !== 'sent' || stored.kind !== 'invoice') throw new InvoiceError('not_sent');
        // SAFETY: the clock first, then the email itself: one that has left is never "undone".
        if (
          !undoUntil(stored) ||
          !stored.requestKey ||
          !(await cancelEmail(store.tx, input.workspaceId, stored.requestKey))
        )
          throw new InvoiceError('undo_too_late');
        await store.update(
          stored.id,
          { status: 'draft', issuedOn: null, dueOn: null, issuedAs: null, pdf: null, sentAt: null },
          now(),
        );
        await record(store, input.operatorId, 'invoice.send_undone', stored.id, {
          before: valuesOf(stored, input.workspaceId),
          after: valuesOf({ ...stored, status: 'draft' }, input.workspaceId),
        });
      }),

    /** A payment reminder with the PDF as it was sent: only when overdue, and once in seven days. */
    remind: (input: RemindInput) =>
      inWorkspace(input.workspaceId, async (store) => {
        await store.lock();
        if ((await store.byRequestKey(input.requestKey))?.id === input.id) return;
        const stored = await asConfirmed(store, input);
        const document = await documentOf(store, stored);
        const to = document.sendTo;
        if (document.overdueDays === 0) throw new InvoiceError('not_overdue');
        if (stored.remindedOn && addDays(stored.remindedOn, REMINDER_DAYS) > today())
          throw new InvoiceError('reminded_recently');
        const pdf = await store.pdf(stored.id);
        if (!pdf || !to) throw new InvoiceError('details_missing');
        await store.update(stored.id, { remindedAt: now(), requestKey: input.requestKey }, now());
        await queueEmail(store.tx, input.workspaceId, {
          kind: 'reminder',
          document,
          pdf,
          to,
          causedBy: input.requestKey,
        });
        await record(store, input.operatorId, 'invoice.reminded', stored.id, {
          after: valuesOf(stored, input.workspaceId),
        });
      }),

    /** Records a bank transfer: its day and the bank's reference. Idempotent on `requestKey`. */
    markPaid: (input: MarkPaidInput) =>
      inWorkspace(input.workspaceId, async (store) => {
        await store.lock();
        if ((await store.byRequestKey(input.requestKey))?.id === input.id) return;
        const stored = await load(store, input.id);
        if (stored.kind !== 'invoice' || stored.status !== 'sent' || takenBack(stored))
          throw new InvoiceError('not_sent');
        const reference = input.reference.trim();
        if (!reference || reference.length > REFERENCE_MAX) throw new InvoiceError('reference_required');
        if (!isIsoDay(input.paidOn) || input.paidOn > today()) throw new InvoiceError('paid_on_invalid');
        await store.update(
          stored.id,
          { status: 'paid', paidOn: input.paidOn, paidReference: reference, requestKey: input.requestKey },
          now(),
        );
        // The bank's reference stays on the invoice: a customer can write anything in it.
        await record(store, input.operatorId, 'invoice.paid', stored.id, {
          before: valuesOf(stored, input.workspaceId),
          after: valuesOf({ ...stored, status: 'paid' }, input.workspaceId),
        });
      }),

    /** What a credit note for these quantities would say. Writes nothing. */
    previewCredit: (input: CreditInput) =>
      inWorkspace(input.workspaceId, async (store) => {
        const { totals, whole } = priceCredit(await load(store, input.id), input.choice);
        return { ...totals, whole };
      }),

    /**
     * Issues a credit note against a sent or paid invoice, which itself never changes. The amounts are made from the
     * invoice's own lines; `totalMinor` is the preview's, so a note is never issued for another amount than was shown.
     */
    credit: (input: IssueCreditInput) =>
      inWorkspace(input.workspaceId, async (store) => {
        await store.lock();
        const done = await store.byRequestKey(input.requestKey);
        if (done) return done.id;
        const stored = await asConfirmed(store, input);
        const { lines, totals } = priceCredit(stored, input.choice);
        const note = checkReason(input.reason);
        if (totals.totalMinor !== input.totalMinor) throw new InvoiceError('changed');
        if (undoUntil(stored)) throw new InvoiceError('undo_open');
        const { issuedAs } = stored;
        if (!issuedAs || !stored.number) throw new InvoiceError('not_sent');
        const issuedOn = today();
        const id = newId();
        await store.insert({
          id,
          kind: 'credit_note',
          subscription: null,
          periodFrom: stored.periodFrom,
          periodTo: stored.periodTo,
          termsDays: 0,
          // The invoice's own rate: a change since never alters what is taken back.
          vat: { versionId: stored.vatVersionId, rateBp: stored.vatRateBp },
          totals,
          creditsInvoiceId: stored.id,
          createdAt: now(),
        });
        await store.insertLines(id, lines);
        const series = seriesOf('credit_note', issuedOn);
        const number = numberIn(series, await store.nextNumber(series));
        const issued: StoredInvoice = {
          ...(await load(store, id)),
          status: 'sent',
          number,
          issuedOn,
          dueOn: issuedOn,
          issuedAs,
          sentAt: now(),
        };
        const document = await documentOf(store, issued);
        const pdf = await render(document);
        await store.update(
          id,
          {
            status: 'sent',
            number,
            issuedOn,
            dueOn: issuedOn,
            issuedAs,
            pdf,
            sentAt: now(),
            requestKey: input.requestKey,
          },
          now(),
        );
        await queueEmail(store.tx, input.workspaceId, {
          kind: 'credit_note',
          document,
          pdf,
          to: document.sendTo ?? issuedAs.buyer,
          causedBy: input.requestKey,
        });
        await record(store, input.operatorId, 'invoice.credited', stored.id, {
          note,
          after: { ...valuesOf(issued, input.workspaceId), creditNoteId: id },
        });
        return id;
      }),

    /** The PDF: the one that was sent, or a draft drawn now from what is stored. Null when there is no such invoice. */
    pdf: ({ workspaceId, id }: Ref) =>
      inWorkspace(workspaceId, async (store) => {
        const stored = await store.find(id);
        if (!stored) return null;
        if (await pdfHeld(store, stored)) throw new InvoiceError('reverse_charge_wording');
        const bytes = (await store.pdf(id)) ?? (await render(await documentOf(store, stored)));
        return { bytes, number: stored.number };
      }),
  };
}
