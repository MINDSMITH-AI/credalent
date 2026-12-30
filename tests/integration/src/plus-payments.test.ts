import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import type { BillingContract, PaymentGateway, PlusPayments, StripeSubscription } from '@credalent/billing';
import {
  createBilling,
  createPlusPayments,
  createSalesReads,
  createSubscriptions,
} from '@credalent/billing/composition';
import { createDb, migrateModules, MODULES, withCandidateAccount, type Db } from '@credalent/db';
import { createRelay } from '@credalent/db/relay';
import { createNotifications, queueAccountEmail } from '@credalent/notifications/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { customersIn } from '../../../apps/web/src/features/ops-business/domain/figures.ts';

// AIV-P4-004 and AIV-P4-005 against real PostgreSQL as the non-owner aivera_app role, with Stripe's API behind the
// payment gateway faked. The signature is modules/billing/src/infrastructure/stripeGateway.test.ts. Synthetic values only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const PIA = '0190d4a2-0000-7000-8000-00000000c503';
const START = new Date('2026-11-18T00:00:00.000Z');
const RENEWS = new Date('2026-12-18T00:00:00.000Z');
const NEXT = new Date('2027-01-18T00:00:00.000Z');
let now: Date;
/** Two new accounts for each test, so none reads another's rows and the append-only log stays as it is. */
let sara: string;
let arjun: string;
/** Stripe's ids, which are global there, so one of each per test too. */
let SUB: string;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let billing: BillingContract;
let payments: PlusPayments;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

/** Stripe: its pages by our checkout id, and its subscriptions, which a test changes as Stripe would. */
let pages: Map<
  string,
  { id: string; url: string; status: string; candidateAccountId: string; stripeCustomerId: string | null }
>;
let subs: Map<string, StripeSubscription>;
/** What an answer about a subscription waits on, for a test that needs two in flight or a failure. */
let hold: () => Promise<void>;
/** What Credalent asked Stripe to do to a subscription. */
let requests: string[];
/** Stripe answers, but does not do it. */
let ignores: boolean;
/** Stripe can be read, and refuses to void an invoice or delete a customer. */
let refuses: boolean;
/** The invoice of a failed renewal, which its own page can still take a payment for. */
let openInvoice: boolean;
let customers: Set<string>;
function update(id: string, over: Partial<StripeSubscription>): StripeSubscription {
  const found = subs.get(id);
  if (!found) throw new Error('no such subscription');
  const next = { ...found, ...over };
  subs.set(id, next);
  return next;
}
let invoice: Awaited<ReturnType<PaymentGateway['unpaidInvoice']>>;

const gateway: PaymentGateway = {
  async openCheckout({ checkoutId, candidateAccountId, stripeCustomerId }) {
    const known = pages.get(checkoutId);
    // As Stripe does with an idempotency key it has seen.
    if (known && known.stripeCustomerId !== stripeCustomerId) throw new Error('the same key with another request');
    if (known) return known;
    const n = pages.size + 1;
    const page = {
      id: `cs_${n}`,
      url: `https://pay.example/${n}`,
      status: 'open',
      candidateAccountId,
      stripeCustomerId,
    };
    pages.set(checkoutId, page);
    return page;
  },
  async checkout(sessionId) {
    const page = [...pages.values()].find((p) => p.id === sessionId);
    if (!page) throw new Error('no such page');
    return { status: page.status, url: page.status === 'open' ? page.url : null };
  },
  async closeCheckout(sessionId) {
    const page = [...pages.values()].find((p) => p.id === sessionId);
    if (!page) throw new Error('no such page');
    if (page.status === 'open') page.status = 'expired';
    if (page.status !== 'complete') return null;
    const checkoutId = [...pages].find(([, p]) => p === page)?.[0];
    return [...subs.values()].find((sub) => sub.checkoutId === checkoutId)?.id ?? null;
  },
  async subscription(id) {
    const found = subs.get(id);
    if (!found) throw new Error('no such subscription');
    const answer = { ...found };
    await hold();
    return answer;
  },
  async setEnding(id, ending) {
    await hold();
    requests.push(ending ? 'end at the period end' : 'renew');
    if (ignores) return update(id, {});
    return update(id, { ending });
  },
  async end(id) {
    await hold();
    const already = subs.get(id)?.status === 'canceled';
    if (!already) requests.push('end now');
    const ended = already ? update(id, {}) : update(id, { status: 'canceled', endedAt: now });
    if (openInvoice) {
      if (refuses) throw new Error('Stripe is away');
      requests.push('void the invoice');
      openInvoice = false;
    }
    return ended;
  },
  async deleteCustomer(id) {
    if (refuses) throw new Error('Stripe is away');
    if (customers.delete(id)) requests.push(`delete ${id}`);
  },
  unpaidInvoice: async () => invoice,
  // Unsigned: the test's body is the event itself.
  verify: (rawBody) => JSON.parse(rawBody) as ReturnType<PaymentGateway['verify']>,
};

const deliver = (type: string, subscriptionId: string | null = SUB, id = `evt_${randomUUID()}`) =>
  payments.applyStripeEvent(JSON.stringify({ id, type, subscriptionId }), 'signed');

const row = async () =>
  (
    await admin.execute<Record<string, string | null>>(
      sql`select plan, status, stripe_customer_id, stripe_subscription_id, checkout_id, checkout_session_id
        from billing.subscription where candidate_account_id = ${sara}`,
    )
  )[0];
/** Everything Sara's applied changes wrote: events, audit entries, outbox messages and emails. */
const written = async () => {
  const [counts] = await admin.execute<Record<'events' | 'audits' | 'messages' | 'emails', number>>(sql`select
    (select count(*)::int from billing.stripe_events where candidate_account_id = ${sara}) as events,
    (select count(*)::int from audit.platform_entry
      where action = 'subscription.plus_changed' and subject_id = ${sara}) as audits,
    (select count(*)::int from billing.outbox where candidate_account_id = ${sara}) as messages,
    (select count(*)::int from notifications.message
      where template = 'plus-payment-failed' and candidate_id = ${sara}) as emails`);
  if (!counts) throw new Error('no counts');
  return counts;
};
const plan = async (account = sara) => (await billing.getEntitlements(account, account))?.plan;

