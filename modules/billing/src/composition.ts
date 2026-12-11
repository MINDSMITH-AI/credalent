// Builds the billing module for an app (ADR-002: only apps import this).
import type { AuditContract } from '@credalent/audit';
import type { Db } from '@credalent/db/client';
import { uuidv7 } from '@credalent/db/uuidv7';
import { withCandidateAccount } from '@credalent/db/with-workspace';
import { billingUseCases } from './application/entitlements.ts';
import { featureUseCases } from './application/features.ts';
import type { BillingContract, FeatureMasterContract, PlanContract } from './contracts/index.ts';
import { planUseCases } from './application/plans.ts';
import { featureStore } from './infrastructure/featureStore.ts';
import { planStore } from './infrastructure/planStore.ts';
import { subscriptionStore } from './infrastructure/repository.ts';

/** `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one. */
export function createBilling(db: Db, now: () => Date = () => new Date()): BillingContract {
  return billingUseCases({
    inAccount: (accountId, work) => withCandidateAccount(db, accountId, (tx) => work(subscriptionStore(tx))),
    now,
  });
}

/** The feature master on the app's pool: a platform table, not workspace-owned, so no workspace scope. */
export function createFeatureMaster(db: Db, audit: Pick<AuditContract, 'recordPlatform'>): FeatureMasterContract {
  return featureUseCases({ inTransaction: (work) => db.transaction((tx) => work(featureStore(tx, audit))) });
}

/** Plans on the app's pool: a platform table, not workspace-owned, so no workspace scope. */
export function createPlans(db: Db, audit: Pick<AuditContract, 'recordPlatform'>): PlanContract {
  return planUseCases({
    inTransaction: (work) => db.transaction((tx) => work(planStore(tx, audit))),
    newId: () => uuidv7(),
  });
}
