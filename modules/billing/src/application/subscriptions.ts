import type { NewEntry, NewPlatformEntry } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { gulfDay } from '@credalent/i18n/gulf-day';
import type { Feature } from '../domain/feature.ts';
import type { Money, Plan } from '../domain/plan.ts';
import {
  addOnsHeld,
  appliedChanges,
  pendingChange,
  renewalAfter,
  termsOn,
  type Change,
  type ChangeWhen,
  CHANGE_WHEN,
  type Terms,
} from '../domain/subscriptionChange.ts';
import { entitlementsAt, type Subscription } from '../domain/subscription.ts';
import { liveOverrides, type Override, type OverrideValue } from '../domain/subscriptionExtras.ts';
import { givesLess, subscriptionRuns, workspaceEntitlements, type FeatureKey } from '../domain/entitlements.ts';
import { isIsoDay, type VatTreatment } from '../domain/vat.ts';
import {
  checkComplimentary,
  checkReason,
  checkWorkspaceSubscription,
  invoiceFor,
  plusEndsAt,
  SubscriptionError,
  type ComplimentaryFields,
  type FirstInvoice,
  vatOn,
  type SubscriptionPeriod,
  type WorkspaceSubscription,
  type WorkspaceSubscriptionFields,
} from '../domain/workspaceSubscription.ts';

/** Workspace subscriptions over one transaction, with the platform audit write in it. */
export type WorkspaceSubscriptionStore = {
  /** The transaction itself, for the app's `onSubscribed`. */
  tx: Tx;
  plan(id: string): Promise<Plan | null>;
  /** The feature master, locked for share so a feature's type cannot change while values are checked against it. */
  master(): Promise<Feature[]>;
  vatRules(): Promise<VatTreatment[]>;
  /** Where the workspace is billed: its billing details' country, the UAE until they name another. */
  country(): Promise<string>;
  byRequestKey(requestKey: string): Promise<WorkspaceSubscription | null>;
  /** The workspace's subscription, if it has one: a preview never promises a creation that would be refused. */
  byWorkspace(workspaceId: string): Promise<(WorkspaceSubscription & { trialEndedOn?: string | null }) | null>;
  /** False, inserting nothing, when the request key or the workspace already has a subscription. */
  insert(
    subscription: WorkspaceSubscription & { requestKey: string; createdAt: Date; trialEndedOn: string | null },
  ): Promise<boolean>;
  insertExtras(subscriptionId: string, addOns: readonly string[], overrides: readonly Override[]): Promise<void>;
  /** Held until commit, so two changes of one subscription run one after the other and each reads the other's. */
  lockChanges(subscriptionId: string): Promise<void>;
  addOnKeys(subscriptionId: string): Promise<string[]>;
  /** In the order they were recorded. */
  changes(subscriptionId: string): Promise<Change[]>;
  changeByRequestKey(requestKey: string): Promise<{ id: string } | null>;
  insertChange(
    change: Terms & {
      effectiveOn: string;
      id: string;
      requestKey: string;
      subscriptionId: string;
      vatVersionId: string;
      vatRateBp: number;
      createdAt: Date;
    },
  ): Promise<void>;
  /** The platform audit log, in this transaction (last statement before commit, AGENTS.md 3.6). */
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
  /** The workspace's own audit log, as the operator, in this transaction (ADR-023 point 8). */
  recordWorkspace(operatorId: string, entry: NewEntry): Promise<void>;
  /** The plan an operator marked default, read once a subscription has ended; null while none is marked. */
  defaultPlan(): Promise<Plan | null>;
  /** The terms, add-ons and overrides in force on `today`, as the entitlement check reads them. */
  extras(workspaceId: string, today: string): Promise<SubscriptionExtras | null>;
  /** Marks the subscription ended from `endsOn` (AIV-P5-079). */
  end(subscriptionId: string, endsOn: string): Promise<void>;
  /** Takes a planned end back: active again, with no end day. */
  resume(subscriptionId: string): Promise<void>;
  /** The invoice lock of this workspace, so no invoice is drafted or sent while a subscription is deleted. */
  lockInvoices(): Promise<void>;
  /** The subscription's invoices: drafts never numbered, and those holding a number (issued, paid or taken back). */
  invoiceCounts(subscriptionId: string): Promise<{ drafts: number; numbered: number }>;
  markDeleted(subscriptionId: string, deletion: { at: Date; by: string; reason: string }): Promise<void>;
  /** This workspace's soft-deleted subscription with this id. */
  deletedById(subscriptionId: string): Promise<{ planId: string; trialEndedOn: string | null } | null>;
  undelete(subscriptionId: string, trialEndedOn: string | null): Promise<void>;
};

/** One soft-deleted subscription, for the operator's "Deleted" list: opaque ids, a plan name, when and why. */
export type DeletedSubscription = {
  id: string;
  workspaceId: string;
  planName: string;
  deletedAt: string;
  deletedBy: string;
  reason: string;
};
/** What deleting a subscription would do. Its never-sent drafts are hidden with it. */
export type DeleteSubscriptionPreview = {
  subscriptionId: string;
  planName: string;
  draftInvoices: number;
  /** The plan read at once; null while none is marked default, and then nothing locks. */
  defaultPlanName: string | null;
  /** The trial's last day, when it still runs and comes back; null otherwise. */
  trialEndsOn: string | null;
  locks: EndSubscriptionPreview['locks'];
};
export type SubscriptionRef = { workspaceId: string; subscriptionId: string };
export type SubscriptionRemovalInput = SubscriptionRef & { operatorId: string; reason: string };
export type CancelEndInput = { operatorId: string; reason: string; workspaceId: string; endsOn: string };

