// Builds the billing module for an app (ADR-002: only apps import this).
import { InvoiceError } from './domain/invoice.ts';
import { VatError } from './domain/vat.ts';
import { SubscriptionError } from './domain/workspaceSubscription.ts';
import type { AuditContract } from '@credalent/audit';
import type { Db, Tx } from '@credalent/db/client';
import { sql } from 'drizzle-orm';
import type { Handler } from '@credalent/db/consumer';
import type { EventDefinition } from '@credalent/db/outbox';
import { uuidv7 } from '@credalent/db/uuidv7';
import { withCandidateAccount, withWorkspace } from '@credalent/db/with-workspace';
import { gulfDay } from '@credalent/i18n/gulf-day';
import { billingUseCases } from './application/entitlements.ts';
import { plusPaymentUseCases, type PaymentGateway } from './application/plusPayments.ts';
import { entitlementUseCases, type EntitlementPorts } from './application/workspaceEntitlements.ts';
import { featureUseCases } from './application/features.ts';
import type {
  BillingContract,
  FeatureMasterContract,
  Invoices,
  PlanContract,
  PlusPayments,
  SubscriptionConsole,
  SubscriptionReader,
  SalesReads,
  UsageContract,
  VatMasterContract,
  FeatureKey,
  WorkspaceEntitlementsContract,
} from './contracts/index.ts';
import { draftMonthAsSystem, invoiceUseCases, type InvoicePorts } from './application/invoices.ts';
import { planUseCases } from './application/plans.ts';
import { subscriptionReadUseCases, subscriptionUseCases, type Ports } from './application/subscriptions.ts';
import { usageUseCases, type UsagePorts } from './application/usage.ts';
import { vatUseCases } from './application/vat.ts';
import { insertExamplePlusMembers } from './infrastructure/exampleSeed.ts';
import { featureStore, listFeatures } from './infrastructure/featureStore.ts';
import { invoiceStore } from './infrastructure/invoiceStore.ts';
import { findDefaultPlan, findPlan, planStore } from './infrastructure/planStore.ts';
import { plusPaymentStore } from './infrastructure/plusPaymentStore.ts';
import { subscriptionStore } from './infrastructure/repository.ts';
import { inbox } from './infrastructure/schema.ts';
import {
  complimentaryStore,
  countWorkspacesByFeature,
  countWorkspacesByPlan,
  findSubscriptionExtras,
  readCompanySales,
  readDeletedSubscriptions,
  readPlusSales,
  workspaceSubscriptionStore,
} from './infrastructure/subscriptionStore.ts';
import { usageStore } from './infrastructure/usageStore.ts';
import { vatStore } from './infrastructure/vatStore.ts';

export { stripeGateway } from './infrastructure/stripeGateway.ts';

/** The business seed's Plus members (AIV-P2-225), marked `example`, in batches. Used by `tools/seed` only. */
export async function seedExamplePlusMembers(db: Db, members: Parameters<typeof insertExamplePlusMembers>[1]) {
  for (let from = 0; from < members.length; from += 500)
    await db.transaction((tx) => insertExamplePlusMembers(tx, members.slice(from, from + 500)));
}

/** `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one. */
export function createBilling(db: Db, now: () => Date = () => new Date()): BillingContract {
  return billingUseCases({
    inAccount: (accountId, work) => withCandidateAccount(db, accountId, (tx) => work(subscriptionStore(tx))),
    now,
  });
}

/**
 * Paying for Plus (AIV-P4-004, AIV-P4-005). `stripeGateway` is the real `gateway`; tests pass their own.
 * `paymentFailed` queues the email that asks for another card, in the event's transaction.
 */
export function createPlusPayments(
  db: Db,
  audit: Pick<AuditContract, 'recordPlatform'>,
  gateway: PaymentGateway,
  paymentFailed: (tx: Tx, candidateAccountId: string) => Promise<void>,
  now: () => Date = () => new Date(),
): PlusPayments {
  return plusPaymentUseCases({
    gateway,
    inAccount: (accountId, work) =>
      withCandidateAccount(db, accountId, (tx) => work(plusPaymentStore(tx, audit, paymentFailed))),
    newId: () => uuidv7(),
    now,
  });
}

/** The feature master on the app's pool: a platform table, not workspace-owned, so no workspace scope. */
export function createFeatureMaster(db: Db, audit: Pick<AuditContract, 'recordPlatform'>): FeatureMasterContract {
  return featureUseCases({ inTransaction: (work) => db.transaction((tx) => work(featureStore(tx, audit))) });
}

