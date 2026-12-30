// The only public surface of @credalent/billing (ADR-002): whether a candidate is on Free or Plus. Recruiter-side
// modules never import it, and assessment and ranking never read it (AGENTS.md 1.8).
import type { Tx } from '@credalent/db/client';
import type { AddFeatureInput, EditFeatureInput } from '../application/features.ts';
import type {
  CreatePlanInput,
  DeletePlanInput,
  EditDraftPlanInput,
  PutOnSaleInput,
  SetDefaultPlanInput,
} from '../application/plans.ts';
import type {
  ChangePlanInput,
  GivePlacesInput,
  CancelEndInput,
  DeletedSubscription,
  DeleteSubscriptionPreview,
  SubscriptionRemovalInput,
  EndSubscriptionFields,
  EndSubscriptionInput,
  EndSubscriptionPreview,
  PlanChangeFields,
  PlanChangePreview,
  SubscriptionOverview,
  CreateWorkspaceSubscriptionInput,
  GrantComplimentaryPlusInput,
  SubscriptionExtras,
} from '../application/subscriptions.ts';
import type { PlusPlan } from '../application/entitlements.ts';
import type { plusPaymentUseCases } from '../application/plusPayments.ts';
import type { MonthUsage } from '../application/usage.ts';
import type { PlanInForce } from '../application/workspaceEntitlements.ts';
import type { invoiceUseCases } from '../application/invoices.ts';
import type { AddCountryInput, AddRateInput, RetireCountryInput } from '../application/vat.ts';
import type { MeteredFeature } from '../domain/meter.ts';
import type { EntitlementAnswer, FeatureKey, WorkspaceEntitlements } from '../domain/entitlements.ts';
import type { Feature } from '../domain/feature.ts';
import type { Plan } from '../domain/plan.ts';
import type { Entitlements } from '../domain/subscription.ts';
import type { CompanySales, PlusSales } from '../domain/sales.ts';
import type { VatCountry, VatRecord, VatTreatment } from '../domain/vat.ts';
import type { FirstInvoice, WorkspaceSubscriptionFields } from '../domain/workspaceSubscription.ts';

export type { Entitlements, PlusFeature } from '../domain/subscription.ts';
export { PLUS_FEATURES, PLUS_PRICE } from '../domain/subscription.ts';
export type { PlusPlan } from '../application/entitlements.ts';
export type { DeletePlanInput } from '../application/plans.ts';
export type {
  CancelEndInput,
  DeletedSubscription,
  DeleteSubscriptionPreview,
  SubscriptionRef,
  SubscriptionRemovalInput,
} from '../application/subscriptions.ts';
export { InvalidSignature } from '../application/plusPayments.ts';
export type { CheckoutStart, PaymentGateway, StripeEventOutcome } from '../application/plusPayments.ts';
export type { StripeSubscription } from '../domain/subscription.ts';
export { PlanChangedV1 } from '../domain/events.ts';
export type { MonthUsage } from '../application/usage.ts';
export type { PlanInForce } from '../application/workspaceEntitlements.ts';
export type { MeteredFeature } from '../domain/meter.ts';
export { FEATURE_GROUPS, FEATURE_KEY, FEATURE_TYPES, FeatureError, MIN_REASON_LENGTH } from '../domain/feature.ts';
export type { Feature, FeatureErrorCode, FeatureFields, FeatureGroup, FeatureType } from '../domain/feature.ts';
export type { AddFeatureInput, EditFeatureInput } from '../application/features.ts';
export type { CreatePlanInput, EditDraftPlanInput, PutOnSaleInput, SetDefaultPlanInput } from '../application/plans.ts';
export { countryNames, MAX_RATE_BP, VAT_TREATMENTS, VatError } from '../domain/vat.ts';
export {
  checkComplimentary,
  INVOICE_DUE_DAYS,
  PAYMENT_METHODS,
  SUBSCRIPTION_PERIODS,
  SubscriptionError,
} from '../domain/workspaceSubscription.ts';
export type {
  ComplimentaryFields,
  FirstInvoice,
  SubscriptionErrorCode,
  SubscriptionPeriod,
  WorkspaceSubscriptionFields,
} from '../domain/workspaceSubscription.ts';
export { CHANGE_WHEN, renewalAfter } from '../domain/subscriptionChange.ts';
export type { ChangeWhen } from '../domain/subscriptionChange.ts';
export type {
  ChangePlanInput,
  GivePlacesInput,
  EndSubscriptionFields,
  EndSubscriptionInput,
  EndSubscriptionPreview,
  PlanChangeFields,
  PlanChangePreview,
  SubscriptionOverview,
  CreateWorkspaceSubscriptionInput,
  GrantComplimentaryPlusInput,
  SubscriptionExtras,
} from '../application/subscriptions.ts';
export type { Override, OverrideValue } from '../domain/subscriptionExtras.ts';
export type { VatCountry, VatErrorCode, VatRecord, VatRule, VatTreatment, VatTreatmentKind } from '../domain/vat.ts';
export type { AddCountryInput, AddRateInput, RetireCountryInput } from '../application/vat.ts';
export {
  CANDIDATE_PERIODS,
  checkPlan,
  planProblems,
  CURRENCY,
  PLAN_AUDIENCES,
  PLAN_ELIGIBILITY,
  PLAN_PERIODS,
  PLAN_PRICING,
  PLAN_VAT,
  PLAN_VISIBILITY,
  planChanges,
  PlanError,
  TRIAL_DAYS,
  withinLimit,
  WORKSPACE_PERIODS,
} from '../domain/plan.ts';
export { OVERAGE_FEATURES, PLAN_ROW_FEATURES } from '../domain/plan.ts';
export { answerFor, FEATURE_KEYS } from '../domain/entitlements.ts';
export type {
  Entitlement,
  EntitlementAnswer,
  EntitlementSource,
  FeatureKey,
  WorkspaceEntitlements,
} from '../domain/entitlements.ts';
export type {
  FeatureValue,
  Limit,
  Money,
  Plan,
  PlanAudience,
  PlanChange,
  PlanErrorCode,
  PlanFeatures,
  PlanFields,
  PlanPeriod,
  PlanPricing,
} from '../domain/plan.ts';

