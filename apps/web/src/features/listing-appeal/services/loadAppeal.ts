import 'server-only';
import { defaultLocale, formatDate, formatDateTime } from '@credalent/i18n';
import { JobError } from '@credalent/jobs';
import { ForbiddenError } from '@credalent/workspaces';
import { getListingAppeals } from '@/server/jobs';
import { inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import { appealIdsSchema, type AppealPage } from '../domain/appeal.ts';

/**
 * A moderation decision on the job's listing for the member who opens "Appeal this decision" (AIV-P5-062): `job.publish`,
 * checked by the jobs module. Null with no workspace.
 */
export async function loadAppeal(ids: {
  jobId: string;
  decisionId: string;
}): Promise<AppealPage | 'forbidden' | 'notFound' | null> {
  const parsed = appealIdsSchema.safeParse(ids);
  if (!parsed.success) return 'notFound';
  const { jobId, decisionId } = parsed.data;
  try {
    const found = await inActiveWorkspace(async (ctx) => ({
      d: await getListingAppeals().get(ctx, jobId, decisionId),
      zone: await workspaceTimeZone(ctx),
    }));
    if (!found) return null;
    const { d, zone } = found.value;
    const day = (at: Date) => formatDate(at, defaultLocale, zone);
    return {
      jobId,
      decisionId,
      decision: d.decision,
      decidedOn: day(d.decidedAt),
      reason: d.reason,
      until: formatDateTime(d.until, defaultLocale, zone),
      passed: d.passed,
      appeal:
        d.appealedAt && d.explanation !== null
          ? {
              sentOn: day(d.appealedAt),
              explanation: d.explanation,
              outcome: d.outcome,
              outcomeReason: d.outcomeReason,
            }
          : null,
    };
  } catch (error) {
    if (error instanceof ForbiddenError) return 'forbidden';
    if (error instanceof JobError && error.code === 'not_found') return 'notFound';
    throw error;
  }
}