/** The candidate pays on the page they opened last: Stripe makes the subscription and closes the page. */
function payOnPage(id = SUB) {
  const [checkoutId, page] = [...pages].at(-1) ?? [];
  if (!checkoutId || !page) throw new Error('no page is open');
  page.status = 'complete';
  customers.add('cus_1');
  subs.set(id, {
    id,
    customerId: 'cus_1',
    status: 'active',
    ending: false,
    periodStart: START,
    periodEnd: RENEWS,
    endedAt: null,
    candidateAccountId: page.candidateAccountId,
    checkoutId,
  });
}
const change = (over: Partial<StripeSubscription>) => update(SUB, over);
/** Sara on Plus until 18 Dec 2026. */
async function onPlus() {
  await payments.startCheckout(sara);
  payOnPage();
  expect(await deliver('checkout.session.completed')).toBe('applied');
}
/** An operator gives Sara Plus through 28 Feb 2027. */
const grantPlus = () =>
  createSubscriptions(
    app,
    createAudit(app, () => now),
    {
      workspaceExists: async () => true,
      accountExists: async () => true,
      seatsInUse: async () => 0,
      onSubscribed: async () => {},
    },
    () => now,
  ).grantComplimentaryPlus({
    operatorId: PIA,
    fields: { accountId: sara, endsOn: '2027-02-28', reason: 'University partnership: graduate cohort, 2026' },
  });
/** Stripe could not charge for the next month, and has already moved the period on to it. */
const renewalFails = () => {
  openInvoice = true;
  return change({ status: 'past_due', periodStart: RENEWS, periodEnd: NEXT });
};

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 4 });
  billing = createBilling(app, () => now);
  const notifications = createNotifications({
    encryptionKey: Buffer.alloc(32, 7).toString('base64'),
    origin: 'https://credalent.example',
    synthetic: true,
    now: () => now,
  });
  payments = createPlusPayments(
    app,
    createAudit(app, () => now),
    gateway,
    (tx, accountId) =>
      queueAccountEmail(notifications, tx, {
        template: 'plus-payment-failed',
        accountId,
        to: 'sara.alqahtani@example.com',
        causedBy: randomUUID(),
        link: 'https://credalent.example/candidates/plus/checkout',
      }),
    () => now,
  );
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(() => {
  now = new Date('2026-11-18T09:00:00.000Z');
  [sara, arjun] = [randomUUID(), randomUUID()];
  SUB = `sub_${sara}`;
  pages = new Map();
  subs = new Map();
  requests = [];
  ignores = false;
  refuses = false;
  openInvoice = false;
  customers = new Set();
  hold = async () => {};
  invoice = { url: 'https://pay.example/invoice' };
});

describe('Pay for Plus through Stripe (AIV-P4-004)', () => {
  it('Scenario: A successful payment grants Plus after the webhook confirms, not when the page opens or is paid', async () => {
    expect(await payments.startCheckout(sara)).toEqual({ url: 'https://pay.example/1' });
    expect(await row()).toMatchObject({ plan: 'free', status: 'pending', checkout_session_id: 'cs_1' });
    expect(await plan()).toBe('free');
    payOnPage();
    expect(await billing.plusPlan(sara)).toMatchObject({ plus: false, status: 'pending', paid: false });

    expect(await deliver('checkout.session.completed')).toBe('applied');
    expect(await billing.getEntitlements(sara, sara)).toMatchObject({ plan: 'plus', plusUntil: RENEWS });
    expect(await billing.plusPlan(sara)).toEqual({
      plus: true,
      status: 'active',
      until: RENEWS,
      paid: true,
      atStripe: true,
    });
    expect(await row()).toMatchObject({
      stripe_customer_id: 'cus_1',
      stripe_subscription_id: SUB,
      checkout_id: null,
      checkout_session_id: null,
    });
  });

  // SAFETY: mutation check: made a new checkout id on every call -> this test failed (a second page was opened)
  it('Scenario: A declined card grants nothing, and the same page is there to try again', async () => {
    await payments.startCheckout(sara);
    expect(await payments.startCheckout(sara)).toEqual({ url: 'https://pay.example/1' });
    expect(pages.size).toBe(1);
    expect(await plan()).toBe('free');
  });

  // SAFETY: mutation check: removed the lock in startCheckout -> this test failed (the presses opened more than one page)
  it('presses at the same moment open one page', async () => {
    // Every connection of the pool is open first, so the presses really run side by side.
    await Promise.all(Array.from({ length: 4 }, () => app.execute(sql`select pg_sleep(0.05)`)));
    const all = await Promise.all(Array.from({ length: 4 }, () => payments.startCheckout(sara)));
    expect(all).toEqual(Array.from({ length: 4 }, () => ({ url: 'https://pay.example/1' })));
    expect(pages.size).toBe(1);
  });

  // SAFETY: mutation check: replaced a page whatever Stripe said of it -> this test failed (a second page was opened)
  it('Scenario: Webhook is slow: paid and not confirmed yet, no second charge is possible', async () => {
    await payments.startCheckout(sara);
    payOnPage();
    expect(await payments.startCheckout(sara)).toBe('confirming');
    expect(pages.size).toBe(1);
  });

  it('a page Stripe has expired is replaced once', async () => {
    await payments.startCheckout(sara);
    for (const page of pages.values()) page.status = 'expired';
    expect(await payments.startCheckout(sara)).toEqual({ url: 'https://pay.example/2' });
    payOnPage();
    await deliver('invoice.paid');
    expect(await plan()).toBe('plus');
  });

  // SAFETY: mutation check: removed the already_plus check in startCheckout -> this test failed (a second page was opened)
  it('Scenario: A Plus member cannot pay twice', async () => {
    await onPlus();
    expect(await payments.startCheckout(sara)).toBe('already_plus');
    expect(pages.size).toBe(1);
  });

  // SAFETY: mutation check: removed the past_due branch in startCheckout -> this test failed (a second subscription's page was opened)
  it('a failed renewal is paid on its own invoice, never as a second subscription', async () => {
    await onPlus();
    renewalFails();
    await deliver('invoice.payment_failed');
    now = new Date('2026-12-19T09:00:00.000Z');
    expect(await payments.startCheckout(sara)).toEqual({ url: 'https://pay.example/invoice' });
    // Paid a moment ago, its event on the way; then a renewal Stripe has nothing open for.
    invoice = 'paid';
    expect(await payments.startCheckout(sara)).toBe('confirming');
    invoice = null;
    expect(await payments.startCheckout(sara)).toBe('nothing_due');
    expect(pages.size).toBe(1);
  });

  // SAFETY: mutation check: required `live` for every match on the open page in `holds` -> this test failed (the row stayed pending)
  it('a payment refunded and cancelled before any event arrived leaves the candidate free to buy again', async () => {
    await payments.startCheckout(sara);
    payOnPage();
    change({ status: 'canceled', endedAt: START });
    expect(await deliver('customer.subscription.deleted')).toBe('applied');
    expect(await plan()).toBe('free');
    expect(await payments.startCheckout(sara)).toEqual({ url: 'https://pay.example/2' });
  });

  it('after Plus ended it can be bought again, with the same Stripe customer', async () => {
    await onPlus();
    change({ status: 'canceled', endedAt: RENEWS });
    await deliver('customer.subscription.deleted');
    expect(await payments.startCheckout(sara)).toEqual({ url: 'https://pay.example/2' });
    expect(await row()).toMatchObject({ status: 'pending', stripe_customer_id: 'cus_1', stripe_subscription_id: null });
    // The first subscription's late event says nothing about the second.
    expect(await deliver('customer.subscription.updated')).toBe('ignored');
    payOnPage(`${SUB}_2`);
    await deliver('invoice.paid', `${SUB}_2`);
    expect(await row()).toMatchObject({ status: 'active', stripe_subscription_id: `${SUB}_2` });
  });
});

