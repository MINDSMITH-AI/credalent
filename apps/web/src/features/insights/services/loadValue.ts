import 'server-only';
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { unstable_rethrow } from 'next/navigation';
import { loadDesk } from '@/features/desk';
import { isWaitingPack } from '@/features/decision-pack/domain/packsList.ts';
import { getDecisions } from '@/server/decisions';
import { getInsights } from '@/server/insights';
import { getIntake } from '@/server/intake';
import { getInterviews } from '@/server/interviews';
import { getJobs } from '@/server/jobs';
import { inActiveWorkspace } from '@/server/workspace';
import type { Metrics, ValueDashboard } from '../domain/value.ts';

/**
 * The metrics, in a transaction of their own so a failed read leaves the rest of the page (AIV-P2-026: "We could not
 * load these metrics."). `ForbiddenError` (anyone but admins and recruiters) reaches the 403 page.
 */
async function loadMetrics(): Promise<Metrics | null> {
  try {
    const result = await inActiveWorkspace(async (ctx) => {
      const dashboard = await getInsights().getDashboard(ctx);
      const names = new Map<string, string | null>();
      for (const jobId of new Set(dashboard.thin.map((t) => t.jobId)))
        for (const a of await getIntake().listApplicationsForJob(ctx, jobId))
          names.set(a.personId, a.displayName === UNNAMED_APPLICANT ? null : a.displayName);
      const hires = await getDecisions().listHiresForJobs(ctx, [...new Set(dashboard.thin.map((t) => t.jobId))]);
      return {
        ...dashboard,
        // Whom to ask: nobody asks the person hired, and a row left with nobody to ask is not a gap to close (AIV-P1-799).
        thin: dashboard.thin.flatMap((t) => {
          const ask = t.unbacked.filter((candidateId) => candidateId !== hires.get(t.jobId));
          const candidates = ask.map((candidateId) => ({ candidateId, name: names.get(candidateId) ?? null }));
          return candidates.length ? [{ ...t, candidates }] : [];
        }),
      };
    });
    return result && { status: 'ready', ...result.value };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ForbiddenError) throw error;
    log.error({ area: 'insights', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'metrics failed');
    return { status: 'error' };
  }
}

/**
 * The value dashboard (AIV-P2-025 to 027, AIV-P1-326): the metrics from insights, the open jobs' interview rounds the
 * projection note rests on (from the interviews module, as the Interviews page reads them), the decision packs waiting
 * on a decision, and "Needs a human decision", which is My desk's own list from its own loader. Each module authorises
 * its own read. Null with no workspace.
 */
export async function loadValue(now: Date): Promise<ValueDashboard | null> {
  const metrics = await loadMetrics();
  if (!metrics) return null;
  const result = await inActiveWorkspace(async (ctx) => {
    const open = (await getJobs().listJobsForDesk(ctx)).filter((job) => job.stage !== 'closed');
    const openIds = new Set(open.map((job) => job.id));
    const waitingPacks: ValueDashboard['waitingPacks'] = [];
    for (const job of open)
      for (const pack of (await getDecisions().listPacks(ctx, job.id)).filter((p) => isWaitingPack(p, job)))
        waitingPacks.push({ jobId: job.id, packId: pack.id });
    const jobsWith = async (state: 'ongoing' | 'completed') =>
      new Set((await getInterviews().listInterviews(ctx, state)).map((i) => i.jobId).filter((id) => openIds.has(id)));
    const underWay = await jobsWith('ongoing');
    const held = [...(await jobsWith('completed'))].filter((id) => !underWay.has(id));
    return {
      // As the Jobs list's tabs: open with an approved guide, else a draft.
      headline: {
        open: open.filter((job) => job.rubric.approved).length,
        drafts: open.filter((job) => !job.rubric.approved).length,
        asOf: now,
      },
      waitingPacks,
      rounds: { underWay: underWay.size, held: held.length },
    };
  });
  if (!result) return null;
  // shortcut: all of My desk is read (its job cards included) for its three lists, in a transaction of its own; give the
  // desk a lists-only read if the value dashboard grows slow on a workspace with dozens of open jobs.
  const desk = await loadDesk();
  return {
    ...result.value,
    metrics,
    desk: desk ? { you: desk.you, answered: desk.answered, clientsReceived: desk.clientsReceived } : null,
  };
}
