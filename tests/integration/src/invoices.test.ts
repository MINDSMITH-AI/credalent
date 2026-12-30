import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import {
  InvoiceError,
  SubscriptionError,
  type BillingDetails,
  type FinanceSettings,
  type InvoiceEmail,
  type Invoices,
  type PlanFeatures,
  type PlanFields,
} from '@credalent/billing';
import {
  createInvoiceRun,
  createInvoices,
  createEntitlements,
  createPlans,
  createSalesReads,
  createSubscriptions,
  createVatMaster,
} from '@credalent/billing/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { transactionsOf, transactionsView } from '../../../apps/web/src/features/ops/domain/transactions.ts';

// AIV-P5-046 to AIV-P5-051 and AIV-P5-069: invoices and credit notes on real PostgreSQL, as the non-owner aivera_app
// role. Synthetic cast only: each customer is a workspace id here.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-000000000009';

let now = new Date('2026-12-01T09:00:00.000Z');
let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
// A second connection: a race needs two transactions open at once.
let app2: Db;
let audit: ReturnType<typeof createAudit>;
let invoices: Invoices;
let teamId = '';
/** What the app was asked to email, and what an undo took back. */
let emails: InvoiceEmail[] = [];
let cancelled: string[] = [];
let alreadySent = false;
let failures: [workspaceId: string, code: string][] = [];
/** Which drawing a PDF is: one drawn again is another. */
let drawn = 0;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const teamFeatures: PlanFeatures = {
  'intake.email': { kind: 'on' },
  'intake.outlook': { kind: 'off' },
  'intake.cvs': { kind: 'number', value: 200 },
  'evidence.checks': { kind: 'number', value: 500 },
  'evidence.authorship': { kind: 'on' },
  'interviews.calendar': { kind: 'on' },
  'interviews.live': { kind: 'off' },
  'lang.arabic': { kind: 'off' },
  'brand.workspace': { kind: 'on' },
  'packs.client': { kind: 'off' },
  'brand.domain': { kind: 'off' },
  'auth.sso': { kind: 'off' },
  'export.audit': { kind: 'off' },
  'api.access': { kind: 'off' },
  'api.connector': { kind: 'off' },
};
// The artboards' Team plan: AED 1,450 a month before VAT, 10 members, extra members AED 120.
const team: PlanFields = {
  audience: 'workspace',
  name: 'Team',
  description: 'For a hiring team.',
  pricing: 'list',
  price: aed(145_000),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 14,
  membersIncluded: 10,
  liveJobs: 5,
  extraMember: aed(12_000),
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features: teamFeatures,
};

const SETTINGS: FinanceSettings = {
  legalName: 'Credalent Example FZ-LLC',
  address: '1 Example Street, Dubai',
  trn: '100000000000003',
  accountName: 'Credalent Example FZ-LLC',
  iban: 'AE070331234567890123456',
  billingEmail: 'billing@example.com',
};
const DETAILS: BillingDetails = {
  legalName: 'Gulf Talent Partners LLC',
  address: 'Office 1204, Example Tower, Dubai',
  countryKey: 'ae',
  trn: '100234567890003',
  contactName: 'Maya Haddad',
  contactEmail: 'finance@gulftalent.example.com',
};

const ports = {
  render: async (document: { number: string | null; seller: FinanceSettings | null }) => {
    drawn += 1;
    return new TextEncoder().encode(`PDF ${document.number ?? 'Draft'} ${document.seller?.iban} #${drawn}`);
  },
  queueEmail: async (_tx: unknown, _workspaceId: string, email: InvoiceEmail) => void emails.push(email),
  cancelEmail: async (_tx: unknown, _workspaceId: string, causedBy: string) => {
    if (alreadySent) return false;
    cancelled.push(causedBy);
    return true;
  },
};
const code = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) =>
      error instanceof InvoiceError || error instanceof SubscriptionError ? error.code : String(error),
  );
/** The constraint a raw statement broke, as the safe query error names it. */
const refusal = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => /\(23514, (\w+)\)/.exec(String(error))?.[1] ?? String(error),
  );
const key = () => crypto.randomUUID();
/** The worker's pass over one workspace; the drafts it leaves are read from the list, newest first. */
const run = (workspaceId: string, db = app) =>
  createInvoiceRun({
    pilot: false,
    db,
    audit: createAudit(db),
    workspaceIds: async () => [workspaceId],
    onFailed: (...f) => void failures.push(f),
    now: () => now,
  })();
const log = (action: string) =>
  admin.execute<{ actor_id: string; note: string | null; subject_id: string; after: Record<string, unknown> | null }>(
    sql`select actor_id, note, subject_id, after from audit.platform_entry where action = ${action} order by occurred_at, id`,
  );

const subscriptions = () =>
  createSubscriptions(
    app,
    audit,
    {
      workspaceExists: async () => true,
      accountExists: async () => true,
      seatsInUse: async () => 0,
      onSubscribed: async () => {},
    },
    () => now,
  );
const subscribing = (workspaceId: string, { startsOn, members = 10 }: { startsOn: string; members?: number }) => ({
  workspaceId,
  planId: teamId,
  members,
  period: 'monthly' as const,
  startsOn,
  payment: 'invoice' as const,
  addOns: [],
  overrides: [],
  reason: 'Pilot agreement',
});