describe('Stripe webhooks (AIV-P4-005)', () => {
  it('Scenario: A valid paid event activates Plus, with an audit entry and an outbox message', async () => {
    await payments.startCheckout(sara);
    payOnPage();
    expect(await deliver('invoice.paid')).toBe('applied');
    expect(await row()).toMatchObject({ plan: 'plus', status: 'active' });
    const entries = await admin.execute<Record<string, unknown>>(
      sql`select actor_id, action, note, before, after from audit.platform_entry where subject_id = ${sara}`,
    );
    expect([...entries]).toEqual([
      {
        actor_id: '00000000-0000-0000-0000-000000000000',
        action: 'subscription.plus_changed',
        note: null,
        before: { status: 'pending' },
        after: { status: 'active', subscriptionEndsOn: '2026-12-18' },
      },
    ]);
    const messages = await admin.execute<Record<string, unknown>>(
      sql`select type, payload from billing.outbox where candidate_account_id = ${sara}`,
    );
    expect([...messages]).toEqual([{ type: 'PlanChanged.v1', payload: { candidateAccountId: sara } }]);
  });

  it('the second event of one payment changes nothing more', async () => {
    await onPlus();
    const before = await written();
    expect(await deliver('invoice.paid')).toBe('applied');
    expect(await written()).toEqual({ ...before, events: before.events + 1 });
  });

  it('a renewal moves the end of the paid month', async () => {
    await onPlus();
    change({ periodStart: RENEWS, periodEnd: NEXT });
    await deliver('invoice.paid');
    expect(await billing.plusPlan(sara)).toMatchObject({ status: 'active', until: NEXT });
  });

  it('Scenario: A replayed event is applied once', async () => {
    await onPlus();
    renewalFails();
    const id = `evt_${randomUUID()}`;
    expect(await deliver('invoice.payment_failed', SUB, id)).toBe('applied');
    const [before, stored] = [await written(), await row()];
    expect(await deliver('invoice.payment_failed', SUB, id)).toBe('duplicate');
    expect(await written()).toEqual(before);
    expect(await row()).toEqual(stored);
  });

  // SAFETY: mutation check: dropped the primary key of billing.stripe_events -> this test failed (both were applied)
  it('Scenario: Two deliveries of the same event at the same moment: exactly one is applied', async () => {
    await onPlus();
    renewalFails();
    const before = await written();
    const id = `evt_${randomUUID()}`;
    // Both have asked Stripe before either writes.
    let asked = 0;
    const both = Promise.withResolvers<void>();
    hold = async () => {
      asked += 1;
      if (asked === 2) both.resolve();
      await both.promise;
    };
    const outcomes = await Promise.all([
      deliver('invoice.payment_failed', SUB, id),
      deliver('invoice.payment_failed', SUB, id),
    ]);
    expect(outcomes.toSorted()).toEqual(['applied', 'duplicate']);
    expect(await written()).toEqual({
      events: before.events + 1,
      audits: before.audits + 1,
      messages: before.messages + 1,
      emails: 1,
    });
  });

  it.each([
    ['invoice.paid', {}, 'active', 'plus'],
    ['customer.subscription.updated', { ending: true }, 'cancel_at_period_end', 'plus'],
    ['customer.subscription.deleted', { status: 'canceled', endedAt: START }, 'ended', 'free'],
  ] as const)('Scenario Outline: Lifecycle events change the plan: %s', async (type, stripe, status, held) => {
    await onPlus();
    change(stripe);
    await deliver(type);
    expect((await row())?.['status']).toBe(status);
    expect(await plan()).toBe(held);
  });

  it('Scenario: A failed renewal does not cut Plus early, and asks for another card', async () => {
    await onPlus();
    now = new Date('2026-12-17T23:59:00.000Z');
    expect(await plan()).toBe('plus');
    // Stripe charges once the paid month is over, so Plus stops there: days of grace are AIV-P5-055.
    renewalFails();
    now = new Date('2026-12-18T01:00:00.000Z');
    await deliver('invoice.payment_failed');
    expect(await billing.plusPlan(sara)).toEqual({
      plus: false,
      status: 'past_due',
      until: RENEWS,
      paid: true,
      atStripe: true,
    });
    expect((await written()).emails).toBe(1);
    // Paid with another card: Plus again, to the end of that month.
    change({ status: 'active' });
    await deliver('invoice.paid');
    expect(await billing.getEntitlements(sara, sara)).toMatchObject({ plan: 'plus', plusUntil: NEXT });
  });

  it('Scenario: Unknown event types are acknowledged and ignored', async () => {
    await onPlus();
    const before = await written();
    expect(await deliver('charge.dispute.created', null)).toBe('ignored');
    expect(await written()).toEqual(before);
  });

  // SAFETY: mutation check: wrote the UTC day of the period end -> this test failed (17 January)
  it('audits the Gulf day of Stripe’s period end', async () => {
    await onPlus();
    change({ periodEnd: new Date('2027-01-17T21:00:00.000Z') });
    await deliver('customer.subscription.updated');
    const ends = await admin.execute<{ day: string }>(
      sql`select after->>'subscriptionEndsOn' as day from audit.platform_entry where subject_id = ${sara}`,
    );
    expect(ends.map((entry) => entry.day).toSorted()).toEqual(['2026-12-18', '2027-01-18']);
  });

  // SAFETY: mutation check: dropped the `holds` check in applyStripeEvent -> this test failed (applied, and Plus was ended)
  it('a late event of an old subscription does not flip a complimentary Plus', async () => {
    await onPlus();
    change({ ending: true });
    await deliver('customer.subscription.updated');
    now = new Date('2026-12-18T01:00:00.000Z');
    await grantPlus();
    change({ status: 'canceled', endedAt: RENEWS });
    expect(await deliver('customer.subscription.deleted')).toBe('ignored');
    expect(await billing.plusPlan(sara)).toEqual({
      plus: true,
      status: 'cancel_at_period_end',
      until: new Date('2027-02-28T20:00:00.000Z'),
      paid: false,
      atStripe: true,
    });
  });

  // SAFETY: mutation check: dropped the past_due check in grantComplimentaryPlus -> this test failed (the grant went through)
  it('no complimentary Plus is given over a renewal Stripe is still trying to charge', async () => {
    await onPlus();
    renewalFails();
    now = new Date('2026-12-19T09:00:00.000Z');
    await deliver('invoice.payment_failed');
    expect(await plan()).toBe('free');
    await expect(grantPlus()).rejects.toMatchObject({ code: 'already_plus' });
    // The retry goes through: the row still holds the subscription that is being paid.
    change({ status: 'active' });
    expect(await deliver('invoice.paid')).toBe('applied');
    expect(await plan()).toBe('plus');
  });

  it('a subscription Credalent did not make is ignored, and a paying one no account holds is raised', async () => {
    await onPlus();
    change({ candidateAccountId: null });
    expect(await deliver('customer.subscription.deleted')).toBe('ignored');
    change({ candidateAccountId: arjun });
    expect(await deliver('invoice.paid')).toBe('unmatched');
    expect(await plan(arjun)).toBe('free');
    expect(await plan()).toBe('plus');
  });

  it('nothing is stored when Stripe cannot be asked, so its next delivery is applied', async () => {
    await payments.startCheckout(sara);
    payOnPage();
    const id = `evt_${randomUUID()}`;
    let asked = 0;
    hold = async () => {
      asked += 1;
      if (asked === 2) throw new Error('Stripe is away');
    };
    await expect(deliver('invoice.paid', SUB, id)).rejects.toThrow('Stripe is away');
    expect((await written()).events).toBe(0);
    expect(await deliver('invoice.paid', SUB, id)).toBe('applied');
    expect(await plan()).toBe('plus');
  });
});

