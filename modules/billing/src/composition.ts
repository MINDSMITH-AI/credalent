// Builds the billing module for an app (ADR-002: only apps import this).
import type { Db } from '@credalent/db/client';
import { withCandidateAccount } from '@credalent/db/with-workspace';
import { billingUseCases } from './application/entitlements.ts';
import type { BillingContract } from './contracts/index.ts';
import { subscriptionStore } from './infrastructure/repository.ts';

/** `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one. */
export function createBilling(db: Db, now: () => Date = () => new Date()): BillingContract {
  return billingUseCases({
    inAccount: (accountId, work) => withCandidateAccount(db, accountId, (tx) => work(subscriptionStore(tx))),
    now,
  });
}