export interface BillingContract {
  /**
   * The entitlements of `candidateAccountId`. `sessionAccountId` is the signed-in candidate's id from the server-side
   * session, never client input; null (a 403 for the caller) when the two differ, reading nothing.
   */
  getEntitlements(sessionAccountId: string, candidateAccountId: string): Promise<Entitlements | null>;
  /** The signed-in candidate's own subscription, where they pay for it (AIV-P4-004); the id from the session. */
  plusPlan(sessionAccountId: string): Promise<PlusPlan>;
}

/** Paying for Plus through Stripe (AIV-P4-004, AIV-P4-005). Every id is the candidate session's, never client input. */
export type PlusPayments = ReturnType<typeof plusPaymentUseCases>;

/**
 * The feature master (AIV-P5-039): the one list of what Credalent can do, for the operator console. Platform data, not
 * workspace-owned; callers check the platformOperator policy first. Plans and workspaces do not read it yet.
 */
export interface FeatureMasterContract {
  /** Every feature, grouped in the order of `FEATURE_GROUPS`, then in the order they were added. */
  list(): Promise<Feature[]>;
  /**
   * Adds a feature with the operator's reason, audited last in the platform log (`feature.added`) in the same
   * transaction. Throws `FeatureError` (`key_invalid`, `key_taken`, `label_required`, `label_unprintable`, `group_invalid`, `type_invalid`,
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
  /** Every plan not deleted, workspace plans first, each audience in the order they were saved. */
  list(): Promise<Plan[]>;
  /** The soft-deleted plans (AIV-P2-240), each with who deleted it, when and why. */
  deletedPlans(): Promise<Plan[]>;
  /** What deleting would touch: the workspaces on it or booked to move to it. Throws `PlanError` (`not_found`). */
  previewDeletePlan(planId: string): Promise<{ name: string; workspaces: number; isDefault: boolean }>;
  /**
   * Soft delete, audited last (`plan.deleted`). Workspaces on it keep it. Throws `PlanError` (`reason_required`,
   * `not_found`, `is_default`).
   */
  deletePlan(input: DeletePlanInput): Promise<void>;
  /** Back as a draft, audited last (`plan.restored`). Throws `PlanError` (`reason_required`, `not_found`, `not_deleted`). */
  restorePlan(input: DeletePlanInput): Promise<void>;
  /**
   * Saves a draft that nobody can buy until it is put on sale, audited last (`plan.created`) in the same transaction.
   * Its features are checked against the feature master in that transaction. Returns the plan's id. Throws `PlanError`
   * (a `*_invalid` or `*_required` field code, or a `feature_*` code with the feature's `featureKey`).
   */
  createPlan(input: CreatePlanInput): Promise<string>;
  /**
   * Changes a draft's content with the operator's reason, checked as a new plan is, audited last (`plan.edited`, the
   * changed fields before and after). Throws `PlanError` (`reason_required`, `not_found`, `changed` when the plan was
   * changed or put on sale since `expectedUpdatedAt`, `audience_invalid`, `unchanged`, or a field or feature code).
   */
  editDraftPlan(input: EditDraftPlanInput): Promise<void>;
  /**
   * Puts a draft on sale with the operator's reason (`plan.put_on_sale`, before and after). Throws `PlanError`
   * (`reason_required`, `not_found`, `not_a_draft`).
   */
  putOnSale(input: PutOnSaleInput): Promise<void>;
  /**
   * Marks a workspace plan on sale as the default that workspaces with no running subscription read, moving the mark,
   * or removes it (`plan.default_set`, `plan.default_cleared`). Throws `PlanError` (`reason_required`, `not_found`,
   * `default_not_allowed`, `unchanged`).
   */
  setDefaultPlan(input: SetDefaultPlanInput): Promise<void>;
}