describe('Cancel Plus (AIV-P4-006)', () => {
  const DEC_2 = new Date('2026-12-02T09:00:00.000Z');
  const ENDING = { plus: true, status: 'cancel_at_period_end', until: RENEWS, paid: true, atStripe: true };

  it('Scenario: Cancel and keep Plus to the end of the month', async () => {
    await onPlus();
    now = DEC_2;
    expect(await payments.cancel(sara)).toBe(true);
    expect(requests).toEqual(['end at the period end']);
    expect(await billing.plusPlan(sara)).toEqual(ENDING);
    const [entry] = await admin.execute<Record<string, unknown>>(
      sql`select note, before, after from audit.platform_entry where subject_id = ${sara} order by occurred_at desc limit 1`,
    );
    expect(entry).toEqual({
      note: 'Cancelled by the candidate',
      before: { status: 'active' },
      after: { status: 'cancel_at_period_end', subscriptionEndsOn: '2026-12-18' },
    });
    // Stripe's own event finds it recorded, and a second press changes nothing.
    const before = await written();
    await deliver('customer.subscription.updated');
    expect(await payments.cancel(sara)).toBe(true);
    expect(await written()).toEqual({ ...before, events: before.events + 1 });
  });

  it('Scenario: Resume before the period ends: it renews on the same day', async () => {
    await onPlus();
    now = DEC_2;
    await payments.cancel(sara);
    now = new Date('2026-12-10T09:00:00.000Z');
    expect(await payments.resume(sara)).toBe(true);
    expect(requests).toEqual(['end at the period end', 'renew']);
    expect(await billing.plusPlan(sara)).toEqual({ ...ENDING, status: 'active' });
  });

  it('Scenario: After Plus ends: it is Free, cannot be resumed and can be bought again', async () => {
    await onPlus();
    await payments.cancel(sara);
    now = new Date('2026-12-19T09:00:00.000Z');
    expect(await plan()).toBe('free');
    expect(await payments.resume(sara)).toBe(false);
    expect(requests).toEqual(['end at the period end']);
    change({ status: 'canceled', endedAt: RENEWS });
    await deliver('customer.subscription.deleted');
    expect(await billing.plusPlan(sara)).toMatchObject({ plus: false, status: 'ended', until: RENEWS });
    expect(await payments.startCheckout(sara)).toEqual({ url: 'https://pay.example/2' });
  });

  it('Scenario: Cancel fails at Stripe: nothing here changes', async () => {
    await onPlus();
    const before = await written();
    hold = async () => {
      throw new Error('Stripe is away');
    };
    await expect(payments.cancel(sara)).rejects.toThrow('Stripe is away');
    expect(await billing.plusPlan(sara)).toEqual({ ...ENDING, status: 'active' });
    expect(await written()).toEqual(before);
  });

  // SAFETY: mutation check: cancelled a failed renewal at the period end too -> this test failed (Stripe would try the card again)
  it('a renewal that failed is cancelled now, so its payment is not tried again', async () => {
    await onPlus();
    renewalFails();
    now = new Date('2026-12-19T09:00:00.000Z');
    await deliver('invoice.payment_failed');
    expect(await payments.cancel(sara)).toBe(true);
    expect(requests).toEqual(['end now', 'void the invoice']);
    // It stopped with the paid month, not on the day of the press; Stripe's event after it says nothing new.
    expect(await billing.plusPlan(sara)).toMatchObject({ plus: false, status: 'ended', until: RENEWS });
    const before = await written();
    await deliver('customer.subscription.deleted');
    expect(await written()).toEqual({ ...before, events: before.events + 1 });
  });

  // SAFETY: mutation check: chose between ending now and at the period end from the row, not from Stripe -> these two tests failed
  it('a renewal just paid keeps its month, though its event has not arrived', async () => {
    await onPlus();
    renewalFails();
    now = new Date('2026-12-19T09:00:00.000Z');
    await deliver('invoice.payment_failed');
    change({ status: 'active' });
    await payments.cancel(sara);
    expect(requests).toEqual(['end at the period end']);
    expect(await billing.plusPlan(sara)).toEqual({ ...ENDING, until: NEXT });
  });

  it('a renewal that just failed is not tried again, though its event has not arrived', async () => {
    await onPlus();
    now = new Date('2026-12-18T01:00:00.000Z');
    renewalFails();
    await payments.cancel(sara);
    expect(requests).toEqual(['end now', 'void the invoice']);
    expect(await billing.plusPlan(sara)).toMatchObject({ plus: false, status: 'ended' });
  });

  it('one Stripe has already ended is recorded as ended', async () => {
    await onPlus();
    change({ status: 'canceled', endedAt: RENEWS });
    expect(await payments.cancel(sara)).toBe(true);
    expect((await row())?.['status']).toBe('ended');
  });

  // SAFETY: mutation check: dropped the check of Stripe's answer in stopPaying -> this test failed (it resolved)
  it('an answer that is still renewing is a failure, never a cancellation', async () => {
    await onPlus();
    ignores = true;
    await expect(payments.cancel(sara)).rejects.toThrow('Stripe did not stop');
    expect((await row())?.['status']).toBe('active');
  });

  it('with no paid Plus there is nothing to cancel or resume, and Stripe is not asked', async () => {
    expect(await payments.cancel(sara)).toBe(false);
    expect(await payments.resume(sara)).toBe(false);
    await payments.startCheckout(sara);
    expect(await payments.cancel(sara)).toBe(false);
    expect(requests).toEqual([]);
  });
});

