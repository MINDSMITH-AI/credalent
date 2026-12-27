import {
  entitlementsAt,
  type Entitlements,
  type Subscription,
  type SubscriptionStatus,
} from '../domain/subscription.ts';

/** The store over one account-scoped transaction (row-level security is the second layer). */
export type SubscriptionStore = { get(candidateAccountId: string): Promise<Subscription | null> };

export type Ports = {
  inAccount<T>(candidateAccountId: string, work: (store: SubscriptionStore) => Promise<T>): Promise<T>;
  now(): Date;
};

/** The signed-in candidate's own subscription, for the pages where they pay for it. */
export type PlusPlan = {
  /** On Plus now, paid or complimentary. */
  plus: boolean;
  status: SubscriptionStatus | null;
  until: Date | null;
  /** Paid through Stripe; false for a complimentary Plus and before the first payment. */
  paid: boolean;
  /** Stripe holds something of the account: a customer, or a payment page that may still take a payment. */
  atStripe: boolean;
};

/** Null when the session's account is not the one asked about: nothing of another candidate's plan is read. */
export const billingUseCases = ({ inAccount, now }: Ports) => ({
  async getEntitlements(sessionAccountId: string, candidateAccountId: string): Promise<Entitlements | null> {
    if (sessionAccountId !== candidateAccountId) return null;
    return entitlementsAt(await inAccount(sessionAccountId, (store) => store.get(sessionAccountId)), now());
  },
  async plusPlan(sessionAccountId: string): Promise<PlusPlan> {
    const row = await inAccount(sessionAccountId, (store) => store.get(sessionAccountId));
    return {
      plus: entitlementsAt(row, now()).plan === 'plus',
      status: row?.status ?? null,
      until: row?.currentPeriodEnd ?? null,
      paid: Boolean(row?.stripeSubscriptionId),
      atStripe: Boolean(row?.checkoutId ?? row?.stripeCustomerId),
    };
  },
});