/**
 * The one check every module's edge calls (AIV-P5-042, ADR-023). Call it at a route, server action, API handler or
 * worker job intake, never inside a score: assessment, jobs, evidence, intake, interviews, decisions and the assistant
 * may not import this module (AGENTS.md 1.8). Apps build it with `createEntitlements`.
 *
 * `workspaceId` comes from the request context or the job's own record, never client input. A failed read throws like
 * any other (ADR-023 point 3): never catch it to grant or to lock.
 */
export interface WorkspaceEntitlementsContract {
  /** Every feature's value for the workspace; with the pilot on, every key on with source `pilot`. */
  entitlementsFor(workspaceId: string): Promise<WorkspaceEntitlements>;
  /**
   * The plan the workspace reads and what it gives, for its owner's plan page (AIV-P5-080), in one read; null with the
   * pilot on, which shows no plan. An entitlement's `overage` is a price: never send it to that page.
   */
  planInForce(workspaceId: string): Promise<PlanInForce | null>;
  /**
   * `feature_not_in_plan` (403 for an API call) when the feature is off, or the master does not know the key (logged,
   * the key only). `quota_reached` (429) only when `used`, the count the caller already has of this limit or this
   * month's quota, does not fit one more; without `used` it is never answered, not even for a held limit of 0, so never
   * read `allowed` as "some is left". A quota whose plan sells overage is never reached: the work runs and the meter bills
   * what is above it (AIV-P5-081; README, "Meters"). Removing things is never checked: a lock is for new actions only (ADR-023 point 6).
   * `evidence.authorship` is always `allowed` (point 14).
   */
  check(workspaceId: string, key: FeatureKey, used?: number): Promise<EntitlementAnswer>;
}

/**
 * The monthly usage meters (AIV-P5-045), built with `createUsage`. Workspace-owned, so `workspaceId` comes from the
 * request context or the job's own record, never client input. Pass `usedThisMonth` to `check` as `used`. A meter is
 * never read to score, rank, hide or remove anything (AGENTS.md 1.8, ADR-023 point 5).
 */
export interface UsageContract {
  /** Counted so far this calendar month in the workspace's time zone. */
  usedThisMonth(workspaceId: string, key: MeteredFeature): Promise<number>;
  /** Whether `itemId` (an application, for `evidence.checks`) was counted, in any month: its re-runs cost nothing. */
  counted(workspaceId: string, key: MeteredFeature, itemId: string): Promise<boolean>;
  /** One month (`YYYY-MM`) with its overage, for an invoice (AIV-P5-047); zeros when nothing was counted. */
  usageIn(workspaceId: string, key: MeteredFeature, month: string): Promise<MonthUsage>;
}

/**
 * Countries and VAT (AIV-P5-074): platform master data an operator edits, versioned and audited. Each save publishes the
 * next version holding one new rule; published rows never change. Callers check the platformOperator policy first.
 * Writes throw `VatError` (`reason_required`, `stale`, `key_invalid`, `key_taken`, `label_required`, `treatment_invalid`,
 * `rate_invalid`, `currency_invalid`, `date_invalid`, `date_in_past`, `date_not_after_today`, `not_found`,
 * `retired`) and audit last in the
 * platform log (`vat.country_added`, `vat.rate_added`, `vat.country_retired`) in the same transaction.
 */