/** Stripe has used all its retries: it cancels the subscription and leaves the invoice open. */
const givesUp = () => change({ status: 'canceled', endedAt: NEXT });

describe('Close the gaps in Plus payments (AIV-P4-029)', () => {
  // SAFETY: mutation check: removed the `gateway.end` call in applyStripeEvent -> this test and the next failed (the invoice stayed open)
  it('Scenario: The unpaid invoice of an ended Plus can no longer be paid', async () => {
    await onPlus();
    renewalFails();
    await deliver('invoice.payment_failed');
    givesUp();
    const id = `evt_${randomUUID()}`;
    expect(await deliver('customer.subscription.deleted', SUB, id)).toBe('applied');
    expect((await row())?.['status']).toBe('ended');
    expect(requests).toEqual(['void the invoice']);
    const before = await written();
    expect(await deliver('customer.subscription.deleted', SUB, id)).toBe('duplicate');
    expect(await written()).toEqual(before);
  });

  it('Scenario: Stripe cannot void the invoice: nothing is stored, and the next delivery does both', async () => {
    await onPlus();
    renewalFails();
    await deliver('invoice.payment_failed');
    givesUp();
    const [before, id] = [await written(), `evt_${randomUUID()}`];
    refuses = true;
    await expect(deliver('customer.subscription.deleted', SUB, id)).rejects.toThrow('Stripe is away');
    expect(await written()).toEqual(before);
    expect((await row())?.['status']).toBe('past_due');
    refuses = false;
    expect(await deliver('customer.subscription.deleted', SUB, id)).toBe('applied');
    expect((await row())?.['status']).toBe('ended');
    expect(requests).toEqual(['void the invoice']);
  });

  it('Scenario: A payment for an ended Plus is raised for a person, and grants nothing', async () => {
    await onPlus();
    givesUp();
    await deliver('customer.subscription.deleted');
    const raised = { paidAfterEnd: { eventId: 'evt_late', subscriptionId: SUB } };
    const id = `evt_${randomUUID()}`;
    expect(await deliver('invoice.paid', SUB, id)).toEqual({ paidAfterEnd: { eventId: id, subscriptionId: SUB } });
    expect(await plan()).toBe('free');
    // Buying again has let go of the old subscription: its payment is still raised.
    await payments.startCheckout(sara);
    expect(await deliver('invoice.paid', SUB, 'evt_late')).toEqual(raised);
    expect((await row())?.['status']).toBe('pending');
  });

  // SAFETY: mutation check: queued the email on every `invoice.payment_failed` too -> this test and the next failed (more than one)
  it.each([
    ['invoice.payment_failed', 'customer.subscription.updated'],
    ['customer.subscription.updated', 'invoice.payment_failed'],
  ])('Scenario Outline: One email for a failed renewal: %s before %s', async (first, second) => {
    await onPlus();
    renewalFails();
    await deliver(first);
    expect((await written()).emails).toBe(1);
    await deliver(second);
    for (let retry = 0; retry < 3; retry += 1) await deliver('invoice.payment_failed');
    expect((await written()).emails).toBe(1);
  });

  it('Scenario: A later month that fails is a new failure', async () => {
    await onPlus();
    renewalFails();
    await deliver('invoice.payment_failed');
    change({ status: 'active' });
    await deliver('invoice.paid');
    const JAN = change({ status: 'past_due', periodStart: NEXT, periodEnd: new Date('2027-02-18T00:00:00.000Z') });
    await deliver('invoice.payment_failed');
    expect((await written()).emails).toBe(2);
    // And so is one while the month before it is still unpaid.
    change({ periodStart: JAN.periodEnd, periodEnd: new Date('2027-03-18T00:00:00.000Z') });
    await deliver('invoice.payment_failed');
    expect((await written()).emails).toBe(3);
  });

  // SAFETY: mutation check: saved the cancelled subscription over the row instead of settling the checkout -> this test failed (the complimentary Plus ended)
  // SAFETY: mutation check: settled it without the customer's id -> this test failed (the customer outlived the account)
  it('Scenario: A refunded checkout does not block a complimentary Plus from ending cleanly', async () => {
    await payments.startCheckout(sara);
    payOnPage();
    await grantPlus();
    const given = await billing.plusPlan(sara);
    const before = await written();
    change({ status: 'canceled', endedAt: START });
    expect(await deliver('customer.subscription.deleted')).toBe('applied');
    expect(await row()).toMatchObject({ checkout_id: null, checkout_session_id: null, stripe_subscription_id: null });
    expect(await billing.plusPlan(sara)).toEqual({ ...given, atStripe: true });
    expect(await written()).toEqual({ ...before, events: before.events + 1 });
    now = new Date('2027-03-01T09:00:00.000Z');
    expect(await payments.startCheckout(sara)).toEqual({ url: 'https://pay.example/2' });
    // The customer that payment made is still known, and goes with the account.
    await payments.close(sara);
    expect(customers.size).toBe(0);
  });
});

