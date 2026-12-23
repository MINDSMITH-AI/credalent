import type { NewEntry, NewPlatformEntry } from '@credalent/audit';
import type { Feature } from '../domain/feature.ts';
import type { Plan } from '../domain/plan.ts';
import { entitlementsAt, type Subscription } from '../domain/subscription.ts';
import { liveOverrides, type Override, type OverrideValue } from '../domain/subscriptionExtras.ts';
import type { VatTreatment } from '../domain/vat.ts';
import {
  checkComplimentary,
  checkWorkspaceSubscription,
  plusEndsAt,
  SubscriptionError,
  type ComplimentaryFields,
  type FirstInvoice,
  type WorkspaceSubscription,
  type WorkspaceSubscriptionFields,
} from '../domain/workspaceSubscription.ts';

/** Workspace subscriptions over one transaction, with the platform audit write in it. */
export type WorkspaceSubscriptionStore = {
  plan(id: string): Promise<Plan | null>;
  /** The feature master, locked for share so a feature's type cannot change while values are checked against it. */
  master(): Promise<Feature[]>;
  vatRules(): Promise<VatTreatment[]>;
  byRequestKey(requestKey: string): Promise<WorkspaceSubscription | null>;
  /** The workspace's subscription, if it has one: a preview never promises a creation that would be refused. */
  byWorkspace(workspaceId: string): Promise<WorkspaceSubscription | null>;
  /** False, inserting nothing, when the request key or the workspace already has a subscription. */
  insert(subscription: WorkspaceSubscription & { requestKey: string; createdAt: Date }): Promise<boolean>;
  insertExtras(subscriptionId: string, addOns: readonly string[], overrides: readonly Override[]): Promise<void>;
  /** The platform audit log, in this transaction (last statement before commit, AGENTS.md 3.6). */
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
  /** The workspace's own audit log, as the operator, in this transaction (ADR-023 point 8). */
  recordWorkspace(operatorId: string, entry: NewEntry): Promise<void>;
};

/** What one workspace's subscription holds, as stored: the read side of #1356. */
export type SubscriptionExtras = {
  planId: string;
  members: number;
  startsOn: string;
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
  /** Workspaces per plan id, for subscriptions started by `today` (a UTC day). Counts only, across workspaces, so in no workspace's transaction. */
  countByPlan(today: string): Promise<Record<string, number>>;
  /**
   * Whether the workspace exists, from the app's own metadata read (another module owns it, so no foreign key can say):
   * checked before any amount is made, so an id that is nobody's is refused rather than stored.
   */
  workspaceExists(workspaceId: string): Promise<boolean>;
  /** Whether a candidate account (an identity user) exists with this id; never reads a name or an email. */
  accountExists(accountId: string): Promise<boolean>;
  newId(): string;
  now(): Date;
};

/** An operator's change: the operator's id comes from the session and the key from the form, never an amount. */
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

const day = (at: Date) => at.toISOString().slice(0, 10);

export function subscriptionUseCases({
  inTransaction,
  inAccount,
  countByPlan,
  workspaceExists,
  accountExists,
  newId,
  now,
}: Ports) {
  /** Reads what the choice needs and computes the invoice from the plan: the one place an amount is made. */
  async function priced(store: WorkspaceSubscriptionStore, fields: WorkspaceSubscriptionFields) {
    if (!(await workspaceExists(fields.workspaceId))) throw new SubscriptionError('workspace_not_found');
    const plan = await store.plan(fields.planId);
    if (!plan) throw new SubscriptionError('plan_not_found');
    return checkWorkspaceSubscription(fields, plan, await store.vatRules(), day(now()), await store.master());
  }

  return {
    workspacesPerPlan: () => countByPlan(day(now())),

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
        if (!(await store.insert({ ...subscription, requestKey, createdAt: now() }))) {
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
      const checked = checkComplimentary(fields, day(now()));
      if (!(await accountExists(checked.accountId))) throw new SubscriptionError('account_not_found');
      await inAccount(checked.accountId, async (store) => {
        // Two grants for one account must not both read "not Plus" and both write: the second waits, then sees Plus.
        await store.lock(checked.accountId);
        // shortcut: a complimentary Plus never extends or replaces a Plus that is still on; ending or extending one
        // belongs with the subscriptions list (AIV-P5-017, #298).
        if (entitlementsAt(await store.get(checked.accountId), now()).plan === 'plus')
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
  find(workspaceId: string): Promise<SubscriptionExtras | null>;
  now(): Date;
}) {
  return {
    async extrasFor(workspaceId: string): Promise<SubscriptionExtras | null> {
      const stored = await find(workspaceId);
      return stored && { ...stored, overrides: liveOverrides(stored.overrides, now()) };
    },
  };
}