/** Plans on the app's pool: a platform table, not workspace-owned, so no workspace scope. */
export function createPlans(
  db: Db,
  audit: Pick<AuditContract, 'recordPlatform'>,
  now: () => Date = () => new Date(),
): PlanContract {
  return planUseCases({
    now,
    inTransaction: (work) => db.transaction((tx) => work(planStore(tx, audit))),
    newId: () => uuidv7(),
  });
}

/** Countries and VAT on the app's pool: platform data, so no workspace scope. `now` is the injected clock. */
export function createVatMaster(
  db: Db,
  audit: Pick<AuditContract, 'recordPlatform'>,
  now: () => Date = () => new Date(),
): VatMasterContract {
  return vatUseCases({ inTransaction: (work) => db.transaction((tx) => work(vatStore(tx, audit))), now });
}

/**
 * Workspace subscriptions and complimentary Plus (AIV-P5-028), for the operator console. A workspace subscription is a
 * platform table (no workspace scope); a complimentary Plus writes the candidate's own row inside that account's scope.
 * `now` is the injected clock.
 */
export function createSubscriptions(
  db: Db,
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>,
  app: Pick<Ports, 'workspaceExists' | 'accountExists' | 'seatsInUse' | 'onSubscribed' | 'restoreTrial'>,
  now: () => Date = () => new Date(),
): SubscriptionConsole {
  return subscriptionUseCases({
    inTransaction: (workspaceId, work) =>
      withWorkspace(db, workspaceId, (tx) => work(workspaceSubscriptionStore(tx, audit, workspaceId))),
    inAccount: (accountId, work) => withCandidateAccount(db, accountId, (tx) => work(complimentaryStore(tx, audit))),
    countByPlan: (today) => db.transaction((tx) => countWorkspacesByPlan(tx, today)),
    countByFeature: (at) => db.transaction((tx) => countWorkspacesByFeature(tx, at)),
    listDeleted: () => db.transaction(readDeletedSubscriptions),
    ...app,
    newId: () => uuidv7(),
    now,
  });
}

/** What every customer pays and since when (AIV-P2-222), for the operator console only. Platform data, so no scope. */
export function createSalesReads(db: Pick<Db, 'transaction'>): SalesReads {
  return { companies: () => db.transaction(readCompanySales), plusMembers: () => db.transaction(readPlusSales) };
}

/**
 * Invoices and credit notes (AIV-P5-046 to 051, 069), for the operator console and the worker's monthly run. `app` draws
 * the PDF and queues or takes back the email in the action's own transaction. `now` is the injected clock.
 */
export function createInvoices(
  db: Db,
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>,
  app: Pick<InvoicePorts, 'render' | 'queueEmail' | 'cancelEmail'>,
  now: () => Date = () => new Date(),
): Invoices {
  return invoiceUseCases({
    inWorkspace: (workspaceId, work) =>
      withWorkspace(db, workspaceId, (tx) => work(invoiceStore(tx, audit, workspaceId))),
    ...app,
    newId: () => uuidv7(),
    now,
  });
}

/**
 * The worker's monthly run (AIV-P5-047): each workspace in its own transaction, under its row-level security, drafts the
 * month in progress when it has none. Drafts only: a person sends each. One that fails is counted, and tried again on
 * the next pass; `onFailed` gets the workspace's opaque id and the refusal's code, never a customer.
 */
export function createInvoiceRun({
  pilot,
  db,
  audit,
  workspaceIds,
  onFailed,
  now,
}: {
  /** The recruiter pilot has no invoices: on, the run makes none. */
  pilot: boolean;
  db: Db;
  audit: Pick<AuditContract, 'record' | 'recordPlatform'>;
  workspaceIds: () => Promise<string[]>;
  onFailed: (workspaceId: string, code: string) => void;
  now: () => Date;
}): () => Promise<{ drafted: number; failed: number }> {
  return async () => {
    const swept = { drafted: 0, failed: 0 };
    if (pilot) return swept;
    for (const id of await workspaceIds())
      try {
        const made = await withWorkspace(db, id, (tx) =>
          draftMonthAsSystem(invoiceStore(tx, audit, id), { newId: () => uuidv7(), now }),
        );
        if (made) swept.drafted += 1;
      } catch (error) {
        swept.failed += 1;
        const known = error instanceof InvoiceError || error instanceof SubscriptionError || error instanceof VatError;
        onFailed(id, known ? error.code : error instanceof Error ? error.name : 'unknown');
      }
    return swept;
  };
}

/** A workspace's add-ons and live overrides, keyed on the request context's workspace id (ADR-012 point 6, #1356). */
export function createSubscriptionReader(db: Db, now: () => Date = () => new Date()): SubscriptionReader {
  return subscriptionReadUseCases({
    find: (workspaceId, today) => db.transaction((tx) => findSubscriptionExtras(tx, workspaceId, today)),
    now,
  });
}