/** A customer with its own workspace: the subscription is optional, the billing details are filled in. */
async function customer(subscription?: { startsOn: string; members?: number }) {
  const workspaceId = key();
  if (subscription)
    await subscriptions().createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: key(),
      fields: subscribing(workspaceId, subscription),
    });
  await invoices.saveDetails({ operatorId: PIA, workspaceId, reason: 'From the signed order', details: DETAILS });
  return workspaceId;
}
/** A hand-made draft of one line, `unitMinor` before VAT. */
async function draft(workspaceId: string, unitMinor = 100_000, quantity = 1) {
  const id = await invoices.start({ operatorId: PIA, workspaceId });
  const opened = await get(workspaceId, id);
  await invoices.save({
    operatorId: PIA,
    workspaceId,
    id,
    version: opened.version,
    lines: [{ name: 'Onboarding workshop', quantity, unitMinor }],
    periodFrom: '2026-12-01',
    periodTo: '2026-12-31',
    termsDays: 14,
  });
  return id;
}
async function get(workspaceId: string, id: string) {
  const found = await invoices.get({ workspaceId, id });
  if (!found) throw new Error('no such invoice');
  return found;
}
const send = async (workspaceId: string, id: string, requestKey = key()) => {
  const { version } = await get(workspaceId, id);
  return invoices.send({ operatorId: PIA, workspaceId, id, requestKey, version });
};
/** A sent invoice whose undo window has passed. */
async function sent(workspaceId: string, unitMinor?: number, quantity?: number) {
  const id = await draft(workspaceId, unitMinor, quantity);
  await send(workspaceId, id);
  now = new Date(now.getTime() + 60_000);
  return id;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  app2 = createDb(urlFor('aivera_app'), { max: 1 });
  audit = createAudit(app);
  const plans = createPlans(app, audit);
  teamId = await plans.createPlan({ operatorId: PIA, fields: team });
  await plans.putOnSale({ operatorId: PIA, planId: teamId, reason: 'Team goes on sale for the pilot' });
  invoices = createInvoices(app, audit, ports, () => now);
});
beforeEach(() => {
  now = new Date('2026-12-01T09:00:00.000Z');
  emails = [];
  cancelled = [];
  alreadySent = false;
  failures = [];
});
afterAll(async () => {
  await app?.$client.end();
  await app2?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

const lastNumber = async () =>
  (await admin.execute<{ last: number }>(sql`select last from billing.invoice_series where series = 'CR-INV-2026'`))[0]
    ?.last;

describe('Finance settings and billing details (AIV-P5-046)', () => {
  it('nothing is sent before finance has filled in its own details, and saving them says only that they changed', async () => {
    const gulf = await customer();
    expect(await invoices.settings()).toBeNull();
    const id = await draft(gulf);
    expect(await code(send(gulf, id))).toBe('settings_missing');
    await invoices.saveSettings({ operatorId: PIA, reason: 'Registered for VAT', settings: SETTINGS });
    expect(await invoices.settings()).toEqual(SETTINGS);
    const [entry] = await log('finance.settings_changed');
    expect(entry).toMatchObject({ actor_id: PIA, note: 'Registered for VAT', after: null });
    expect(await code(invoices.saveSettings({ operatorId: PIA, reason: '', settings: SETTINGS }))).toBe(
      'reason_required',
    );
  });

  it('a customer without billing details cannot be sent an invoice, and the log holds none of what they say', async () => {
    const bare = key();
    const id = await draft(bare);
    expect(await code(send(bare, id))).toBe('details_missing');
    expect(emails).toEqual([]);
    await customer();
    const entries = await admin.execute(sql`select * from audit.platform_entry`);
    expect(JSON.stringify(entries)).not.toContain('Maya');
    expect(JSON.stringify(entries)).not.toContain('gulftalent');
    expect(JSON.stringify(entries)).not.toContain('100234567890003');
  });
});

describe('The monthly run (AIV-P5-047)', () => {
  it('drafts each subscription month once: the plan, extra members and last month’s usage, with VAT', async () => {
    const demo = await customer({ startsOn: '2026-12-01', members: 12 });
    expect(await run(demo)).toEqual({ drafted: 1, failed: 0 });
    expect(await run(demo)).toEqual({ drafted: 0, failed: 0 });
    const newest = async () => get(demo, (await invoices.listOf(demo))[0]?.id ?? '');
    const made = await newest();
    expect(made).toMatchObject({
      status: 'draft',
      number: null,
      periodFrom: '2026-12-01',
      periodTo: '2026-12-31',
      subtotalMinor: 169_000,
      vatMinor: 8_450,
      totalMinor: 177_450,
    });
    expect(made.lines.map((l) => [l.kind, l.quantity, l.unitMinor])).toEqual([
      ['plan_monthly', 1, 145_000],
      ['extra_members', 2, 12_000],
    ]);
    await admin.execute(sql`insert into billing.usage_meter
      (workspace_id, feature_key, month, used, overage_units, overage_amount_minor, updated_at)
      values (${demo}, 'evidence.checks', '2026-12', 524, 24, 12000, now())`);
    now = new Date('2027-01-01T00:10:00.000Z');
    await run(demo);
    const next = await newest();
    expect(next.lines.at(-1)).toMatchObject({ kind: 'overage', quantity: 24, unitMinor: 500 });
    expect(next.subtotalMinor).toBe(181_000);
    expect(await invoices.listOf(demo)).toHaveLength(2);
    expect((await log('invoice.drafted')).some((e) => e.actor_id === '00000000-0000-0000-0000-000000000000')).toBe(
      true,
    );
  });

  it('two runs at once make one draft', async () => {
    const sample = await customer({ startsOn: '2026-12-01' });
    const made = await Promise.all([run(sample), run(sample, app2)]);
    expect(made.map((m) => m.failed)).toEqual([0, 0]);
    expect(await invoices.listOf(sample)).toHaveLength(1);
  });

  // SAFETY: mutation check: the pilot check removed from createInvoiceRun -> this test failed
  it('makes none while the pilot runs', async () => {
    const demo = await customer({ startsOn: '2026-12-01' });
    const swept = await createInvoiceRun({
      pilot: true,
      db: app,
      audit,
      workspaceIds: async () => [demo],
      onFailed: (...failure) => void failures.push(failure),
      now: () => now,
    })();
    expect(swept).toEqual({ drafted: 0, failed: 0 });
    expect(await invoices.listOf(demo)).toEqual([]);
  });

  it('names a draft that could not be made by the workspace’s id and the refusal, leaves nothing half made, and goes on', async () => {
    const [demo, sample] = [await customer({ startsOn: '2026-12-01' }), await customer({ startsOn: '2026-12-01' })];
    let first = true;
    const failing = {
      ...audit,
      recordPlatform: async (...entry: Parameters<typeof audit.recordPlatform>) => {
        if (first) {
          first = false;
          throw new SubscriptionError('vat_missing');
        }
        return audit.recordPlatform(...entry);
      },
    };
    const swept = await createInvoiceRun({
      pilot: false,
      db: app,
      audit: failing,
      workspaceIds: async () => [demo, sample],
      onFailed: (...failure) => void failures.push(failure),
      now: () => now,
    })();
    expect(swept).toEqual({ drafted: 1, failed: 1 });
    expect(failures).toEqual([[demo, 'vat_missing']]);
    expect(await invoices.listOf(demo)).toEqual([]);
    expect(await invoices.listOf(sample)).toHaveLength(1);
  });

  // SAFETY: mutation check: drafted on the UTC day (draftMonth) -> this test failed (January was drafted)
  it('counts the subscription month from Gulf midnight, as the renewal day does', async () => {
    const demo = await customer({ startsOn: '2027-01-01' });
    now = new Date('2026-12-31T19:59:00.000Z');
    expect(await run(demo)).toEqual({ drafted: 0, failed: 0 });
    now = new Date('2027-01-31T20:00:00.000Z');
    expect(await run(demo)).toEqual({ drafted: 1, failed: 0 });
    expect((await invoices.listOf(demo))[0]).toMatchObject({ periodFrom: '2027-02-01', periodTo: '2027-02-28' });
    expect((await subscriptions().subscriptionOf(demo))?.renewsOn).toBe('2027-03-01');
  });

  it('nothing is drafted without a subscription or before it starts', async () => {
    expect(await run(await customer())).toEqual({ drafted: 0, failed: 0 });
    expect(await run(await customer({ startsOn: '2026-12-15' }))).toEqual({ drafted: 0, failed: 0 });
  });
});

describe('Create and edit (AIV-P5-049)', () => {
  it('opens the month’s draft, keeps the subscription’s lines and makes every amount again', async () => {
    const demo = await customer({ startsOn: '2026-12-01' });
    const id = await invoices.start({ operatorId: PIA, workspaceId: demo });
    expect(await invoices.start({ operatorId: PIA, workspaceId: demo })).toBe(id);
    const { version } = await get(demo, id);
    const save = (v: string) =>
      invoices.save({
        operatorId: PIA,
        workspaceId: demo,
        id,
        version: v,
        lines: [{ name: 'Onboarding workshop', quantity: 1, unitMinor: 50_000 }],
        periodFrom: '2020-01-01',
        periodTo: '2020-01-31',
        termsDays: 14,
      });
    now = new Date(now.getTime() + 1_000);
    await save(version);
    expect(await get(demo, id)).toMatchObject({
      periodFrom: '2026-12-01', // the subscription's month is not the operator's to change
      termsDays: 14,
      subtotalMinor: 195_000,
      vatMinor: 9_750,
      lines: [{ kind: 'plan_monthly' }, { kind: 'manual', name: 'Onboarding workshop' }],
    });
    // The version it was opened on is gone: a second tab never overwrites the first.
    expect(await code(save(version))).toBe('changed');
  });

  it('an invoice with no lines is not sent', async () => {
    const gulf = await customer();
    const id = await invoices.start({ operatorId: PIA, workspaceId: gulf });
    expect(await code(send(gulf, id))).toBe('no_lines');
  });
});

describe('Send, undo, remind and paid (AIV-P5-051)', () => {
  it('sending gives the number, keeps the PDF and queues one email that waits 30 seconds', async () => {
    const gulf = await customer();
    const id = await draft(gulf);
    const requestKey = key();
    const { version } = await get(gulf, id);
    const once = () => invoices.send({ operatorId: PIA, workspaceId: gulf, id, requestKey, version });
    await once();
    await once();
    const made = await get(gulf, id);
    expect(made).toMatchObject({
      status: 'sent',
      number: expect.stringMatching(/^CR-INV-2026-\d{4}$/),
      issuedOn: '2026-12-01',
      dueOn: '2026-12-15',
      seller: SETTINGS,
      buyer: DETAILS,
    });
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ kind: 'invoice', to: DETAILS, causedBy: requestKey });
    expect(emails[0]?.notBefore).toEqual(new Date('2026-12-01T09:00:30.000Z'));
    // One press, one entry, however often it is sent again.
    const entries = await log('invoice.sent');
    expect(entries.filter((entry) => entry.subject_id === id)).toHaveLength(1);
    const again = { operatorId: PIA, workspaceId: gulf, id, version: made.version, lines: [], termsDays: 0 as const };
    expect(await code(invoices.save({ ...again, periodFrom: '2026-12-01', periodTo: '2026-12-31' }))).toBe('not_draft');
  });

  // SAFETY: mutation check: `store.pdf(id)` ignored in pdf() -> this test failed
  it('the PDF is the one that was sent, whatever finance changes after', async () => {
    const gulf = await customer();
    const id = await sent(gulf);
    const text = async () => new TextDecoder().decode((await invoices.pdf({ workspaceId: gulf, id }))?.bytes);
    const asSent = await text();
    expect(asSent).toContain(SETTINGS.iban);
    const moved = { ...SETTINGS, iban: 'GB82WEST12345698765432' };
    await invoices.saveSettings({ operatorId: PIA, reason: 'We changed our bank', settings: moved });
    expect(await text()).toBe(asSent);
    await invoices.saveSettings({ operatorId: PIA, reason: 'Back to the first bank', settings: SETTINGS });
  });

  // SAFETY: mutation check: billing details left out of the version in find() -> this test failed
  // SAFETY: mutation check: the version not checked in remind -> this test failed
  it('is not sent to a contact, or with a bank account, that changed since it was opened', async () => {
    now = new Date('2026-12-02T09:00:00.000Z'); // after every other test's change to the finance settings
    const gulf = await customer();
    const id = await draft(gulf);
    const { version } = await get(gulf, id);
    now = new Date(now.getTime() + 1_000);
    const details = { ...DETAILS, contactName: 'Omar Example', contactEmail: 'accounts@gulftalent.example.com' };
    await invoices.saveDetails({ operatorId: PIA, workspaceId: gulf, reason: 'New finance contact', details });
    const old = { operatorId: PIA, workspaceId: gulf, id, requestKey: key(), version };
    expect(await code(invoices.send(old))).toBe('changed');
    expect(emails).toEqual([]);
    await send(gulf, id);
    // A reminder says who it goes to now, not who the invoice went to.
    now = new Date('2026-12-20T09:00:00.000Z');
    await invoices.saveDetails({ operatorId: PIA, workspaceId: gulf, reason: 'Maya is back', details: DETAILS });
    expect(await get(gulf, id)).toMatchObject({ buyer: details, sendTo: DETAILS });
    expect(await code(invoices.remind({ ...old, requestKey: key() }))).toBe('changed');
  });

  // SAFETY: mutation check: the PRINTABLE check removed from send -> this test failed
  it('a plan whose name the PDF cannot print is refused before a number is used', async () => {
    const demo = await customer({ startsOn: '2026-12-01' });
    const id = await invoices.start({ operatorId: PIA, workspaceId: demo });
    await admin.execute(sql`alter table billing.invoice_line disable trigger invoice_line_draft_only`);
    await admin.execute(sql`update billing.invoice_line set name = 'فريق' where invoice_id = ${id}`);
    await admin.execute(sql`alter table billing.invoice_line enable trigger invoice_line_draft_only`);
    const before = await lastNumber();
    expect(await code(send(demo, id))).toBe('name_unprintable');
    expect(await lastNumber()).toBe(before);
  });

  it('a hand-made draft whose send was undone is opened again, so its number is used', async () => {
    const gulf = await customer();
    const id = await draft(gulf);
    await send(gulf, id);
    await invoices.undoSend({ operatorId: PIA, workspaceId: gulf, id });
    expect(await invoices.start({ operatorId: PIA, workspaceId: gulf })).toBe(id);
  });

  // SAFETY: mutation check: trigger invoice_issued_frozen dropped -> this test failed
  // SAFETY: mutation check: trigger invoice_line_draft_only dropped -> this test failed
  // SAFETY: mutation check: the undone columns not limited in invoice_issued_frozen -> this test failed
  it('what was sent stays as it was when the settings change, and the database refuses to rewrite it', async () => {
    const gulf = await customer();
    const id = await sent(gulf);
    await invoices.saveDetails({
      operatorId: PIA,
      workspaceId: gulf,
      reason: 'They moved office',
      details: { ...DETAILS, address: 'Office 9, Example Tower, Dubai' },
    });
    expect((await get(gulf, id)).buyer?.address).toBe(DETAILS.address);
    expect(
      await refusal(
        withWorkspace(app, gulf, (tx) =>
          tx.execute(sql`update billing.invoice set subtotal_minor = 1 where id = ${id}`),
        ),
      ),
    ).toBe('invoice_issued_frozen');
    expect(
      await refusal(
        withWorkspace(app, gulf, (tx) =>
          tx.execute(sql`update billing.invoice set number = 'CR-INV-2026-9999' where id = ${id}`),
        ),
      ),
    ).toBe('invoice_number_frozen');
    expect(
      await refusal(
        withWorkspace(app, gulf, (tx) => tx.execute(sql`delete from billing.invoice_line where invoice_id = ${id}`)),
      ),
    ).toBe('invoice_line_draft_only');
    expect(
      await refusal(
        withWorkspace(app, gulf, (tx) =>
          tx.execute(sql`update billing.invoice set status = 'draft', subtotal_minor = 1 where id = ${id}`),
        ),
      ),
    ).toBe('invoice_issued_frozen');
  });

  // SAFETY: mutation check: the cancelEmail answer ignored in undoSend -> this test failed
  it('undo within 30 seconds makes it a draft again, which keeps its number; later it is refused', async () => {
    const gulf = await customer();
    const id = await draft(gulf);
    const requestKey = key();
    await send(gulf, id, requestKey);
    const { number } = await get(gulf, id);
    now = new Date('2026-12-01T09:00:20.000Z');
    await invoices.undoSend({ operatorId: PIA, workspaceId: gulf, id });
    expect(cancelled).toEqual([requestKey]);
    expect(await get(gulf, id)).toMatchObject({ status: 'draft', number, issuedOn: null });
    await send(gulf, id);
    expect((await get(gulf, id)).number).toBe(number);
    alreadySent = true;
    expect(await code(invoices.undoSend({ operatorId: PIA, workspaceId: gulf, id }))).toBe('undo_too_late');
    alreadySent = false;
    now = new Date('2026-12-01T09:01:00.000Z');
    expect(await code(invoices.undoSend({ operatorId: PIA, workspaceId: gulf, id }))).toBe('undo_too_late');
  });

  it('twenty sent at once hold twenty numbers in a row, with no gap and no repeat', async () => {
    const before = (await lastNumber()) ?? 0;
    const drafts: { workspaceId: string; id: string; version: string }[] = [];
    for (let i = 0; i < 20; i += 1) {
      const workspaceId = await customer();
      const id = await draft(workspaceId);
      drafts.push({ workspaceId, id, version: (await get(workspaceId, id)).version });
    }
    // Two pools, so that sends really overlap.
    const other = createInvoices(app2, createAudit(app2), ports, () => now);
    await Promise.all(
      drafts.map((ref, i) => (i % 2 ? other : invoices).send({ operatorId: PIA, requestKey: key(), ...ref })),
    );
    const rows = await admin.execute<{ n: number }>(
      sql`select right(number, 4)::int as n from billing.invoice where number like 'CR-INV-2026-%' order by number`,
    );
    expect(rows).toHaveLength(before + 20);
    expect(rows.map((row) => row.n)).toEqual(rows.map((_, i) => i + 1));
  });

  it('a send that fails gives its number back', async () => {
    const gulf = await customer();
    const id = await draft(gulf);
    const { version } = await get(gulf, id);
    const before = await lastNumber();
    const broken = createInvoices(
      app,
      audit,
      { ...ports, render: () => Promise.reject(new Error('no PDF')) },
      () => now,
    );
    await expect(broken.send({ operatorId: PIA, workspaceId: gulf, id, requestKey: key(), version })).rejects.toThrow(
      'no PDF',
    );
    expect(await lastNumber()).toBe(before);
    expect((await get(gulf, id)).status).toBe('draft');
  });

  it('a reminder goes only when it is overdue, once in seven days', async () => {
    const gulf = await customer();
    const id = await sent(gulf);
    const remind = async () => {
      const { version } = await get(gulf, id);
      return invoices.remind({ operatorId: PIA, workspaceId: gulf, id, requestKey: key(), version });
    };
    now = new Date('2026-12-15T09:00:00.000Z');
    expect(await code(remind())).toBe('not_overdue');
    now = new Date('2026-12-16T09:00:00.000Z');
    expect((await get(gulf, id)).overdueDays).toBe(1);
    await remind();
    expect(emails.at(-1)).toMatchObject({ kind: 'reminder' });
    now = new Date('2026-12-22T09:00:00.000Z');
    expect(await code(remind())).toBe('reminded_recently');
    now = new Date('2026-12-23T09:00:00.000Z');
    await remind();
    expect(emails.filter((e) => e.kind === 'reminder')).toHaveLength(2);
  });

  it('a payment needs its day and the bank’s reference, and the reference is not in the log', async () => {
    const gulf = await customer();
    const id = await sent(gulf);
    const paid = (paidOn: string, reference: string) =>
      invoices.markPaid({ operatorId: PIA, workspaceId: gulf, id, requestKey: key(), paidOn, reference });
    expect(await code(paid('2026-12-01', ' '))).toBe('reference_required');
    expect(await code(paid('2026-12-02', 'FT-88'))).toBe('paid_on_invalid'); // tomorrow
    await paid('2026-12-01', 'FT-88 from Maya');
    expect(await get(gulf, id)).toMatchObject({ status: 'paid', paidOn: '2026-12-01', overdueDays: 0 });
    expect(JSON.stringify(await log('invoice.paid'))).not.toContain('FT-88');
    expect(await code(paid('2026-12-01', 'FT-89'))).toBe('not_sent');
  });
});