describe('Deleting the account (AIV-P4-006)', () => {
  // SAFETY: mutation check: `close` ended it at the period end, as cancelling does -> this test and the third failed
  it('a paid Plus ends now, so not even a renewal already started is charged', async () => {
    await onPlus();
    await payments.close(sara);
    expect(requests).toEqual(['end now', 'delete cus_1']);
    expect((await row())?.['status']).toBe('ended');
  });

  // SAFETY: mutation check: removed the `deleteCustomer` call -> every case of this test and the next failed (the customer stayed)
  it.each([
    ['active', async () => {}],
    ['cancel_at_period_end', async () => void (await payments.cancel(sara))],
    [
      'past_due',
      async () => {
        renewalFails();
        await deliver('invoice.payment_failed');
      },
    ],
    [
      'ended',
      async () => {
        change({ status: 'canceled', endedAt: RENEWS });
        await deliver('customer.subscription.deleted');
      },
    ],
  ])('Scenario Outline: Deleting the account deletes the Stripe customer: %s (AIV-P4-029)', async (status, reach) => {
    await onPlus();
    await reach();
    expect((await row())?.['status']).toBe(status);
    await payments.close(sara);
    expect(customers.size).toBe(0);
    expect(subs.get(SUB)?.status).toBe('canceled');
    expect(openInvoice).toBe(false);
    expect(await row()).toMatchObject({ status: 'ended', stripe_customer_id: null });
    expect((await billing.plusPlan(sara)).atStripe).toBe(false);
  });

  it('a customer left from an earlier Plus goes too, with a payment page open or a complimentary Plus on', async () => {
    await onPlus();
    change({ status: 'canceled', endedAt: START });
    await deliver('customer.subscription.deleted');
    await payments.startCheckout(sara);
    await grantPlus();
    await payments.close(sara);
    expect(customers.size).toBe(0);
    expect(await row()).toMatchObject({ status: 'cancel_at_period_end', stripe_customer_id: null });
  });

  // SAFETY: mutation check: left the checkout id when the customer goes -> this test failed (the same key with another request)
  it('an account whose deletion did not finish can be deleted again, or buy again, though its page was never saved', async () => {
    await onPlus();
    change({ status: 'canceled', endedAt: START });
    await deliver('customer.subscription.deleted');
    await payments.startCheckout(sara);
    await admin.execute(
      sql`update billing.subscription set checkout_session_id = null where candidate_account_id = ${sara}`,
    );
    await payments.close(sara);
    await payments.close(sara);
    expect(await payments.startCheckout(sara)).toEqual({ url: 'https://pay.example/3' });
  });

  // SAFETY: mutation check: swallowed the error of `deleteCustomer` -> this test failed (it resolved)
  it('Scenario: Stripe fails while the account is being deleted: refused, and trying again finishes it (AIV-P4-029)', async () => {
    await onPlus();
    const [before, stored] = [await written(), await row()];
    refuses = true;
    await expect(payments.close(sara)).rejects.toThrow('Stripe is away');
    expect(await written()).toEqual(before);
    expect(await row()).toEqual(stored);
    refuses = false;
    // Deleted at Stripe by the first try, whose answer never came.
    customers.clear();
    await payments.close(sara);
    await payments.close(sara);
    expect(await row()).toMatchObject({ status: 'ended', stripe_customer_id: null });
  });

  // SAFETY: mutation check: `close` skipped the open payment page -> this test and the next failed
  it('a payment page open in another tab can take no payment any more', async () => {
    await payments.startCheckout(sara);
    await payments.close(sara);
    expect([...pages.values()].map((p) => p.status)).toEqual(['expired']);
    expect(requests).toEqual([]);
  });

  it('a page paid a moment ago is cancelled, before its event arrives and after', async () => {
    await payments.startCheckout(sara);
    payOnPage();
    await payments.close(sara);
    expect(requests).toEqual(['end now', 'delete cus_1']);
    await deliver('checkout.session.completed');
    expect((await row())?.['status']).toBe('ended');
  });

  it('with nothing at Stripe there is nothing to stop', async () => {
    await payments.close(sara);
    expect(requests).toEqual([]);
  });

  it('is refused when Stripe cannot be asked', async () => {
    await onPlus();
    hold = async () => {
      throw new Error('Stripe is away');
    };
    await expect(payments.close(sara)).rejects.toThrow('Stripe is away');
  });
});