/**
 * Holds one workspace's counted limit (members, live jobs) to the end of `tx`, so two calls adding one at once cannot
 * both count below it (AIV-P5-070). A transaction-scoped advisory lock.
 */
export async function claimLimit(tx: Tx, workspaceId: string, key: FeatureKey): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`billing.limit:${workspaceId}:${key}`}, 0))`);
}

/**
 * The entitlement check (AIV-P5-042, ADR-023). `pilot` is the composition root's `PILOT_MODE` (the module cannot read
 * an app's environment); on, nothing is read and every key is granted. `memo` wraps the read so one request works it
 * out once: the web app passes React's `cache`. Without it every call reads. Plans and subscriptions are platform data
 * (ADR-012 point 6), so there is no workspace scope: the subscription read filters on the id.
 */
export function createEntitlements(
  db: Db,
  {
    pilot,
    now = () => new Date(),
    memo,
  }: { pilot: boolean; now?: () => Date; memo?: NonNullable<EntitlementPorts['memo']> },
): WorkspaceEntitlementsContract {
  return entitlementUseCases({
    pilot,
    now,
    ...(memo && { memo }),
    inTransaction: (work) => db.transaction((tx) => work(entitlementStore(tx, now))),
  });
}

const entitlementStore = (tx: Tx, now: () => Date) => ({
  // The plan and members in force on the clock's Gulf day, so a plan change applies from its day (AIV-P5-057).
  subscription: (workspaceId: string) => findSubscriptionExtras(tx, workspaceId, gulfDay(now())),
  plan: (id: string) => findPlan(tx, id),
  defaultPlan: () => findDefaultPlan(tx),
  master: () => listFeatures(tx),
});

/**
 * `timeZoneOf` is the workspaces module's setting, read by the composition root (this module cannot import it);
 * `pilot` is its `PILOT_MODE`: counting goes on, and no unit is overage.
 */
export type MeterConfig = { pilot: boolean; timeZoneOf: UsagePorts['timeZoneOf']; now?: () => Date };

const usage = ({ pilot, timeZoneOf, now = () => new Date() }: MeterConfig) =>
  usageUseCases({
    storeFor: usageStore,
    timeZoneOf,
    entitlementOf: async (tx, workspaceId, key) => {
      const read = entitlementUseCases({ pilot, now, inTransaction: (work) => work(entitlementStore(tx, now)) });
      return (await read.entitlementsFor(workspaceId))[key];
    },
    now,
  });

/** What the meters have counted, for a caller of `check` (AIV-P5-045). Reads in the workspace's scope. */
export function createUsage(db: Db, config: MeterConfig): UsageContract {
  const meters = usage(config);
  return {
    usedThisMonth: (workspaceId, key) =>
      withWorkspace(db, workspaceId, async (tx) => (await meters.usageNow(tx, workspaceId, key)).used),
    counted: (workspaceId, key, itemId) =>
      withWorkspace(db, workspaceId, (tx) => meters.counted(tx, workspaceId, key, itemId)),
    usageIn: (workspaceId, key, month) =>
      withWorkspace(db, workspaceId, (tx) => meters.usageIn(tx, workspaceId, key, month)),
  };
}

/** What the meter reads of a finished check: the application checked, and whether it was its first. */
type MeteredRun = { applicationId?: string | undefined; firstCheck?: boolean | undefined };

/**
 * The worker's meter of evidence checks: one per application (one applicant on one job), counted once ever, the first
 * time its evidence is checked (owner, 23 Dec 2026; README, "Meters"). A later run on the same application counts
 * nothing (`firstCheck` false, or counted already), one checked before the meter existed included; an event without
 * `firstCheck` (an older worker's) counts as a first. An event with no application (a match run's candidate) is not counted. `event` is the evidence module's
 * `EvidenceMapped.v1`, passed by the composition root. It is a handler of its own, so its failure is retried and rolls
 * back no other handler's work.
 * shortcut: it shares that event's queue, so a meter that keeps failing holds a consumer slot for each back-off; give
 * meters their own queue (a second send by the relay) if that ever slows assessment.
 */
export function createEvidenceCheckMeterHandler({
  event,
  ...config
}: MeterConfig & { event: EventDefinition<MeteredRun> }): Handler<MeteredRun> {
  const meters = usage(config);
  return {
    event,
    inbox,
    consumer: 'billing.meter.evidence-checks',
    handle: async (tx, { applicationId, firstCheck }, { workspaceId, occurredAt }) => {
      if (!applicationId || firstCheck === false) return;
      await meters.record(tx, {
        workspaceId,
        featureKey: 'evidence.checks',
        itemId: applicationId,
        at: new Date(occurredAt),
      });
    },
  };
}
