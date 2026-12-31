import 'server-only';
import type { JobRanking } from '@credalent/assessment';
import type { PersonMergeSummary } from '@credalent/candidates';
import type { Source, Stage } from '@credalent/intake';
import type { WorkspaceContext } from '@credalent/workspaces';
import { getFiles } from '@/server/files';
import { getJobs } from '@/server/jobs';
import type { MergeSide } from '../domain/duplicates.ts';

/**
 * Reads one side of a merge preview at a time, for the ranking's duplicates and the spreadsheet import's rows that match
 * two people (AIV-P1-789): the record as `previewMerge` authorised it, its files by name, its jobs by title and its score
 * on this job. For the page only, never a log line (AGENTS.md 1.2).
 */
export function mergeSides(ctx: WorkspaceContext, ranking: JobRanking) {
  const scores = new Map(
    (ranking.status === 'ranked' ? ranking.rows : []).flatMap((r) =>
      r.notYetScored ? [] : [[r.candidateId, { backed: r.backedScore, upTo: r.upperBound }] as const],
    ),
  );
  let titles: Map<string, string> | undefined;
  /** One side of the preview; `survivor` is the other side's applications, for the jobs both applied to. */
  return async (
    { personId, displayName, emails, phones, applications, evidenceSources }: PersonMergeSummary,
    survivor?: PersonMergeSummary,
  ): Promise<MergeSide> => {
    titles ??= new Map((await getJobs().listJobs(ctx)).map((j) => [j.id, j.title]));
    const files = applications.flatMap((a) => a.files);
    // With no storage account there is no file to name; the preview then lists the file without its name.
    const store = files.length ? getFiles()?.files : undefined;
    const names = store
      ? await store.fileNames(ctx, [...new Set(files.map((f) => f.fileId))])
      : new Map<string, string>();
    return {
      name: displayName,
      emails,
      phones,
      files: files.map(({ fileId, receivedAt }) => ({ fileId, name: names.get(fileId) ?? null, receivedAt })),
      // Intake's stages and channels are its STAGES and SOURCES; the summary keeps them as plain strings across the
      // module boundary.
      applications: applications.map((a) => ({
        job: titles?.get(a.jobId) ?? '',
        stage: a.stage as Stage,
        sources: a.sources as Source[],
        // Both applied to this job: the applications become the survivor's one, at the survivor's stage.
        keepsStage: (survivor?.applications.find((s) => s.jobId === a.jobId)?.stage as Stage | undefined) ?? null,
      })),
      evidenceSources,
      score: scores.get(personId) ?? null,
    };
  };
}