const allMembers = () => createSalesReads(app).plusMembers();
/** The member Sara's subscription still leads to. */
const link = async () =>
  (
    await admin.execute<{ plus_member_id: string | null }>(
      sql`select plus_member_id from billing.subscription where candidate_account_id = ${sara}`,
    )
  )[0]?.plus_member_id;

describe('Real Plus members on the Business dashboard (AIV-P2-228)', () => {
  /** The members this test added; the table is shared, and never deleted from. */
  let earlier: Set<string>;
  const members = async () => (await allMembers()).filter((m) => !earlier.has(m.id));
  /** Customers > Plus members, as the dashboard counts them on a Gulf day. */
  const counted = async (today: string) =>
    customersIn(
      {
        today,
        pilot: false,
        money: false,
        companies: [],
        plus: await members(),
        months: [],
        visits: [],
        requests: [],
        team: [],
        decisionOn: null,
      },
      today.slice(0, 7),
    ).plus;
  const PAYING = { startedOn: '2026-11-18', endedOn: null, netMinor: 4667, leaveReason: null, example: false };
  const NO_VAT_RULE = new Date('2017-12-01T09:00:00.000Z');
  const DEC_18 = new Date('2026-12-18T09:00:00.000Z');

  beforeEach(async () => {
    earlier = new Set((await allMembers()).map((m) => m.id));
  });

  it('Scenario: A first payment adds a member: the Gulf date, the price without VAT and no account id', async () => {
    // 01:00 on 18 November in the Gulf.
    now = new Date('2026-11-17T21:00:00.000Z');
    await payments.startCheckout(sara);
    payOnPage();
    expect(await members()).toEqual([]);
    expect(await counted('2026-11-18')).toBe(0);
    await deliver('checkout.session.completed');
    const [member, ...more] = await members();
    expect(more).toEqual([]);
    // The whole row: a column that named the account would show here.
    expect(member).toEqual({ id: expect.any(String), ...PAYING });
    expect(member?.id).not.toBe(sara);
    // Version 4: random, with no time in it to match against the account's own rows.
    expect(member?.id[14]).toBe('4');
    expect(await counted('2026-11-18')).toBe(1);
  });

  it("Scenario: The same event twice, the payment's other event or a renewal leaves one row", async () => {
    await payments.startCheckout(sara);
    payOnPage();
    const id = `evt_${randomUUID()}`;
    expect(await deliver('checkout.session.completed', SUB, id)).toBe('applied');
    const first = await members();
    expect(await deliver('checkout.session.completed', SUB, id)).toBe('duplicate');
    await deliver('invoice.paid');
    now = DEC_18;
    change({ periodStart: RENEWS, periodEnd: NEXT });
    expect(await deliver('invoice.paid')).toBe('applied');
    expect(await billing.plusPlan(sara)).toMatchObject({ until: NEXT });
    expect(await members()).toEqual(first);
    expect(first).toMatchObject([PAYING]);
  });

  // SAFETY: mutation check: removed `onConflictDoNothing` in addMember -> this test failed (the primary key refused the second row)
  it('the first payment applied again, by a row put back to before it, is still one row', async () => {
    await payments.startCheckout(sara);
    const before = await row();
    payOnPage();
    await deliver('checkout.session.completed');
    const first = await members();
    await admin.execute(sql`update billing.subscription set plan = 'free', status = 'pending',
      stripe_subscription_id = null, checkout_id = ${before?.['checkout_id']} where candidate_account_id = ${sara}`);
    expect(await deliver('invoice.paid')).toBe('applied');
    expect(await plan()).toBe('plus');
    expect(await members()).toEqual(first);
  });

  it('the two events of one payment at the same moment leave one row', async () => {
    await payments.startCheckout(sara);
    payOnPage();
    expect(await Promise.all([deliver('checkout.session.completed'), deliver('invoice.paid')])).toEqual([
      'applied',
      'applied',
    ]);
    expect(await members()).toMatchObject([PAYING]);
  });

  // SAFETY: mutation check: added the member on every change, not on the first payment alone -> this test failed (vat_missing)
  it('with no VAT rule in force, cancelling, resuming and a renewal still work', async () => {
    await onPlus();
    // The first rule starts on 1 January 2018, and rules are never removed.
    now = NO_VAT_RULE;
    expect(await payments.cancel(sara)).toBe(true);
    expect(await members()).toMatchObject([{ ...PAYING, endedOn: '2026-12-18' }]);
    expect(await payments.resume(sara)).toBe(true);
    change({ periodStart: RENEWS, periodEnd: NEXT });
    expect(await deliver('invoice.paid')).toBe('applied');
    expect(await billing.plusPlan(sara)).toMatchObject({ status: 'active', until: NEXT });
    expect(await members()).toMatchObject([PAYING]);
  });

  it('with no VAT rule in force, a first payment stores nothing, and its next delivery is applied', async () => {
    await payments.startCheckout(sara);
    payOnPage();
    const [id, today] = [`evt_${randomUUID()}`, now];
    now = NO_VAT_RULE;
    await expect(deliver('invoice.paid', SUB, id)).rejects.toThrow('vat_missing');
    expect(await plan()).toBe('free');
    expect(await members()).toEqual([]);
    now = today;
    expect(await deliver('invoice.paid', SUB, id)).toBe('applied');
    expect(await members()).toMatchObject([PAYING]);
  });

  // SAFETY: mutation check: kept `plusMemberId` in savePaid when Plus ends -> this test and the failed renewal's failed (the id was still there)
  it('Scenario: Plus ends by cancelling: paid to the end of the month, and resuming takes the end away', async () => {
    await onPlus();
    await payments.cancel(sara);
    expect(await members()).toMatchObject([{ ...PAYING, endedOn: '2026-12-18' }]);
    expect([await counted('2026-12-17'), await counted('2026-12-18')]).toEqual([1, 0]);
    await payments.resume(sara);
    expect(await members()).toMatchObject([PAYING]);
    await payments.cancel(sara);
    now = DEC_18;
    change({ status: 'canceled', endedAt: RENEWS });
    await deliver('customer.subscription.deleted');
    expect(await members()).toMatchObject([{ ...PAYING, endedOn: '2026-12-18' }]);
    expect(await link()).toBeNull();
  });

  // SAFETY: mutation check: dropped the `past_due` check in countMember -> this test failed (the end moved to January)
  it('Scenario: Plus ends by a failed renewal: the day stays through a second unpaid month', async () => {
    await onPlus();
    now = DEC_18;
    renewalFails();
    await deliver('invoice.payment_failed');
    const ended = [{ ...PAYING, endedOn: '2026-12-18' }];
    expect(await members()).toMatchObject(ended);
    change({ periodStart: NEXT, periodEnd: new Date('2027-02-18T00:00:00.000Z') });
    await deliver('invoice.payment_failed');
    givesUp();
    await deliver('customer.subscription.deleted');
    expect(await members()).toMatchObject(ended);
    expect(await link()).toBeNull();
  });

  it('a failed renewal paid with another card is the same member, paying again', async () => {
    await onPlus();
    now = DEC_18;
    renewalFails();
    await deliver('invoice.payment_failed');
    change({ status: 'active' });
    await deliver('invoice.paid');
    expect(await members()).toMatchObject([PAYING]);
  });

  it('Scenario: Plus ends by deleting the account: the row stays, and nothing leads from it to the account', async () => {
    await onPlus();
    const [member] = await members();
    expect(await link()).toBe(member?.id);
    now = new Date('2026-12-02T09:00:00.000Z');
    await payments.close(sara);
    expect(await members()).toEqual([{ ...member, endedOn: '2026-12-02' }]);
    expect(await link()).toBeNull();
  });

  it('an account deleted on the day it paid has paid for that day', async () => {
    await onPlus();
    await payments.close(sara);
    expect(await members()).toMatchObject([{ ...PAYING, endedOn: '2026-11-19' }]);
  });

  it('buying Plus again after it ended is a new member, and the first row keeps its end', async () => {
    await onPlus();
    now = DEC_18;
    change({ status: 'canceled', endedAt: RENEWS });
    await deliver('customer.subscription.deleted');
    await payments.startCheckout(sara);
    payOnPage(`${SUB}_2`);
    await deliver('invoice.paid', `${SUB}_2`);
    const rows = (await members()).toSorted((a, b) => a.startedOn.localeCompare(b.startedOn));
    expect(rows).toMatchObject([
      { ...PAYING, endedOn: '2026-12-18' },
      { ...PAYING, startedOn: '2026-12-18' },
    ]);
  });

  it('a payment refunded before any event of it arrived adds nobody', async () => {
    await payments.startCheckout(sara);
    payOnPage();
    change({ status: 'canceled', endedAt: START });
    await deliver('customer.subscription.deleted');
    expect(await members()).toEqual([]);
  });

  // SAFETY: mutation check: kept `plusMemberId` in settleCheckout -> this test failed (the id outlived the account)
  it('Scenario: A complimentary Plus writes no row, and leaves the row of a Plus that was paid before it', async () => {
    await grantPlus();
    expect(await plan()).toBe('plus');
    expect(await members()).toEqual([]);
    [sara, SUB] = [arjun, `sub_${arjun}`];
    await onPlus();
    await payments.cancel(sara);
    now = DEC_18;
    await grantPlus();
    expect(await members()).toMatchObject([{ ...PAYING, endedOn: '2026-12-18' }]);
    await payments.close(sara);
    expect(await link()).toBeNull();
  });
});

