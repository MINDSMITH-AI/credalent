import { entitlementsAt, type Entitlements, type Subscription } from '../domain/subscription.ts';

/** The store over one account-scoped transaction (row-level security is the second layer). */
export type SubscriptionStore = { get(candidateAccountId: string): Promise<Subscription | null> };

export type Ports = {
  inAccount<T>(candidateAccountId: string, work: (store: SubscriptionStore) => Promise<T>): Promise<T>;
  now(): Date;
};

// Ports only: Stripe checkout is AIV-P4-004 and its webhook events AIV-P4-005 (never logging a payload).
export type StartCheckout = (candidateAccountId: string) => Promise<{ url: string }>;
export type ApplyStripeEvent = (event: { id: string; type: string }) => Promise<void>;

/** Null when the session's account is not the one asked about: nothing of another candidate's plan is read. */
export const billingUseCases = ({ inAccount, now }: Ports) => ({
  async getEntitlements(sessionAccountId: string, candidateAccountId: string): Promise<Entitlements | null> {
    if (sessionAccountId !== candidateAccountId) return null;
    return entitlementsAt(await inAccount(sessionAccountId, (store) => store.get(sessionAccountId)), now());
  },
});
