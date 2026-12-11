import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getAssessment } from '@/server/assessment';
import { getDb } from '@/server/db';
import { getIntake } from '@/server/intake';
import { getJobs } from '@/server/jobs';
import { getWorkspaces } from '@/server/workspace';
import { liveRows, toCandidateRows } from '../domain/ranking.ts';
import { rankingCsv, rankingFileName } from '../domain/rankingCsv.ts';

/**
 * One job's whole ranking as a CSV file (AIV-P1-209), for its admins and recruiters (`ranking.export`; anyone else
 * throws `ForbiddenError`). Always every applicant, whatever the page's filters show, so nobody is dropped silently.
 * Null for a job the workspace does not have. The export is audited as the transaction's last statement, so a refused
 * request or a file that could not be built leaves no entry.
 */
export async function exportRanking(ctx: WorkspaceContext, id: string, at: Date) {
  const job = await getJobs().getJob(ctx, id);
  await getWorkspaces().authorize(ctx, 'ranking.export', job ? { jobId: job.id, clientId: job.clientId } : undefined);
  if (!job) return null;
  // The stored id from here on: the address may spell the id in capitals.
  const jobId = job.id;
  const applicants = await getIntake().listApplicationsForJob(ctx, jobId);
  const ranking = await getAssessment().listRanking(ctx, jobId);
  const ranked = ranking.status === 'ranked' ? ranking.rows : [];
  const guide =
    ranking.status === 'ranked'
      ? (await getJobs().listRubricVersions(ctx, jobId))?.find((v) => v.id === ranking.rubricVersionId)
      : undefined;
  // An id stands in for each competency's name: the file counts the missing ones and names none.
  // The job's ranking: someone removed from the job (AIV-P1-465) is not on it.
  const rows = liveRows(toCandidateRows(applicants, ranked, (competencyId) => competencyId)).map(
    ({ name, stage, score }) => ({
      name,
      stage,
      score: score && {
        rank: score.rank,
        ...(score.tiedTo !== undefined && { tiedTo: score.tiedTo }),
        backedScore: score.backedScore,
        upperBound: score.upperBound,
        meetsNeed: score.meetsNeed,
        competencyCount: score.competencyCount,
        missingCount: score.missing.length,
      },
    }),
  );
  const csv = rankingCsv(await getTranslations(defaultLocale, defaultTimeZone), {
    exportedAt: at,
    guideVersion: guide?.version ?? null,
    rows,
  });
  await createAudit(getDb()).record(
    { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
    { action: 'ranking.exported', subject: { type: 'job', id: jobId }, after: { rows: rows.length } },
  );
  return { jobId, csv, rows: rows.length, fileName: rankingFileName(jobId, at) };
}