const asSara = (query: ReturnType<typeof sql>) => withCandidateAccount(app, sara, (tx) => tx.execute(query));

describe('isolation of the new tables', () => {
  // SAFETY: mutation check: replaced each table's policy USING with true in 0023 -> its case failed (every account's rows came back)
  it.each(['billing.stripe_events', 'billing.outbox'])('%s shows an account its own rows only', async (table) => {
    await onPlus();
    const read = (account: string) =>
      withCandidateAccount(app, account, (tx) => tx.execute(sql`select id from ${sql.raw(table)}`));
    expect(await read(arjun)).toHaveLength(0);
    expect(await read(sara)).toHaveLength(1);
    expect(await app.execute(sql`select id from ${sql.raw(table)}`)).toHaveLength(0);
  });

  it('an applied event is never changed or removed by the app role', async () => {
    await onPlus();
    await expect(asSara(sql`update billing.stripe_events set id = 'evt_other'`)).rejects.toThrow();
    await expect(asSara(sql`delete from billing.stripe_events`)).rejects.toThrow();
  });

  it('the relay sends PlanChanged.v1 and can read nothing else of billing', async () => {
    await onPlus();
    const relayDb = createDb(urlFor('aivera_relay'), { max: 1 });
    try {
      const sent: unknown[] = [];
      await createRelay({
        db: relayDb,
        schemas: ['billing'],
        queueFor: () => 'candidates',
        batchSize: 1000,
        send: async (_queue, envelope) => void sent.push([envelope.type, envelope.payload]),
        now: () => new Date('2027-06-01T00:00:00.000Z'),
      })();
      expect(sent).toContainEqual(['PlanChanged.v1', { candidateAccountId: sara }]);
      await expect(relayDb.execute(sql`select * from billing.subscription`)).rejects.toThrow();
    } finally {
      await relayDb.$client.end();
    }
  });
});