export interface VatMasterContract {
  /**
   * What applies today and what starts later (`countries`), every rule of every version (`rules`, the history), and the
   * latest version number, which the page must send back as `expectedVersion`.
   */
  list(): Promise<{ version: number; countries: VatCountry[]; rules: VatRecord[] }>;
  /**
   * The treatment in force for a supply on `supplyDate` (a Gulf calendar day, `YYYY-MM-DD`), with the version id: an invoice stores both
   * when it is issued, so a later change never alters it. Null when the country has no rule started by then. It also
   * returns a retired country's rule (`retired: true`) so an issued invoice can still be read: a caller creating a NEW
   * subscription or invoice must refuse `retired`. Throws `VatError('date_invalid')` for a date that is not a real day.
   */
  vatTreatmentFor(countryKey: string, supplyDate: string): Promise<VatTreatment | null>;
  addCountry(input: AddCountryInput): Promise<void>;
  /**
   * A new treatment for a country (a standard rate, or reverse charge with none), from `effectiveFrom`, a day after today;
   * earlier supplies keep the earlier one. A retired country is refused (`retired`),
   * and so is reverse charge in the UAE (`home_country`).
   */
  addRate(input: AddRateInput): Promise<void>;
  /** Retire, never delete: no new subscription or invoice offers it, issued invoices still show it. Permanent: its key stays taken. The UAE is refused (`home_country`). */
  retireCountry(input: RetireCountryInput): Promise<void>;
}

/**
 * Starting a subscription from the operator console (AIV-P5-028). A workspace subscription is platform data, not
 * workspace-owned; callers check the platformOperator policy first and that the workspace (or the candidate account)
 * exists. No amount is ever an input: the server computes it from the plan. Assessment and ranking never read it.
 * Every call throws `SubscriptionError` for an expected refusal.
 */
export interface SubscriptionConsole {
  /** What soft-deleting the workspace's subscription would do (AIV-P2-240). Writes nothing. Throws as `deleteSubscription`. */
  previewDeleteSubscription(workspaceId: string): Promise<DeleteSubscriptionPreview>;
  /**
   * Soft delete of a subscription made by mistake, audited last in both logs (`subscription.deleted`). Throws
   * `SubscriptionError` (`no_subscription`, `changed`, `invoiced`, `reason_required`, `reason_has_contact`).
   */
  deleteSubscription(input: SubscriptionRemovalInput): Promise<void>;
  deletedSubscriptions(): Promise<DeletedSubscription[]>;
  /** Throws `SubscriptionError` (`not_deleted`, `workspace_has_subscription`, `reason_required`, `reason_has_contact`). */
  restoreSubscription(input: SubscriptionRemovalInput): Promise<void>;
  /** Takes back a planned end. Throws `SubscriptionError` (`no_planned_end`, `changed`, `end_arrived`, ...). */
  cancelSubscriptionEnd(input: CancelEndInput): Promise<void>;
  /** How many workspaces are on each plan today, by plan id; a plan with none is absent. A count, never a workspace. */
  workspacesPerPlan(): Promise<Record<string, number>>;
  /**
   * How many workspaces have each feature today, by feature key (AIV-P5-044): those with a running subscription whose
   * plan, bought add-ons and live overrides give it (on, or a limit or quota above 0). A feature nobody has is absent.
   * A count, never a workspace. Workspaces with no subscription, which read the default plan, are not counted.
   */
  workspacesPerFeature(): Promise<Record<string, number>>;
  /** The first invoice the choice would make, computed from the plan and the UAE VAT rule in force on the start day. Writes nothing. */
  previewWorkspaceSubscription(fields: WorkspaceSubscriptionFields): Promise<FirstInvoice>;
  /**
   * Starts it with its add-ons and overrides, audited last (`subscription.created`, in the platform log and in the
   * workspace's own) in the same transaction. Idempotent on `requestKey`: a second call
   * with the same key returns the first one's id and writes nothing.
   */
  createWorkspaceSubscription(input: CreateWorkspaceSubscriptionInput): Promise<{ id: string }>;
  /** The workspace's plan and seats today, its renewal day and any change to come; null without a subscription. */
  subscriptionOf(workspaceId: string): Promise<SubscriptionOverview | null>;
  /** What changing the plan or seats would do (AIV-P5-057), with the next renewal's invoice before VAT. Writes nothing. */
  previewPlanChange(fields: PlanChangeFields): Promise<PlanChangePreview>;
  /**
   * Records the change, now or from the next renewal, audited last (`workspace.plan_changed`, both logs) in the same
   * transaction. Nothing runs later: the change takes effect by being read against the clock. No member is removed.
   */
  changePlan(input: ChangePlanInput): Promise<void>;
  /**
   * Whether `givePlaces` would go through now, throwing its refusal if not (the reason's too, and `vat_missing`), so
   * that only a change that would succeed is asked of a second person (AIV-P2-205). Writes nothing.
   */
  checkPlaces(input: Omit<GivePlacesInput, 'operatorId' | 'requestKey'>): Promise<void>;
  /** What giving the workspace this many places would do (AIV-P2-205): today's plan, from today. Writes nothing. */
  previewPlaces(workspaceId: string, members: number): Promise<PlanChangePreview>;
  /**
   * "Give more places" (AIV-P2-205, ADR-029 point 6): `changePlan` limited to more members on today's plan from today,
   * with its prices, VAT, request key and audit entries. Never fewer places (`places_not_more`), never another plan, and
   * not while another change waits (`change_pending`). `alongside` runs in the same transaction, before the entries.
   */
  givePlaces(input: GivePlacesInput, alongside?: (tx: Tx) => Promise<void>): Promise<void>;
  /** What ending the subscription on a day would do (AIV-P5-079): the plan read from then and what locks. Writes nothing. */
  previewEndSubscription(fields: EndSubscriptionFields): Promise<EndSubscriptionPreview>;
  /**
   * Ends the subscription from a day that is not in the past, audited last (`subscription.ended`, both logs) in the same
   * transaction. From that day the workspace reads the default plan and only new actions lock; nothing is removed, and
   * nothing but this call ever ends one (an unpaid invoice never does, ADR-023 point 6).
   */
  endSubscription(input: EndSubscriptionInput): Promise<void>;
  /** Free Plus for a candidate account through its last day, with the reason as the audit note (`subscription.complimentary_granted`). */
  grantComplimentaryPlus(input: GrantComplimentaryPlusInput): Promise<void>;
}

