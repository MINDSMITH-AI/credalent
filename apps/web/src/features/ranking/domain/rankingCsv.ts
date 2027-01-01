// A job's ranking as CSV (AIV-P1-209): every candidate in ranking order, the numbers and bases the page shows. Pure.
// Two figures differ from the page on purpose: a one-row claims-only band shows its number here where the page says
// "Claims only"; and the missing count holds every missing competency the ranking names, where the page leaves out ids
// the approved guide no longer lists when the guide is newer than the ranking (the file's figure is the fuller one).
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import type { getTranslations } from '@credalent/i18n';
import { cell } from '@/features/audit-trail/domain/auditCsv.ts';
import { shownStage, type CandidateRow } from './ranking.ts';

type T = Awaited<ReturnType<typeof getTranslations>>;

/**
 * One line of the file. Only these fields exist, so no email, phone, CV text, file or note can reach it (AGENTS.md 1.9):
 * a candidate's file name, which stands in for an unread name on screen, is not here either.
 */
export type ExportRow = Pick<CandidateRow, 'name' | 'stage' | 'hired'> & {
  score: {
    rank: number;
    tiedTo?: number;
    /** Claims count zero here, as on screen (AGENTS.md 1.6). */
    backedScore: number;
    upperBound: number;
    meetsNeed: number;
    competencyCount: number;
    missingCount: number;
  } | null;
};

type RankingExport = {
  exportedAt: Date;
  /** The approved scoring guide's version number, or null while none is approved. */
  guideVersion: number | null;
  rows: readonly ExportRow[];
};

/** The file's name holds the opaque job id and the UTC day only (AGENTS.md 1.2). */
export const rankingFileName = (jobId: string, at: Date) => `ranking-${jobId}-${at.toISOString().slice(0, 10)}.csv`;

const COLUMNS = [
  'rank',
  'candidate',
  'backed',
  'upTo',
  'meetsNeed',
  'missing',
  'stage',
  'guide',
  'exportedAt',
] as const;

/** Header, one line saying what the file is, then one row per candidate in the order given: nobody is left out. */
export function rankingCsv(t: T, { exportedAt, guideVersion, rows }: RankingExport): string {
  const na = t('ranking.notYetAvailable');
  const lines = [
    COLUMNS.map((column) => t(`ranking.export.columns.${column}`)),
    [t('ranking.export.intro')],
    ...rows.map(({ name, stage, score, hired }) => [
      // A claims-only band reads "3–5", as on screen: never a single rank its order does not hold.
      score
        ? score.tiedTo
          ? t('ranking.export.tied', { from: score.rank, to: score.tiedTo })
          : String(score.rank)
        : na,
      name && name !== UNNAMED_APPLICANT ? name : t('ranking.unnamed'),
      score ? String(score.backedScore) : na,
      score ? String(score.upperBound) : na,
      score ? t('ranking.meetsNeed', { meets: score.meetsNeed, count: score.competencyCount }) : na,
      score ? String(score.missingCount) : na,
      t(`ranking.stages.${shownStage({ stage, score, ...(hired && { hired }) })}`),
      guideVersion === null ? na : String(guideVersion),
      exportedAt.toISOString(),
    ]),
  ];
  return lines.map((cells) => `${cells.map(cell).join(',')}\r\n`).join('');
}
