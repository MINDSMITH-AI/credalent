// The plan page's figures (AIV-P5-080). Pure. No price of the plan passes through here.
import { sortableLocalTime } from '@credalent/i18n/zone';
import type { Entitlement, FeatureKey, PlanInForce } from '@credalent/billing';

/**
 * `up`: nothing more fits. `over`: everything included is used and the plan still lets more run (ADR-023 point 5).
 * `unavailable`: nothing counts it yet, so it is never shown as 0.
 */
export type UsageState = 'within' | 'near' | 'up' | 'over' | 'unlimited' | 'unavailable';
export type UsageRow = {
  id: 'members' | 'jobs' | 'checks' | 'cvs';
  used: number | null;
  limit: number | null;
  state: UsageState;
};
/** One line of "It includes": `limit` is null for a switch. */
export type Included = {
  key: string;
  label: string;
  limit: number | 'unlimited' | null;
  monthly: boolean;
  /** In the plan, but the integration it needs is not set up on this environment (AIV-P1-786). */
  notSetUp?: true;
};

export type PlanUsageView = {
  /** Null while no plan is marked as the default one: everything is included. */
  name: string | null;
  subscribed: boolean;
  includes: Included[];
  rows: UsageRow[];
  /** When the month's counts start again, in the workspace's time zone, as a UTC ISO string. */
  restartsAt: string;
  workspaceId: string;
};

const NEAR = 0.9;
const ROWS: readonly (readonly [UsageRow['id'], FeatureKey])[] = [
  ['members', 'core.members'],
  ['jobs', 'core.jobs'],
  ['checks', 'evidence.checks'],
  // Counted by AIV-P2-177 (#1834); until it is, no count arrives and the row reads "Not yet available".
  ['cvs', 'intake.cvs'],
];
const NUMBERS = new Set<string>(ROWS.map(([, key]) => key));

/** A number, or no limit: with no default plan a limit's key reads "on" (ADR-023 point 9). */
const limitOf = (held: Entitlement | undefined): number | 'unlimited' =>
  !held || held.kind === 'off' ? 0 : 'value' in held ? held.value : 'unlimited';

/** What is above the quota still runs, billed, even at a quota of 0 (ADR-023 point 5). */
const sellsMore = (held: Entitlement | undefined) => !!held && 'overage' in held && !!held.overage;

function row(id: UsageRow['id'], held: Entitlement | undefined, used: number | undefined): UsageRow {
  const limit = limitOf(held);
  if (used === undefined) return { id, used: null, limit: null, state: 'unavailable' };
  if (limit === 'unlimited') return { id, used, limit: null, state: 'unlimited' };
  const state = used >= limit ? (sellsMore(held) ? 'over' : 'up') : used >= limit * NEAR ? 'near' : 'within';
  return { id, used, limit, state };
}

export function planUsageView(
  { name, subscribed, features, used }: PlanInForce & { used: Partial<Record<FeatureKey, number | undefined>> },
  { workspaceId, restartsAt, notSetUp = [] }: { workspaceId: string; restartsAt: Date; notSetUp?: readonly string[] },
): PlanUsageView {
  const held = new Map(features.map(({ key, entitlement }) => [key, entitlement]));
  return {
    name,
    subscribed,
    includes: features
      .filter(({ entitlement }) => entitlement.kind !== 'off' && (limitOf(entitlement) !== 0 || sellsMore(entitlement)))
      .map(({ key, label, entitlement }) => ({
        key,
        label,
        limit: NUMBERS.has(key) || 'value' in entitlement ? limitOf(entitlement) : null,
        monthly: entitlement.kind === 'quota',
        ...(notSetUp.includes(key) && { notSetUp: true as const }),
      })),
    rows: ROWS.map(([id, key]) => row(id, held.get(key), used[key])),
    restartsAt: restartsAt.toISOString(),
    workspaceId,
  };
}

/** The first day after the month `now` falls in, `YYYY-MM-DD`, in `timeZone`: when a monthly count starts again. */
export function nextMonth(now: Date, timeZone: string): string {
  const [year = 0, month = 0] = sortableLocalTime(now, timeZone).split('-', 2).map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}