/** What one workspace's subscription holds, as stored: the read side of #1356. */
export type SubscriptionExtras = {
  planId: string;
  members: number;
  startsOn: string;
  /** The first Gulf day it no longer counts; null while no end is recorded (AIV-P5-079). */
  endsOn: string | null;
  addOns: string[];
  overrides: Override[];
};

/** A candidate's subscription over one account-scoped transaction (row-level security is the second layer). */
export type ComplimentaryStore = {
  /** Holds a lock on the account until the transaction ends, so two grants for it run one after the other. */
  lock(candidateAccountId: string): Promise<void>;
  get(candidateAccountId: string): Promise<Subscription | null>;
  /** Plus until `endsAt`, with no payment behind it: the same row a paid subscription would replace. */
  grantPlusUntil(candidateAccountId: string, endsAt: Date, now: Date): Promise<void>;
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};

export type Ports = {
  /** One transaction scoped to the workspace, so its own audit log can be written in it. */
  inTransaction<T>(workspaceId: string, work: (store: WorkspaceSubscriptionStore) => Promise<T>): Promise<T>;
  inAccount<T>(candidateAccountId: string, work: (store: ComplimentaryStore) => Promise<T>): Promise<T>;
  /** Workspaces per plan id, for subscriptions started by `today` (a Gulf day). Counts only, across workspaces, so in no workspace's transaction. */
  countByPlan(today: string): Promise<Record<string, number>>;
  /** Workspaces that have each feature at `now`, by feature key, among running subscriptions. Counts only, as `countByPlan`. */
  countByFeature(now: Date): Promise<Record<string, number>>;
  /**
   * Whether the workspace exists, from the app's own metadata read (another module owns it, so no foreign key can say):
   * checked before any amount is made, so an id that is nobody's is refused rather than stored.
   */
  workspaceExists(workspaceId: string): Promise<boolean>;
  /** Whether a candidate account (an identity user) exists with this id; never reads a name or an email. */
  accountExists(accountId: string): Promise<boolean>;
  /** The members using a seat today, from the app's own metadata read (the workspaces module owns them). */
  seatsInUse(workspaceId: string): Promise<number>;
  /**
   * Runs in the subscription's transaction: subscribing ends the workspace's trial (AIV-P5-057). Returns the trial's
   * last day it cleared, if any.
   */
  onSubscribed(tx: Tx, workspaceId: string): Promise<string | null | void>;
  /** Gives back the trial that subscribing cleared, when a subscription made by mistake is deleted (AIV-P2-240). */
  restoreTrial?(tx: Tx, workspaceId: string, endsOn: string): Promise<void>;
  /** Every soft-deleted subscription, newest first, across workspaces (platform data, so no scope). */
  listDeleted(): Promise<DeletedSubscription[]>;
  newId(): string;
  now(): Date;
};

/** An operator's change: the operator's id comes from the session and the key from the form, never an amount. */
export type PlanChangeFields = { workspaceId: string; planId: string; members: number; when: ChangeWhen };
/** `basedOn` is the preview's: the number of changes it was made from. A change since then refuses the confirm. */
export type ChangePlanInput = {
  operatorId: string;
  requestKey: string;
  basedOn: number;
  /** The preview's start day: a confirm that would now start on another day is refused. */
  effectiveOn: string;
  reason: string;
  fields: PlanChangeFields;
};
/**
 * "Give more places" (AIV-P2-205, ADR-029 point 6): more members on the plan the workspace has, from today. It names no
 * plan, price or day: the server reads them. `basedOn` is the preview's, as for a change of plan.
 */
export type GivePlacesInput = {
  operatorId: string;
  requestKey: string;
  basedOn: number;
  reason: string;
  workspaceId: string;
  members: number;
};
/** `endsOn` is a Gulf day, `YYYY-MM-DD`: the first day the workspace reads the default plan. */
export type EndSubscriptionFields = { workspaceId: string; endsOn: string };
export type EndSubscriptionInput = { operatorId: string; reason: string; fields: EndSubscriptionFields };
/** What ending would do. Only new actions lock: nothing the workspace already has is removed (ADR-023 point 6). */
export type EndSubscriptionPreview = {
  planName: string;
  endsOn: string;
  /** The plan read from that day; null while no plan is marked default, and then nothing locks (point 9). */
  defaultPlanName: string | null;
  /** By feature, what the workspace will have from that day where it is less than today: off, or the lower number. */
  locks: {
    key: string;
    label: string;
    to: 'off' | number;
    /** Use above the number was sold and will now wait. */ waits?: true;
  }[];
};
/** A workspace's subscription as the console shows it today. */
export type SubscriptionOverview = {
  id: string;
  planId: string;
  planName: string;
  members: number;
  period: SubscriptionPeriod;
  renewsOn: string;
  /** The first Gulf day the workspace reads the default plan, once an operator has ended it; null before. */
  endsOn: string | null;
  /** A change recorded but not started yet. */
  pending: { planName: string; members: number; effectiveOn: string } | null;
  basedOn: number;
};
/** What a change would do, computed on the server. Every amount is before VAT. */
export type PlanChangePreview = {
  /** Today's plan and seats. */
  from: { planName: string; members: number };
  to: { planName: string; members: number };
  /** The change still to come that this one replaces; `cancels` when this one is a return to today's terms. */
  replaces: { planName: string; members: number; effectiveOn: string; cancels: boolean } | null;
  effectiveOn: string;
  renewsOn: string;
  /** The next renewal's invoice without this change (a pending one included), and with it. */
  currentNext: Money;
  next: Money;
  /** Add-ons held today that end with this change, by label. */
  endedAddOns: string[];
  basedOn: number;
};
export type CreateWorkspaceSubscriptionInput = {
  operatorId: string;
  requestKey: string;
  fields: WorkspaceSubscriptionFields;
};
export type GrantComplimentaryPlusInput = { operatorId: string; fields: ComplimentaryFields };