describe('Credit notes (AIV-P5-069)', () => {
  it('take back lines of a paid invoice, in their own series, and leave the invoice as it was', async () => {
    const gulf = await customer();
    const id = await sent(gulf, 50_000, 3);
    await invoices.markPaid({
      operatorId: PIA,
      workspaceId: gulf,
      id,
      requestKey: key(),
      paidOn: '2026-12-01',
      reference: 'FT-1',
    });
    const [line] = (await get(gulf, id)).lines;
    const choice = [{ lineId: line?.id ?? '', quantity: 1 }];
    const preview = await invoices.previewCredit({ workspaceId: gulf, id, choice });
    expect(preview).toEqual({ subtotalMinor: 50_000, vatMinor: 2_500, totalMinor: 52_500, whole: false });
    const requestKey = key();
    const { version } = await get(gulf, id);
    const issue = (reason = 'One session was not held') =>
      invoices.credit({
        operatorId: PIA,
        workspaceId: gulf,
        id,
        choice,
        requestKey,
        version,
        reason,
        totalMinor: preview.totalMinor,
      });
    expect(await code(issue(' '))).toBe('reason_required');
    const noteId = await issue();
    expect(await issue()).toBe(noteId);
    const note = await get(gulf, noteId);
    expect(note).toMatchObject({
      kind: 'credit_note',
      status: 'sent',
      number: expect.stringMatching(/^CR-CN-2026-\d{4}$/),
      totalMinor: 52_500,
      credits: { id },
    });
    expect(emails.at(-1)).toMatchObject({ kind: 'credit_note' });
    expect(await get(gulf, id)).toMatchObject({ status: 'paid', totalMinor: 157_500, credited: 'part' });
    expect((await log('invoice.credited')).at(-1)).toMatchObject({
      subject_id: id,
      note: 'One session was not held',
      after: { creditNoteId: noteId, invoiceTotalMinor: 52_500 },
    });
    // The rest, then nothing is left.
    const rest = await invoices.previewCredit({ workspaceId: gulf, id, choice: 'all' });
    expect(rest).toMatchObject({ totalMinor: 105_000, whole: true });
    expect(
      await code(invoices.previewCredit({ workspaceId: gulf, id, choice: [{ lineId: line?.id ?? '', quantity: 3 }] })),
    ).toBe('credit_too_much');
  });

  // SAFETY: mutation check: `takenBack(stored)` removed from markPaid -> this test failed
  it('an invoice taken back in full is no longer late', async () => {
    const gulf = await customer();
    const id = await sent(gulf);
    now = new Date('2026-12-20T09:00:00.000Z');
    expect((await get(gulf, id)).overdueDays).toBe(5);
    await invoices.credit({
      operatorId: PIA,
      workspaceId: gulf,
      id,
      choice: 'all',
      requestKey: key(),
      version: (await get(gulf, id)).version,
      reason: 'Agreed with the customer',
      totalMinor: 105_000,
    });
    expect(await get(gulf, id)).toMatchObject({ overdueDays: 0, credited: 'whole', status: 'sent' });
    // Nothing is left to pay, so there is no payment to record.
    const paid = { operatorId: PIA, workspaceId: gulf, id, requestKey: key(), paidOn: '2026-12-20', reference: 'FT-1' };
    expect(await code(invoices.markPaid(paid))).toBe('not_sent');
  });

  // SAFETY: mutation check: the undo_open refusal removed -> this test failed
  it('a draft has nothing to credit, and another amount than the preview’s is refused', async () => {
    const gulf = await customer();
    const id = await draft(gulf);
    expect(await code(invoices.previewCredit({ workspaceId: gulf, id, choice: 'all' }))).toBe('not_sent');
    await send(gulf, id);
    const { version } = await get(gulf, id);
    const credit = (totalMinor: number) =>
      invoices.credit({
        operatorId: PIA,
        workspaceId: gulf,
        id,
        choice: 'all',
        requestKey: key(),
        version,
        reason: 'Agreed with the customer',
        totalMinor,
      });
    // What can still be undone may be a draft again.
    expect(await code(credit(105_000))).toBe('undo_open');
    now = new Date(now.getTime() + 60_000);
    expect(await code(credit(1))).toBe('changed');
  });
});

