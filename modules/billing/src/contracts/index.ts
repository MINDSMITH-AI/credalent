// The only public surface of @credalent/billing (ADR-002): whether a candidate is on Free or Plus. Recruiter-side
// modules never import it, and assessment and ranking never read it (AGENTS.md 1.8).
import type { AddFeatureInput, EditFeatureInput } from '../application/features.ts';
import type { CreatePlanInput, PutOnSaleInput } from '../application/plans.ts';
import type { Feature } from '../domain/feature.ts';
import type { Plan } from '../domain/plan.ts';
import type { Entitlements } from '../domain/subscription.ts';

export type { Entitlements, PlusFeature } from '../domain/subscription.ts';
export { FEATURE_GROUPS, FEATURE_KEY, FEATURE_TYPES, FeatureError, MIN_REASON_LENGTH } from '../domain/feature.ts';
export type { Feature, FeatureErrorCode, FeatureFields, FeatureGroup, FeatureType } from '../domain/feature.ts';
export type { AddFeatureInput, EditFeatureInput } from '../application/features.ts';
export type { CreatePlanInput, PutOnSaleInput } from '../application/plans.ts';
export {
  CANDIDATE_PERIODS,
  checkPlan,
  CURRENCY,
  displayStatus,
  PLAN_AUDIENCES,
  PLAN_ELIGIBILITY,
  PLAN_PERIODS,
  PLAN_VAT,
  PLAN_VISIBILITY,
  PlanError,
  TRIAL_DAYS,
  WORKSPACE_PERIODS,
} from '../domain/plan.ts';
export { PLAN_ROW_FEATURES } from '../domain/plan.ts';
export type {
  FeatureValue,
  Limit,
  Money,
  Plan,
  PlanAudience,
  PlanErrorCode,
  PlanFeatureErrorCode,
  PlanFeatures,
  PlanFields,
  PlanPeriod,
} from '../domain/plan.ts';

export interface BillingContract {
  /**
   * The entitlements of `candidateAccountId`. `sessionAccountId` is the signed-in candidate's id from the server-side
   * session, never client input; null (a 403 for the caller) when the two differ, reading nothing.
   */
  getEntitlements(sessionAccountId: string, candidateAccountId: string): Promise<Entitlements | null>;
}

/**
 * The feature master (AIV-P5-039): the one list of what Credalent can do, for the operator console. Platform data, not
 * workspace-owned; callers check the platformOperator policy first. Plans and workspaces do not read it yet.
 */
export interface FeatureMasterContract {
  /** Every feature, grouped in the order of `FEATURE_GROUPS`, then in the order they were added. */
  list(): Promise<Feature[]>;
  /**
   * Adds a feature with the operator's reason, audited last in the platform log (`feature.added`) in the same
   * transaction. Throws `FeatureError` (`key_invalid`, `key_taken`, `label_required`, `group_invalid`, `type_invalid`,
   * `routes_required`, `reason_required`).
   */
  addFeature(input: AddFeatureInput): Promise<void>;
  /**
   * Changes a feature's label, group, type or routes, never its key (`feature.edited`, before and after). Throws
   * `FeatureError` (`not_found`, `unchanged`, `reason_required` and the field errors above).
   */
  editFeature(input: EditFeatureInput): Promise<void>;
}

/**
 * Plans (AIV-P5-027): what workspaces and candidates can buy, for the operator console. Platform data, not
 * workspace-owned; callers check the platformOperator policy first. Assessment and ranking never read it.
 */
export interface PlanContract {
  /** Every plan, workspace plans first, each audience in the order they were saved. */
  list(): Promise<Plan[]>;
  /**
   * Saves a draft that nobody can buy until it is put on sale, audited last (`plan.created`) in the same transaction.
   * Its features are checked against the feature master in that transaction. Returns the plan's id. Throws `PlanError`
   * (a `*_invalid` or `*_required` field code, or a `feature_*` code with the feature's `featureKey`).
   */
  createPlan(input: CreatePlanInput): Promise<string>;
  /**
   * Puts a draft on sale with the operator's reason (`plan.put_on_sale`, before and after). Throws `PlanError`
   * (`reason_required`, `not_found`, `not_a_draft`).
   */
  putOnSale(input: PutOnSaleInput): Promise<void>;
}