const valueText = (value: OverrideValue) => (value.kind === 'number' ? value.value : value.kind);
/** Add-ons and overrides as one audit value each: keys, numbers and days only. Absent when there are none. */
const extrasValues = (addOns: readonly string[], overrides: readonly Override[]) => ({
  ...(addOns.length > 0 && { subscriptionAddons: addOns.join(', ') }),
  ...(overrides.length > 0 && {
    subscriptionOverrides: overrides.map((o) => `${o.featureKey}=${valueText(o.value)} to ${o.endsOn}`).join(', '),
  }),
});

/** By feature, what is lost going from `before` to `after`: off, or the lower number. */
const locksBetween = (
  master: readonly Feature[],
  before: ReturnType<typeof workspaceEntitlements>,
  after: ReturnType<typeof workspaceEntitlements>,
): EndSubscriptionPreview['locks'] =>
  master.flatMap(({ key, label }) => {
    const [was, will] = [before[key as FeatureKey], after[key as FeatureKey]];
    if (!givesLess(was, will)) return [];
    const to = 'value' in will && will.value !== 'unlimited' ? will.value : ('off' as const);
    // The number may be no lower: what is lost is that use above it was sold, so it never waited (AIV-P5-081).
    const waits = 'overage' in was && !!was.overage && to !== 'off';
    return [{ key, label, to, ...(waits && { waits }) }];
  });

/** The subscription with its changes and the plans they name; `no_subscription` without one. */
async function loadTerms(store: WorkspaceSubscriptionStore, workspaceId: string) {
  const subscription = await store.byWorkspace(workspaceId);
  if (!subscription) throw new SubscriptionError('no_subscription');
  const changes = await store.changes(subscription.id);
  const planOf = async (id: string): Promise<Plan> => {
    const plan = await store.plan(id);
    if (!plan) throw new SubscriptionError('plan_not_found');
    return plan;
  };
  return { subscription, changes, planOf };
}

/** One renewal's invoice for `terms`: the plan's price, its extra members and the add-ons it still offers. */
export async function renewalInvoice(
  store: Pick<WorkspaceSubscriptionStore, 'master' | 'vatRules' | 'country'>,
  plan: Plan,
  { members }: Terms,
  period: SubscriptionPeriod,
  addOnKeys: readonly string[],
  on: string,
  /** An invoice has the VAT of the day it is issued, not of its month's first day (ADR-032). */
  vatDay = on,
) {
  const master = await store.master();
  const offered = addOnKeys.flatMap((key) => {
    const value = plan.features[key];
    return value?.kind === 'addon'
      ? [{ key, label: master.find((f) => f.key === key)?.label ?? key, price: value.price }]
      : [];
  });
  const vat = vatOn(await store.vatRules(), await store.country(), vatDay);
  return { vat, invoice: invoiceFor(plan, { members, period }, offered, vat, on), master };
}

const termValues = ({ planId, members }: Terms) => ({ subscriptionPlanId: planId, subscriptionMembers: members });