const vatMaster = () => createVatMaster(app, audit, () => now);
const inCountry = (workspaceId: string, countryKey: string, trn: string | null = null) =>
  invoices.saveDetails({
    operatorId: PIA,
    workspaceId,
    reason: 'From the signed order',
    details: { ...DETAILS, countryKey, trn },
  });
const addCountry = async (
  countryKey: string,
  label: string,
  rateBp: number | null = null,
  effectiveFrom = now.toISOString().slice(0, 10),
) =>
  vatMaster().addCountry({
    operatorId: PIA,
    reason: 'Synthetic country',
    expectedVersion: (await vatMaster().list()).version,
    rule: {
      countryKey,
      label,
      treatment: rateBp === null ? 'reverse_charge' : 'standard',
      rateBp,
      currency: 'AED',
      effectiveFrom,
    },
  });

describe('A customer outside the UAE (AIV-P5-074)', () => {
  // SAFETY: mutation check: the reverse_charge_wording refusal removed from `send` -> this test failed (it was sent)
  it('is drafted with no VAT, and never sent while what a reverse-charge invoice must say is a placeholder', async () => {
    await addCountry('sg', 'Singapore');
    const workspaceId = await customer();
    await inCountry(workspaceId, 'sg', '201912345K');
    const id = await draft(workspaceId);
    expect(await get(workspaceId, id)).toMatchObject({
      vatTreatment: 'reverse_charge',
      vatRateBp: 0,
      vatMinor: 0,
      totalMinor: 100_000,
    });
    expect(await code(send(workspaceId, id))).toBe('reverse_charge_wording');
    expect(await get(workspaceId, id)).toMatchObject({ status: 'draft', number: null });
    // SAFETY: mutation check: the same refusal removed from pdf() -> this test failed (the draft was drawn)
    expect(await code(invoices.pdf({ workspaceId, id }))).toBe('reverse_charge_wording');
    expect(emails).toEqual([]);
  });

  // SAFETY: mutation check: `find` joined to the newest VAT version instead of the invoice's own -> this test failed
  it('one that moved after its invoice went out keeps that invoice as issued; the next draft is priced again, then held', async () => {
    const workspaceId = await customer();
    const issued = await sent(workspaceId);
    emails = [];
    const open = await draft(workspaceId);
    expect(await get(workspaceId, open)).toMatchObject({ pdfHeld: false });
    await inCountry(workspaceId, 'sg');
    // What the page goes by, before anything prices the draft again.
    expect(await get(workspaceId, open)).toMatchObject({ vatTreatment: 'standard', pdfHeld: true });
    const listed = await invoices.listOf(workspaceId);
    expect(listed.filter((row) => row.pdfHeld).map((row) => row.id)).toEqual([open]);
    // SAFETY: mutation check: today's treatment left out of pdf() -> this test failed (the draft was drawn at 5%)
    expect(await code(invoices.pdf({ workspaceId, id: open }))).toBe('reverse_charge_wording');
    expect(await invoices.pdf({ workspaceId, id: issued })).not.toBeNull();
    expect(await send(workspaceId, open)).toBe('rate_changed');
    expect(await get(workspaceId, open)).toMatchObject({ vatTreatment: 'reverse_charge', totalMinor: 100_000 });
    expect(await code(send(workspaceId, open))).toBe('reverse_charge_wording');
    expect(emails).toEqual([]);
    expect(await get(workspaceId, issued)).toMatchObject({
      vatTreatment: 'standard',
      vatRateBp: 500,
      totalMinor: 105_000,
      buyer: { countryKey: 'ae' },
    });
  });

  it('back in the UAE, a draft made under reverse charge is priced again and sent with its VAT', async () => {
    const workspaceId = await customer();
    await inCountry(workspaceId, 'sg');
    const id = await draft(workspaceId);
    await inCountry(workspaceId, 'ae');
    expect(await send(workspaceId, id)).toBe('rate_changed');
    expect(await get(workspaceId, id)).toMatchObject({ vatTreatment: 'standard', totalMinor: 105_000 });
    await send(workspaceId, id);
    expect(await get(workspaceId, id)).toMatchObject({ status: 'sent', vatRateBp: 500, vatMinor: 5000 });
  });

  // SAFETY: mutation check: the treatment removed from `send`'s "VAT moved" check -> this test failed (it was sent)
  it('moved to a country at 0%, it is shown again before it is sent: the total is the same, the words are not', async () => {
    await addCountry('kw', 'Kuwait', 0);
    const workspaceId = await customer();
    await inCountry(workspaceId, 'sg');
    const id = await draft(workspaceId);
    await inCountry(workspaceId, 'kw');
    expect(await send(workspaceId, id)).toBe('rate_changed');
    expect(await get(workspaceId, id)).toMatchObject({
      status: 'draft',
      vatTreatment: 'standard',
      totalMinor: 100_000,
    });
    expect(emails).toEqual([]);
  });

  // SAFETY: mutation check: `await store.country()` replaced with 'ae' in `priced` -> this test failed (5% VAT)
  it('its new subscription has its own country’s VAT, in the preview and as stored', async () => {
    const workspaceId = key();
    await inCountry(workspaceId, 'sg');
    const fields = subscribing(workspaceId, { startsOn: '2026-12-01' });
    expect(await subscriptions().previewWorkspaceSubscription(fields)).toMatchObject({
      country: 'Singapore',
      vatTreatment: 'reverse_charge',
      vatRateBp: 0,
      vat: { amountMinor: 0 },
    });
    await subscriptions().createWorkspaceSubscription({ operatorId: PIA, requestKey: key(), fields });
    const [stored] = await admin.execute(sql`
      select s.vat_rate_bp, r.country_key from billing.workspace_subscription s
      join billing.vat_version v on v.id = s.vat_version_id join billing.vat_rule r on r.version = v.version
      where s.workspace_id = ${workspaceId}`);
    expect(stored).toEqual({ vat_rate_bp: 0, country_key: 'sg' });
  });

  // The month's own first day has no rule there; an invoice has the VAT of the day it is issued.
  it('a month that began before its country was added is still drafted', async () => {
    const workspaceId = await customer({ startsOn: '2026-12-01' });
    now = new Date('2026-12-15T09:00:00.000Z');
    await addCountry('nz', 'New Zealand');
    await inCountry(workspaceId, 'nz');
    expect(await run(workspaceId)).toEqual({ drafted: 1, failed: 0 });
  });

  it('is billed only in a country the master has, and one retired since keeps its contact up to date', async () => {
    await addCountry('my', 'Malaysia');
    const [here, late] = [await customer(), await customer()];
    expect(await code(inCountry(here, 'fr'))).toBe('country_unknown');
    await inCountry(here, 'my');
    await vatMaster().retireCountry({
      operatorId: PIA,
      reason: 'Synthetic country retired',
      expectedVersion: (await vatMaster().list()).version,
      countryKey: 'my',
    });
    expect(await code(inCountry(late, 'my'))).toBe('country_unknown');
    expect(await code(inCountry(here, 'my', 'A-123'))).toBeNull();
    expect(await code(invoices.start({ operatorId: PIA, workspaceId: here }))).toBe('vat_missing');
  });

  // SAFETY: mutation check: saveDetails reading the country's latest rule, started or not -> this test failed (it was saved)
  it('is not billed in a country before its first rate starts', async () => {
    await addCountry('th', 'Thailand', 700, '2099-01-01');
    expect(await code(inCountry(await customer(), 'th'))).toBe('country_unknown');
  });

  it('retiring its country leaves an invoice already sent as it was', async () => {
    await addCountry('om', 'Oman', 500);
    const workspaceId = await customer();
    await inCountry(workspaceId, 'om');
    const id = await sent(workspaceId);
    const before = await get(workspaceId, id);
    const pdf = await invoices.pdf({ workspaceId, id });
    await vatMaster().retireCountry({
      operatorId: PIA,
      reason: 'Synthetic country retired',
      expectedVersion: (await vatMaster().list()).version,
      countryKey: 'om',
    });
    expect(before).toMatchObject({ status: 'sent', vatRateBp: 500, buyer: { countryKey: 'om' } });
    expect(await get(workspaceId, id)).toEqual(before);
    expect(await invoices.pdf({ workspaceId, id })).toEqual(pdf);
  });

  it('the database holds a UAE customer to a 15-digit TRN, whatever the app says', async () => {
    const workspaceId = await customer();
    await inCountry(workspaceId, 'sg', '201912345K');
    const set = (country: string) =>
      withWorkspace(app, workspaceId, (tx) =>
        tx.execute(sql`update billing.billing_details set country_key = ${country}`),
      );
    expect(await refusal(set('ae'))).toBe('billing_details_trn_check');
    expect(await refusal(set('SG'))).toBe('billing_details_country_check');
  });
});

