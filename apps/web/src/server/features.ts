import 'server-only';
import { claimLimit } from '@credalent/billing/composition';
import { answerFor, type FeatureKey, type Limit, type WorkspaceEntitlements } from '@credalent/billing';
import { readCheckedSinceAsSystem } from '@credalent/evidence/composition';
import { readApplicationStageAsSystem } from '@credalent/intake/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { featureLockSchema, lockStatus, type FeatureLock } from '@/features/shell/domain/featureLock.ts';
import { getUsage, getWorkspaceEntitlements } from './entitlements';
import { getJobs } from './jobs';
import { getWorkspaces } from './workspace';

// The web app's feature guards (AIV-P5-043, AIV-P5-070, ADR-023). Every caller authorises the workspace, role and job
// FIRST: a guard never replaces authorisation (AGENTS.md 1.3). Which route checks which key is in src/featureRoutes.ts.

// ADR-023 point 4, once per request: a route handler or server action has no render for React's `cache` to memoise, so
// the read is kept with the request's transaction and goes with it (as the email branding does).
const reads = new WeakMap<WorkspaceContext['tx'], Promise<WorkspaceEntitlements>>();
function entitlementsOf(ctx: WorkspaceContext) {
  // The context's own workspace, never an id a client sent.
  const read = reads.get(ctx.tx) ?? getWorkspaceEntitlements().entitlementsFor(ctx.workspaceId);
  reads.set(ctx.tx, read);
  return read;
}

/** How much of each limit or quota a workspace has used, counted from stored rows. */
const USED: Partial<Record<FeatureKey, (ctx: WorkspaceContext) => Promise<number | undefined>>> = {
  'core.members': (ctx) => getWorkspaces().seatsUsed(ctx),
  'core.jobs': async (ctx) => (await getJobs().listJobs(ctx)).filter((job) => job.stage !== 'closed').length,
  // This month's checks (AIV-P5-045), one per application.
  'evidence.checks': (ctx) => getUsage().usedThisMonth(ctx.workspaceId, 'evidence.checks'),
};

export type FeatureState = {
  /** Null: go ahead. */
  lock: FeatureLock | null;
  /** Set for a counted limit or quota with a number. */
  used?: number;
  limit?: Limit;
};

/**
 * What one feature allows now, for a page or a button. `claim` is for a call about to add one: it holds a lock to the end
 * of the transaction, so two such calls cannot both count below the limit.
 */
export async function featureState(
  ctx: WorkspaceContext,
  key: FeatureKey,
  { claim = false } = {},
): Promise<FeatureState> {
  const held = (await entitlementsOf(ctx))[key];
  const limit = held && 'value' in held ? held.value : undefined;
  let used: number | undefined;
  // Nothing is counted for the pilot, a switch, or a limit nobody holds.
  if (typeof limit === 'number' && USED[key]) {
    if (claim) await claimLimit(ctx.tx, ctx.workspaceId, key);
    used = await USED[key](ctx);
  }
  const answer = answerFor(held, used);
  return {
    lock: answer === 'allowed' ? null : featureLockSchema.parse({ error: answer, feature: key }),
    ...(used !== undefined && { used }),
    ...(limit !== undefined && { limit }),
  };
}

/** The API guard: call it after authorising and before writing; non-null is the answer to return, writing nothing. */
export const featureLock = async (ctx: WorkspaceContext, key: FeatureKey): Promise<FeatureLock | null> =>
  (await featureState(ctx, key, { claim: true })).lock;

/**
 * Whether checking this person for this job would use one of the quota (owner, 23 Dec 2026): an application's first
 * check only. A re-run (of a check made before the meter existed too), and someone who did not apply, use none.
 * Authorise first.
 */
export async function usesEvidenceCheck(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<boolean> {
  const application = await readApplicationStageAsSystem(ctx.tx, ctx.workspaceId, candidateId, jobId);
  if (!application) return false;
  if (await readCheckedSinceAsSystem(ctx.tx, ctx.workspaceId, candidateId, jobId, application.receivedAt)) return false;
  return !(await getUsage().counted(ctx.workspaceId, 'evidence.checks', application.id));
}

/** At the month's quota a first check waits (ADR-023 point 5), so a page stops saying one is running. */
export const evidenceQuotaReached = async (ctx: WorkspaceContext) =>
  (await featureState(ctx, 'evidence.checks')).lock !== null;

/** For a route handler: 403 `feature_not_in_plan` or 429 `quota_reached`, the key only. */
export const lockResponse = (lock: FeatureLock) => Response.json(lock, { status: lockStatus(lock) });

/** A public link has no member: the workspace is the link's own, so only the switch is asked. */
export const linkedWorkspaceHas = async (workspaceId: string, key: FeatureKey) =>
  (await getWorkspaceEntitlements().check(workspaceId, key)) === 'allowed';