export function subscriptionUseCases({
  inTransaction,
  inAccount,
  countByPlan,
  countByFeature,
  workspaceExists,
  accountExists,
  seatsInUse,
  onSubscribed,
  restoreTrial,
  listDeleted,
  newId,
  now,
}: Ports) {
  /** Reads what the choice needs and computes the invoice from the plan: the one place an amount is made. */
  async function priced(store: WorkspaceSubscriptionStore, fields: WorkspaceSubscriptionFields) {
    if (!(await workspaceExists(fields.workspaceId))) throw new SubscriptionError('workspace_not_found');
    const plan = await store.plan(fields.planId);
    if (!plan) throw new SubscriptionError('plan_not_found');
    return checkWorkspaceSubscription(
      fields,
      plan,
      await store.vatRules(),
      gulfDay(now()),
      await store.master(),
      await store.country(),
    );
  }

  /** Everything a change needs: the one place its amounts and its day are made, for the preview and the confirm. */
  async function changeOf(store: WorkspaceSubscriptionStore, fields: PlanChangeFields, seats: number) {
    const { subscription, changes, planOf } = await loadTerms(store, fields.workspaceId);
    // An end is recorded: its terms no longer change (until the end is taken back).
    if (subscription.endsOn) throw new SubscriptionError('already_ended');
    const today = gulfDay(now());
    const renewsOn = renewalAfter(subscription.startsOn, subscription.period, today);
    if (!(CHANGE_WHEN as readonly string[]).includes(fields.when)) throw new SubscriptionError('starts_on_invalid');
    const startedOn = subscription.startsOn > today ? subscription.startsOn : today;
    const effectiveOn = fields.when === 'renewal' ? renewsOn : startedOn;
    const plan = await planOf(fields.planId);
    // SAFETY: only a plan on sale can be moved to. The one the workspace already has may be deleted since (AIV-P2-240):
    // its places can still change.
    const staying = plan.id === termsOn(subscription, changes, today).planId;
    if (plan.audience !== 'workspace' || (!staying && (plan.status !== 'on_sale' || plan.deleted)))
      throw new SubscriptionError('plan_not_on_sale');
    // SAFETY: the seat floor. No member is ever removed by a change of seats.
    if (fields.members < seats) throw new SubscriptionError('seats_in_use', undefined, seats);
    const target = { planId: fields.planId, members: fields.members };
    const sameAs = (terms: Terms) => terms.planId === target.planId && terms.members === target.members;
    const onDay = termsOn(subscription, changes, effectiveOn);
    const pending = pendingChange(subscription, changes, today);
    // Nothing to record: it is already so, or it is the change already waiting for that day.
    if (pending ? sameAs(pending) && pending.effectiveOn === effectiveOn : sameAs(onDay))
      throw new SubscriptionError('unchanged');

    const withThis = [...changes, { ...target, effectiveOn, recordedOn: today }];
    const addOns = await store.addOnKeys(subscription.id);
    const offering = new Map<string, Plan>();
    for (const { planId } of appliedChanges(withThis, renewsOn).concat(appliedChanges(changes, renewsOn)))
      offering.set(planId, await planOf(planId));
    const offers = (planId: string, key: string) => offering.get(planId)?.features[key]?.kind === 'addon';
    const renewal = async (history: readonly Change[]) => {
      const terms = termsOn(subscription, history, renewsOn);
      const planThen = await planOf(terms.planId);
      const held = addOnsHeld(addOns, history, renewsOn, offers);
      return renewalInvoice(store, planThen, terms, subscription.period, held, renewsOn);
    };
    const without = await renewal(changes);
    const after = await renewal(withThis);
    const current = termsOn(subscription, changes, today);
    const currentPlan = await planOf(current.planId);
    const master = await store.master();
    const endedAddOns = addOnsHeld(addOns, changes, today, offers)
      .filter((key) => !after.invoice.addOns.some((kept) => kept.key === key))
      .map((key) => master.find((feature) => feature.key === key)?.label ?? key);
    const preview: PlanChangePreview = {
      from: { planName: currentPlan.name, members: current.members },
      to: { planName: plan.name, members: target.members },
      replaces: pending && {
        planName: (await planOf(pending.planId)).name,
        members: pending.members,
        effectiveOn: pending.effectiveOn,
        cancels: sameAs(current),
      },
      effectiveOn,
      renewsOn,
      currentNext: without.invoice.net,
      next: after.invoice.net,
      endedAddOns,
      basedOn: changes.length,
    };
    const vat = vatOn(await store.vatRules(), await store.country(), effectiveOn);
    return { subscription, onDay, target, preview, vat, after };
  }

  /**
   * SAFETY: "Give more places" as a change of plan's fields (AIV-P2-205): today's plan, from today, and only more
   * members than today. Refused while another change waits, which this one would replace (`change_pending`).
   */
  async function morePlaces(store: WorkspaceSubscriptionStore, workspaceId: string, members: number) {
    const { subscription, changes } = await loadTerms(store, workspaceId);
    const today = gulfDay(now());
    if (pendingChange(subscription, changes, today)) throw new SubscriptionError('change_pending');
    const current = termsOn(subscription, changes, today);
    if (!(members > current.members)) throw new SubscriptionError('places_not_more');
    return { workspaceId, planId: current.planId, members, when: 'now' } as const;
  }

  /** A change that can be recorded now: not out of date against the preview's `basedOn`, with a VAT rule in force. */
  async function recordable(
    store: WorkspaceSubscriptionStore,
    fields: PlanChangeFields,
    seats: number,
    basedOn: number,
  ) {
    const change = await changeOf(store, fields, seats);
    // A change since the preview would apply something other than what was shown.
    if (change.preview.basedOn !== basedOn) throw new SubscriptionError('changed');
    return { ...change, vat: { ...change.vat, rateBp: change.vat.rateBp ?? 0 } };
  }

  /**
   * Records a change inside the subscription's lock, once per `requestKey`: `fieldsOf` reads what to record there,
   * `alongside` runs in the same transaction after the change and before its audit entries, which are last.
   */
  async function record(
    { operatorId, requestKey, basedOn, reason }: Omit<ChangePlanInput, 'fields' | 'effectiveOn'>,
    workspaceId: string,
    fieldsOf: (store: WorkspaceSubscriptionStore) => Promise<PlanChangeFields> | PlanChangeFields,
    effectiveOn?: string,
    alongside?: (tx: Tx) => Promise<void>,
  ): Promise<void> {
    const note = checkReason(reason);
    // shortcut: the members are counted just before the transaction, not inside it (another module owns them); a
    // member added in between is the entitlement check's seat limit (AIV-P5-042, #1356).
    const seats = await seatsInUse(workspaceId);
    await inTransaction(workspaceId, async (store) => {
      const subscription = await store.byWorkspace(workspaceId);
      if (!subscription) throw new SubscriptionError('no_subscription');
      await store.lockChanges(subscription.id);
      if (await store.changeByRequestKey(requestKey)) return;
      const { onDay, target, preview, vat, after } = await recordable(store, await fieldsOf(store), seats, basedOn);
      if (effectiveOn !== undefined && preview.effectiveOn !== effectiveOn) throw new SubscriptionError('changed');
      await store.insertChange({
        id: newId(),
        requestKey,
        subscriptionId: subscription.id,
        ...target,
        effectiveOn: preview.effectiveOn,
        vatVersionId: vat.versionId,
        vatRateBp: vat.rateBp,
        createdAt: now(),
      });
      await alongside?.(store.tx);
      const entry = {
        action: 'workspace.plan_changed',
        subject: { type: 'workspace', id: workspaceId },
        note,
        before: termValues(onDay),
      } as const;
      const chosen = { ...termValues(target), subscriptionEffectiveOn: preview.effectiveOn };
      await store.recordPlatform({
        ...entry,
        actorId: operatorId,
        after: {
          ...chosen,
          subscriptionTotalMinor: after.invoice.total.amountMinor,
          subscriptionCurrency: after.invoice.total.currency,
        },
      });
      await store.recordWorkspace(operatorId, { ...entry, after: chosen });
    });
  }

  /** What ending on that day would do: the one place the day is checked, for the preview and the confirm. */
  async function endOf(store: WorkspaceSubscriptionStore, { workspaceId, endsOn }: EndSubscriptionFields) {
    const subscription = await store.byWorkspace(workspaceId);
    if (!subscription) throw new SubscriptionError('no_subscription');
    if (subscription.endsOn) throw new SubscriptionError('already_ended');
    if (!endsOn) throw new SubscriptionError('ends_on_required');
    // SAFETY: never in the past: an end takes effect by being read, so a past day would lock what already ran.
    if (!isIsoDay(endsOn) || endsOn < gulfDay(now())) throw new SubscriptionError('ends_on_invalid');
    // The terms on the last day the subscription counts (a change booked for the end day itself never applies), against
    // the default plan it reads from the end day.
    const at = new Date(`${endsOn}T00:00:00+04:00`);
    const lastDay = new Date(at.getTime() - 86_400_000);
    const held = await store.extras(workspaceId, gulfDay(lastDay));
    if (!held) throw new SubscriptionError('no_subscription');
    const plan = await store.plan(held.planId);
    if (!plan) throw new SubscriptionError('plan_not_found');
    const fallback = await store.defaultPlan();
    const master = await store.master();
    const locks = locksBetween(
      master,
      workspaceEntitlements({ master, plan, subscription: held, now: lastDay }),
      workspaceEntitlements({ master, plan: fallback, subscription: null, now: at }),
    );
    const preview: EndSubscriptionPreview = {
      planName: plan.name,
      endsOn,
      defaultPlanName: fallback?.name ?? null,
      locks,
    };
    return { subscription, planId: held.planId, preview };
  }

  /** What deleting would do, and its refusals: the one place, for the preview and the confirm. */
  async function deletionOf(store: WorkspaceSubscriptionStore, workspaceId: string) {
    const subscription = await store.byWorkspace(workspaceId);
    if (!subscription) throw new SubscriptionError('no_subscription');
    const counts = await store.invoiceCounts(subscription.id);
    // SAFETY: a numbered invoice was issued to a customer (or holds its place in the series): the subscription stays and
    // is ended instead (ADR-032 points 3 and 4).
    if (counts.numbered > 0) throw new SubscriptionError('invoiced');
    const today = gulfDay(now());
    const held = await store.extras(workspaceId, today);
    const plan = held && (await store.plan(held.planId));
    if (!held || !plan) throw new SubscriptionError('plan_not_found');
    const fallback = await store.defaultPlan();
    const master = await store.master();
    const trial = subscription.trialEndedOn;
    const preview: DeleteSubscriptionPreview = {
      subscriptionId: subscription.id,
      planName: plan.name,
      draftInvoices: counts.drafts,
      defaultPlanName: fallback?.name ?? null,
      trialEndsOn: restoreTrial && trial && trial >= today ? trial : null,
      // One that has not started, or has ended, gives nothing today, so nothing locks.
      locks: subscriptionRuns(held, now())
        ? locksBetween(
            master,
            workspaceEntitlements({ master, plan, subscription: held, now: now() }),
            workspaceEntitlements({ master, plan: fallback, subscription: null, now: now() }),
          )
        : [],
    };
    return { subscription, planId: held.planId, preview };
  }

  return {
    workspacesPerPlan: () => countByPlan(gulfDay(now())),
    workspacesPerFeature: () => countByFeature(now()),

    /** What ending the subscription on that day would do (AIV-P5-079). Writes nothing. */
    previewEndSubscription: (fields: EndSubscriptionFields): Promise<EndSubscriptionPreview> =>
      inTransaction(fields.workspaceId, async (store) => (await endOf(store, fields)).preview),

    /**
     * Ends the subscription from `endsOn` with the operator's reason (`subscription.ended` in the platform log, then in
     * the workspace's own, both last in the same transaction). Nothing runs on that day: the entitlement check reads the
     * default plan from it. Nothing is deleted, hidden or re-scored. Throws `SubscriptionError` (`no_subscription`,
     * `already_ended`, `ends_on_required`, `ends_on_invalid`, `reason_required`, `reason_has_contact`).
     */
    async endSubscription({ operatorId, reason, fields }: EndSubscriptionInput): Promise<void> {
      const note = checkReason(reason);
      await inTransaction(fields.workspaceId, async (store) => {
        const found = await store.byWorkspace(fields.workspaceId);
        if (!found) throw new SubscriptionError('no_subscription');
        // The same lock as a plan change: an end and a change of one subscription run one after the other.
        await store.lockChanges(found.id);
        const { subscription, planId } = await endOf(store, fields);
        await store.end(subscription.id, fields.endsOn);
        const entry = {
          action: 'subscription.ended',
          subject: { type: 'workspace', id: fields.workspaceId },
          note,
          after: { subscriptionPlanId: planId, subscriptionEndsOn: fields.endsOn },
        } as const;
        await store.recordPlatform({ ...entry, actorId: operatorId });
        await store.recordWorkspace(operatorId, entry);
      });
    },

    /** What deleting the workspace's subscription would do (AIV-P2-240). Writes nothing. */
    previewDeleteSubscription: (workspaceId: string): Promise<DeleteSubscriptionPreview> =>
      inTransaction(workspaceId, async (store) => (await deletionOf(store, workspaceId)).preview),

    /**
     * Soft delete of a subscription made by mistake (AIV-P2-240): it and its never-sent drafts leave every read, the
     * workspace reads the default plan at once, and its trial comes back if it still runs. Audited last in both logs.
     * `subscriptionId` is the one previewed. Throws `SubscriptionError` (`no_subscription`, `changed`, `invoiced`,
     * `reason_required`, `reason_has_contact`).
     */
    async deleteSubscription({ operatorId, reason, workspaceId, subscriptionId }: SubscriptionRemovalInput) {
      const note = checkReason(reason);
      await inTransaction(workspaceId, async (store) => {
        // Invoices first, then changes: a draft or a send in progress finishes, then is counted.
        await store.lockInvoices();
        await store.lockChanges(subscriptionId);
        const { subscription, planId, preview } = await deletionOf(store, workspaceId);
        if (subscription.id !== subscriptionId) throw new SubscriptionError('changed');
        await store.markDeleted(subscriptionId, { at: now(), by: operatorId, reason: note });
        if (preview.trialEndsOn) await restoreTrial?.(store.tx, workspaceId, preview.trialEndsOn);
        const entry = {
          action: 'subscription.deleted',
          subject: { type: 'workspace', id: workspaceId },
          note,
          after: { subscriptionPlanId: planId, ...(preview.trialEndsOn && { trialEndsOn: preview.trialEndsOn }) },
        } as const;
        await store.recordPlatform({ ...entry, actorId: operatorId });
        await store.recordWorkspace(operatorId, entry);
      });
    },

    /** Deleted subscriptions, newest first. */
    deletedSubscriptions: () => listDeleted(),

    /**
     * Brings a deleted subscription back, with its drafts; the trial ends again. Throws `SubscriptionError`
     * (`workspace_not_found`, `not_deleted`, `workspace_has_subscription`, `reason_required`, `reason_has_contact`).
     */
    async restoreSubscription({ operatorId, reason, workspaceId, subscriptionId }: SubscriptionRemovalInput) {
      const note = checkReason(reason);
      if (!(await workspaceExists(workspaceId))) throw new SubscriptionError('workspace_not_found');
      await inTransaction(workspaceId, async (store) => {
        await store.lockInvoices();
        await store.lockChanges(subscriptionId);
        const deleted = await store.deletedById(subscriptionId);
        if (!deleted) throw new SubscriptionError('not_deleted');
        // The partial unique index holds this too, against a subscription created at the same moment.
        if (await store.byWorkspace(workspaceId)) throw new SubscriptionError('workspace_has_subscription');
        // The day it clears now (one extended since the delete) is the one a later delete gives back.
        await store.undelete(subscriptionId, (await onSubscribed(store.tx, workspaceId)) ?? null);
        const entry = {
          action: 'subscription.restored',
          subject: { type: 'workspace', id: workspaceId },
          note,
          after: { subscriptionPlanId: deleted.planId },
        } as const;
        await store.recordPlatform({ ...entry, actorId: operatorId });
        await store.recordWorkspace(operatorId, entry);
      });
    },

    /**
     * Takes back an end that has not arrived (AIV-P2-240). `endsOn` is the day the operator saw. Throws
     * `SubscriptionError` (`no_subscription`, `no_planned_end`, `changed`, `end_arrived`, `reason_required`,
     * `reason_has_contact`).
     */
    async cancelSubscriptionEnd({ operatorId, reason, workspaceId, endsOn }: CancelEndInput) {
      const note = checkReason(reason);
      await inTransaction(workspaceId, async (store) => {
        const found = await store.byWorkspace(workspaceId);
        if (!found) throw new SubscriptionError('no_subscription');
        await store.lockChanges(found.id);
        const subscription = await store.byWorkspace(workspaceId);
        if (!subscription?.endsOn) throw new SubscriptionError('no_planned_end');
        if (subscription.endsOn !== endsOn) throw new SubscriptionError('changed');
        // SAFETY: from the end day the workspace has read the default plan: taking it back would rewrite what happened.
        if (subscription.endsOn <= gulfDay(now())) throw new SubscriptionError('end_arrived');
        await store.resume(subscription.id);
        const entry = {
          action: 'subscription.end_cancelled',
          subject: { type: 'workspace', id: workspaceId },
          note,
          after: { subscriptionPlanId: subscription.planId, subscriptionEndsOn: endsOn },
        } as const;
        await store.recordPlatform({ ...entry, actorId: operatorId });
        await store.recordWorkspace(operatorId, entry);
      });
    },

    /** The workspace's subscription as of today, or null without one. */
    subscriptionOf: (workspaceId: string): Promise<SubscriptionOverview | null> =>
      inTransaction(workspaceId, async (store) => {
        if (!(await store.byWorkspace(workspaceId))) return null;
        const { subscription, changes, planOf } = await loadTerms(store, workspaceId);
        const today = gulfDay(now());
        const endsOn = subscription.endsOn ?? null;
        // A change for the end day or later never applies: the subscription no longer counts then, so it is neither
        // shown as coming nor, once its day has passed, as the plan.
        const applying = endsOn ? changes.filter((change) => change.effectiveOn < endsOn) : changes;
        const terms = termsOn(subscription, applying, today);
        const pending = pendingChange(subscription, applying, today);
        return {
          id: subscription.id,
          planId: terms.planId,
          planName: (await planOf(terms.planId)).name,
          members: terms.members,
          period: subscription.period,
          renewsOn: renewalAfter(subscription.startsOn, subscription.period, today),
          endsOn,
          pending: pending && {
            planName: (await planOf(pending.planId)).name,
            members: pending.members,
            effectiveOn: pending.effectiveOn,
          },
          basedOn: changes.length,
        };
      }),

    /** What a change of plan or seats would do. Writes nothing. */
    async previewPlanChange(fields: PlanChangeFields): Promise<PlanChangePreview> {
      const seats = await seatsInUse(fields.workspaceId);
      return inTransaction(fields.workspaceId, async (store) => (await changeOf(store, fields, seats)).preview);
    },

    /**
     * Records a change of plan or seats with the operator's reason (`workspace.plan_changed` in the platform log, then in
     * the workspace's own, both last in the same transaction). No amount is ever an input. Confirming again with the same
     * `requestKey` writes nothing. Throws `SubscriptionError` (`no_subscription`, `plan_not_found`, `plan_not_on_sale`,
     * `seats_in_use`, `members_invalid`, `period_invalid`, `unchanged`, `changed`, `vat_missing`, `reason_required`,
     * `reason_has_contact`).
     */
    changePlan: (input: ChangePlanInput): Promise<void> =>
      record(input, input.fields.workspaceId, () => input.fields, input.effectiveOn),

    /** What giving the workspace `members` places would do (AIV-P2-205), as `previewPlanChange`. Writes nothing. */
    async previewPlaces(workspaceId: string, members: number): Promise<PlanChangePreview> {
      const seats = await seatsInUse(workspaceId);
      return inTransaction(
        workspaceId,
        async (store) => (await changeOf(store, await morePlaces(store, workspaceId, members), seats)).preview,
      );
    },

    /**
     * Whether `givePlaces` would go through now (AIV-P2-205), with every refusal it has: the reason's own, a stale
     * preview, no VAT rule. For asking a second person: only a change that would succeed becomes a request. Writes nothing.
     */
    async checkPlaces({ workspaceId, members, basedOn, reason }: Omit<GivePlacesInput, 'operatorId' | 'requestKey'>) {
      checkReason(reason);
      const seats = await seatsInUse(workspaceId);
      await inTransaction(workspaceId, async (store) => {
        await recordable(store, await morePlaces(store, workspaceId, members), seats, basedOn);
      });
    },

    /**
     * "Give more places" (AIV-P2-205): `changePlan` for more members on today's plan, from today, with the same prices,
     * VAT, request key and audit entries. `alongside` runs in the change's transaction before them. Throws
     * `SubscriptionError` as `changePlan`, and `places_not_more` or `change_pending`.
     */
    givePlaces: ({ workspaceId, members, ...input }: GivePlacesInput, alongside?: (tx: Tx) => Promise<void>) =>
      record(input, workspaceId, (store) => morePlaces(store, workspaceId, members), undefined, alongside),

    /** The first invoice the choice would make, for the preview. Writes nothing. */
    previewWorkspaceSubscription: (fields: WorkspaceSubscriptionFields): Promise<FirstInvoice> =>
      inTransaction(fields.workspaceId, async (store) => {
        const { invoice } = await priced(store, fields);
        if (await store.byWorkspace(fields.workspaceId)) throw new SubscriptionError('workspace_has_subscription');
        return invoice;
      }),

    /**
     * Starts a subscription with its add-ons and overrides (`subscription.created` in the platform log, then in the
     * workspace's own, both last in the same transaction). Confirming again with the same
     * `requestKey` returns the first one's id and writes nothing. Throws `SubscriptionError` (see
     * `checkWorkspaceSubscription`, `plan_not_found`, `workspace_has_subscription`).
     */
    createWorkspaceSubscription: ({ operatorId, requestKey, fields }: CreateWorkspaceSubscriptionInput) =>
      inTransaction(fields.workspaceId, async (store): Promise<{ id: string }> => {
        const first = await store.byRequestKey(requestKey);
        if (first) return { id: first.id };
        const { invoice, vat, addOns, overrides, reason } = await priced(store, fields);
        // Named one by one: nothing else a caller sends is stored.
        const { workspaceId, planId, members, period, startsOn, payment } = fields;
        const subscription = {
          workspaceId,
          planId,
          members,
          period,
          startsOn,
          payment,
          id: newId(),
          vatVersionId: vat.versionId,
          vatRateBp: invoice.vatRateBp,
        };
        // Before the insert: the row keeps the trial's day it cleared. A refused insert rolls this back.
        const trialEndedOn = (await onSubscribed(store.tx, workspaceId)) ?? null;
        if (!(await store.insert({ ...subscription, requestKey, createdAt: now(), trialEndedOn }))) {
          // A second confirm that raced the first: it holds the key, so it is the same request.
          const raced = await store.byRequestKey(requestKey);
          if (raced) return { id: raced.id };
          throw new SubscriptionError('workspace_has_subscription');
        }
        const keys = addOns.map((addOn) => addOn.key);
        await store.insertExtras(subscription.id, keys, overrides);
        const chosen = {
          subscriptionPlanId: planId,
          subscriptionMembers: members,
          subscriptionPeriod: period,
          ...extrasValues(keys, overrides),
        };
        const entry = {
          action: 'subscription.created',
          subject: { type: 'subscription', id: subscription.id },
          note: reason,
        } as const;
        await store.recordPlatform({
          ...entry,
          actorId: operatorId,
          after: {
            ...chosen,
            workspaceId,
            subscriptionStartsOn: startsOn,
            subscriptionPayment: payment,
            subscriptionVatBp: invoice.vatRateBp,
            subscriptionTotalMinor: invoice.total.amountMinor,
            subscriptionCurrency: invoice.total.currency,
          },
        });
        await store.recordWorkspace(operatorId, { ...entry, after: chosen });
        return { id: subscription.id };
      }),

    /**
     * Plus for a candidate account, free, through the last day `endsOn` (`subscription.complimentary_granted`, the reason as
     * note). The caller has checked that the account exists. Throws `SubscriptionError` (`account_invalid`,
     * `account_not_found`, `ends_on_required`, `ends_on_invalid`, `reason_required`, `reason_has_contact`,
     * `already_plus`).
     */
    async grantComplimentaryPlus({ operatorId, fields }: GrantComplimentaryPlusInput): Promise<void> {
      const checked = checkComplimentary(fields, gulfDay(now()));
      if (!(await accountExists(checked.accountId))) throw new SubscriptionError('account_not_found');
      await inAccount(checked.accountId, async (store) => {
        // Two grants for one account must not both read "not Plus" and both write: the second waits, then sees Plus.
        await store.lock(checked.accountId);
        // shortcut: a complimentary Plus never extends or replaces a Plus that is still on; ending or extending one
        // belongs with the subscriptions list (AIV-P5-017, #298).
        const held = await store.get(checked.accountId);
        // SAFETY: a renewal that failed is Free once its month is over, but Stripe still holds that subscription and tries
        // the card again: a grant over it would leave the candidate paying for a Plus nothing here knows.
        if (entitlementsAt(held, now()).plan === 'plus' || (held?.status === 'past_due' && held.stripeSubscriptionId))
          throw new SubscriptionError('already_plus');
        await store.grantPlusUntil(checked.accountId, plusEndsAt(checked.endsOn), now());
        await store.recordPlatform({
          actorId: operatorId,
          action: 'subscription.complimentary_granted',
          subject: { type: 'candidate_account', id: checked.accountId },
          note: checked.reason,
          after: { subscriptionEndsOn: checked.endsOn },
        });
      });
    },
  };
}

/** The read the entitlement check builds on (#1356): the add-ons, and only the overrides still on at the clock's time. */
export function subscriptionReadUseCases({
  find,
  now,
}: {
  /** The terms on `today` (a Gulf day). */
  find(workspaceId: string, today: string): Promise<SubscriptionExtras | null>;
  now(): Date;
}) {
  return {
    async extrasFor(workspaceId: string): Promise<SubscriptionExtras | null> {
      const stored = await find(workspaceId, gulfDay(now()));
      return stored && { ...stored, overrides: liveOverrides(stored.overrides, now()) };
    },
  };
}