describe('Workspace isolation', () => {
  // SAFETY: mutation check: row-level security on billing.invoice disabled -> this test failed
  it('one customer’s invoice is not found under another, in the use cases and in the database', async () => {
    const [gulf, other] = [await customer(), await customer()];
    const id = await sent(gulf);
    expect(await invoices.get({ workspaceId: other, id })).toBeNull();
    expect(await invoices.pdf({ workspaceId: other, id })).toBeNull();
    for (const table of ['invoice', 'invoice_line', 'billing_details']) {
      const seen = await withWorkspace(app, other, (tx) =>
        tx.execute<{ workspace_id: string }>(sql`select workspace_id from ${sql.raw(`billing.${table}`)}`),
      );
      expect(seen.every((row) => row.workspace_id === other)).toBe(true);
      expect(await app.execute(sql`select 1 from ${sql.raw(`billing.${table}`)}`)).toHaveLength(0);
    }
  });
});

const idOf = async (workspaceId: string) => (await subscriptions().subscriptionOf(workspaceId))?.id ?? '';
const companies = async () => (await createSalesReads(app).companies()).map((c) => c.workspaceId);
const rows = (workspaceId: string) =>
  admin.execute<{ reason: string | null; by: string | null }>(
    sql`select delete_reason as reason, deleted_by::text as by from billing.workspace_subscription
      where workspace_id = ${workspaceId} order by created_at, id`,
  );

