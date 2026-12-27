import type { Tx } from '@credalent/db';
import type { JobResource, WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { z } from 'zod';
import { coverageCounts, type RoleEvidence } from '../domain/evidence.ts';
import {
  METRIC_KEYS,
  readMetric,
  type DecisionCounts,
  type HireCounts,
  type MetricKey,
  type MetricReading,
  type ShortlistCounts,
} from '../domain/metrics.ts';

/** The jobs a figure is counted over: null for the whole workspace, else these jobs only (a recruiter in a group). */
export type JobIds = readonly string[] | null;

/** The read models over a workspace-scoped transaction (infrastructure/repository.ts). */
export type InsightsStore = {
  hireCounts(workspaceId: string, jobIds: JobIds): Promise<HireCounts>;
  shortlistCounts(workspaceId: string, jobIds: JobIds): Promise<ShortlistCounts>;
  baseline(workspaceId: string, key: MetricKey): Promise<{ value: number; source: string } | null>;
  /** Decided packs and the median days from ready to decision (AIV-P2-026). */
  decisionCounts(workspaceId: string, jobIds: JobIds): Promise<DecisionCounts>;
  /** Inserts or replaces the workspace's own baseline for a metric (AIV-P2-025). */
  saveBaseline(row: {
    workspaceId: string;
    metric: MetricKey;
    value: number;
    source: string;
    enteredBy: string;
    enteredAt: Date;
  }): Promise<void>;
};

export type Ports = {
  storeFor(tx: Tx): InsightsStore;
  authorize: WorkspacesContract['authorize'];
  /**
   * Every open job with an approved rubric and its ranking's strength words (AIV-P2-026), composed by the app from the
   * jobs and assessment contracts in the member's transaction; they authorise their own reads.
   */
  rolesEvidence(ctx: WorkspaceContext): Promise<RoleEvidence[]>;
  /** The jobs a recruiter in a group sees (workspaces' `jobsInReach`); null for anyone else. */
  jobsInReach(ctx: WorkspaceContext): Promise<JobResource[] | null>;
};

const metricKey = z.enum(METRIC_KEYS);

export function metricUseCases({ storeFor, authorize, rolesEvidence, jobsInReach }: Ports) {
  /**
   * Authorises `insights.view` and gives the jobs the figures are counted over: the whole workspace (null), or, for a
   * recruiter in a group, each job they see, authorised by name (ADR-029 point 11): no figure counts a job outside it.
   */
  async function viewed(ctx: WorkspaceContext): Promise<JobIds> {
    const mine = await jobsInReach(ctx);
    if (!mine) {
      await authorize(ctx, 'insights.view');
      return null;
    }
    for (const job of mine) await authorize(ctx, 'insights.view', job);
    return mine.map((job) => job.jobId);
  }

  /** The reading of one metric over `jobIds` (from `viewed`), the roles read once by the caller when it already has them. */
  async function read(
    ctx: WorkspaceContext,
    key: MetricKey,
    jobIds: JobIds,
    roles?: RoleEvidence[],
  ): Promise<MetricReading> {
    const store = storeFor(ctx.tx);
    const baseline = await store.baseline(ctx.workspaceId, key);
    switch (key) {
      case 'shortlist_acceptance_rate':
        return readMetric(key, await store.shortlistCounts(ctx.workspaceId, jobIds), baseline);
      case 'evidence_coverage':
        return readMetric(key, coverageCounts(inJobs(roles ?? (await rolesEvidence(ctx)), jobIds)), baseline);
      case 'time_to_decision':
        return readMetric(key, await store.decisionCounts(ctx.workspaceId, jobIds), baseline);
      default:
        return readMetric(key, await store.hireCounts(ctx.workspaceId, jobIds), baseline);
    }
  }

  return {
    read,
    viewed,
    async getMetric(ctx: WorkspaceContext, key: MetricKey): Promise<MetricReading> {
      const parsed = metricKey.parse(key);
      return read(ctx, parsed, await viewed(ctx));
    },
  };
}

/** The app's roles, less any on a job outside `jobIds`: the app's read is not the control here. */
export const inJobs = (roles: RoleEvidence[], jobIds: JobIds): RoleEvidence[] =>
  jobIds ? roles.filter((role) => jobIds.includes(role.jobId)) : roles;