/**
 * What one workspace's subscription takes on top of its plan (AIV-P5-041), for the entitlement check (#1356): plan value,
 * then add-ons, then live overrides. `workspaceId` comes from the request context, never client input. An override that
 * has ended by the clock is left out. Null without a subscription. Assessment and ranking never read it (AGENTS.md 1.8).
 *
 * A subscription that has NOT STARTED yet is returned too, with its add-ons and overrides: the caller (#1356) must
 * compare `startsOn` with the clock and grant nothing from it before that day.
 */
export interface SubscriptionReader {
  extrasFor(workspaceId: string): Promise<SubscriptionExtras | null>;
}

export { LEAVE_REASONS } from '../domain/sales.ts';
export type { CompanySales, LeaveReason, PlusSales, SalesStep } from '../domain/sales.ts';

/**
 * What customers pay (AIV-P2-222), for `/ops/business` only: opaque ids, plan names, days and money before VAT. Callers
 * check the platformOperator policy first. Never read by assessment or ranking (AGENTS.md 1.8).
 */
export interface SalesReads {
  companies(): Promise<CompanySales[]>;
  plusMembers(): Promise<PlusSales[]>;
}

export {
  billingDetailsSchema,
  financeSettingsSchema,
  type BillingDetails,
  type FinanceSettings,
  PRINTABLE,
  printed,
} from '../domain/billingDetails.ts';
export {
  INVOICE_STATUSES,
  INVOICE_TERMS,
  InvoiceError,
  MAX_LINE_NAME,
  MAX_LINES,
  MAX_QUANTITY,
  MAX_UNIT_MINOR,
  dueOn,
  paidMinor,
  totalsOf,
  UNDO_SECONDS,
} from '../domain/invoice.ts';
export type {
  CreditChoice,
  InvoiceErrorCode,
  InvoiceKind,
  InvoiceLine,
  InvoiceStatus,
  InvoiceTerms,
  LineKind,
  ManualLine,
  StoredLine,
  Totals,
} from '../domain/invoice.ts';
export type { InvoiceDocument, InvoiceEmail, InvoiceRow } from '../application/invoices.ts';

/**
 * Invoices and credit notes to workspaces (AIV-P5-046 to 051, 069, ADR-032), for the operator console: callers check the
 * platformOperator policy first and pass a workspace id they looked up. Rows are workspace-owned (row-level security).
 * Refusals throw `InvoiceError` or `SubscriptionError`. An unpaid invoice changes nothing else (ADR-023 point 6), and
 * assessment and ranking never read one (AGENTS.md 1.8).
 */
export type Invoices = ReturnType<typeof invoiceUseCases>;