describe('Soft delete of a subscription made by mistake (AIV-P2-240)', () => {
  const reason = 'Started on the wrong workspace';
  const remove = async (workspaceId: string, over: { subscriptionId?: string } = {}) =>
    subscriptions().deleteSubscription({
      operatorId: PIA,
      workspaceId,
      subscriptionId: over.subscriptionId ?? (await idOf(workspaceId)),
      reason,
    });
  // SAFETY: mutation check: removed `live` from findSubscriptionExtras -> this test failed (the plan was still read)
  // SAFETY: mutation check: removed `live` from readCompanySales -> this test failed (still counted as a sale)
  // SAFETY: mutation check: removed `notDeleted` from invoiceStore.list -> this test failed (the draft was listed)
  it('leaves every read with its drafts, frees the workspace, and can be restored', async () => {
    const demo = await customer({ startsOn: '2026-12-01' });
    await run(demo);
    const [made] = await invoices.listOf(demo);
    const subscriptionId = await idOf(demo);
    const read = () => createEntitlements(app, { pilot: false, now: () => now }).entitlementsFor(demo);
    expect((await read())['packs.client'].source).toBe('plan');
    expect(await companies()).toContain(demo);
    const counted = (await subscriptions().workspacesPerPlan())[teamId] ?? 0;
    const preview = await subscriptions().previewDeleteSubscription(demo);
    expect(preview).toMatchObject({ subscriptionId, planName: 'Team', draftInvoices: 1, trialEndsOn: null });

    await remove(demo);

    expect(await subscriptions().subscriptionOf(demo)).toBeNull();
    expect((await read())['packs.client'].source).not.toBe('plan');
    expect(await companies()).not.toContain(demo);
    expect((await subscriptions().workspacesPerPlan())[teamId] ?? 0).toBe(counted - 1);
    expect(await invoices.listOf(demo)).toEqual([]);
    expect(await invoices.get({ workspaceId: demo, id: made?.id ?? '' })).toBeNull();
    expect(await run(demo)).toEqual({ drafted: 0, failed: 0 });
    // Nothing is erased, and who, when and why are kept.
    expect(await rows(demo)).toEqual([{ reason, by: PIA }]);
    expect(await subscriptions().deletedSubscriptions()).toContainEqual({
      id: subscriptionId,
      workspaceId: demo,
      planName: 'Team',
      deletedAt: now.toISOString(),
      deletedBy: PIA,
      reason,
    });
    const [entry] = (await log('subscription.deleted')).filter((e) => e.subject_id === demo);
    expect(entry).toMatchObject({ actor_id: PIA, note: reason });

    const restore = () =>
      subscriptions().restoreSubscription({ operatorId: PIA, workspaceId: demo, subscriptionId, reason });
    await restore();
    expect((await invoices.listOf(demo)).map((i) => i.id)).toEqual([made?.id]);
    expect(await companies()).toContain(demo);
    expect(await code(restore())).toBe('not_deleted');

    await remove(demo);
    await subscriptions().createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: key(),
      fields: subscribing(demo, { startsOn: '2026-12-01' }),
    });
    expect(await rows(demo)).toHaveLength(2);
    // SAFETY: mutation check: removed the live-subscription refusal from restoreSubscription -> this test failed
    expect(await code(restore())).toBe('workspace_has_subscription');
    expect(await code(remove(demo, { subscriptionId }))).toBe('changed');
  });

  // SAFETY: mutation check: removed the `numbered > 0` refusal from deletionOf -> this test failed (it was deleted)
  it('is refused once an invoice has a number: sent, or taken back after sending', async () => {
    await invoices.saveSettings({ operatorId: PIA, reason: 'Registered for VAT', settings: SETTINGS });
    const demo = await customer({ startsOn: '2026-12-01' });
    await run(demo);
    const invoiceId = (await invoices.listOf(demo))[0]?.id ?? '';
    await send(demo, invoiceId);
    expect(await code(remove(demo))).toBe('invoiced');
    await invoices.undoSend({ operatorId: PIA, workspaceId: demo, id: invoiceId });
    expect((await invoices.listOf(demo))[0]?.status).toBe('draft');
    expect(await code(remove(demo))).toBe('invoiced');
    expect(await code(subscriptions().previewDeleteSubscription(demo))).toBe('invoiced');
    expect(await rows(demo)).toEqual([{ reason: null, by: null }]);
  });
});

// AIV-P2-246: the console's Transactions page is made from each company's invoices, read under its own row-level security.
describe('Transactions (AIV-P2-246)', () => {
  // SAFETY: mutation check: the whole draft guard line removed from transactionsOf -> this test failed. Its status half
  // alone fails no test: an undone send has no issued day either.
  // SAFETY: mutation check: the company filter removed from transactionsView -> this test failed
  it('lists two companies’ issued invoices, a credit note and a payment, and no draft or undone send', async () => {
    await invoices.saveSettings({ operatorId: PIA, reason: 'Registered for VAT', settings: SETTINGS });
    const falcon = await customer();
    const palm = await customer();
    const paid = await sent(falcon, 100_000);
    await invoices.markPaid({
      operatorId: PIA,
      workspaceId: falcon,
      id: paid,
      requestKey: key(),
      paidOn: '2026-12-01',
      reference: 'TT-88',
    });
    const [line] = (await get(falcon, paid)).lines;
    const choice = [{ lineId: line?.id ?? '', quantity: 1 }];
    const { version } = await get(falcon, paid);
    await invoices.credit({
      operatorId: PIA,
      workspaceId: falcon,
      id: paid,
      choice,
      requestKey: key(),
      version,
      reason: 'The workshop was not held',
      totalMinor: (await invoices.previewCredit({ workspaceId: falcon, id: paid, choice })).totalMinor,
    });
    await sent(palm, 200_000);
    // A send taken back keeps its number and is a draft again; another draft was never sent.
    const undone = await draft(palm, 300_000);
    await send(palm, undone);
    await invoices.undoSend({ operatorId: PIA, workspaceId: palm, id: undone });
    expect((await get(palm, undone)).number).not.toBeNull();
    await draft(falcon, 400_000);

    // As the console reads them: each company in its own transaction, with its name.
    const read = [
      ...(await invoices.listOf(falcon)).map((row) => ({ ...row, customer: 'QA Blue Falcon' })),
      ...(await invoices.listOf(palm)).map((row) => ({ ...row, customer: 'QA Palm Tech' })),
    ];
    // Before any date filter, which would hide a draft anyway: it has no day.
    expect(transactionsOf(read)).toHaveLength(4);
    const view = (company?: string) =>
      transactionsView(read, { from: '2026-12-01', to: '2026-12-31', page: 1, ...(company && { company }) });
    const listed = (company?: string) => view(company).rows.map((one) => [one.row.customer, one.type, one.amountMinor]);
    expect(listed(falcon)).toEqual([
      // The credit note came on the paid day, so it is counted.
      ['QA Blue Falcon', 'payment', 0],
      ['QA Blue Falcon', 'credit_note', -105_000],
      ['QA Blue Falcon', 'invoice', 105_000],
    ]);
    expect(view(falcon).totals).toEqual({ invoicedMinor: 105_000, creditedMinor: 105_000, paidMinor: 0 });
    expect(listed(palm)).toEqual([['QA Palm Tech', 'invoice', 210_000]]);
    expect(view().total).toBe(4);
    expect(view().totals).toEqual({ invoicedMinor: 315_000, creditedMinor: 105_000, paidMinor: 0 });
  });
});
