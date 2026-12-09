import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { StageChart } from '@/features/ranking/components/StageChart.tsx';
import type { CandidateRow, RowInterview } from '@/features/ranking/domain/ranking.ts';

/**
 * The stage chart (AIV-P1-035) on fixed, synthetic data, so its screenshot does not move with the seeded job that other
 * specs change. Development only, like the gallery: a build never routes page.dev.tsx (next.config.ts); the guard is a
 * second layer.
 */
export const metadata: Metadata = { title: 'Stage chart' };

const round1: RowInterview = {
  id: 'i1',
  round: 1,
  roundName: null,
  status: 'completed',
  scheduledAt: null,
  today: false,
};

const row = (n: number, name: string, backed: number, upperBound: number, interview?: RowInterview): CandidateRow => ({
  id: `a${n}`,
  personId: `p${n}`,
  name,
  stage: 'new',
  score: {
    rank: n,
    backedScore: backed,
    upperBound,
    verifiedScore: null,
    skills: [],
    meetsNeed: 3,
    competencyCount: 6,
    confidence: 'Medium',
    missing: [],
    investigate: [],
    band: null,
    assessedAt: new Date('2026-12-04T12:00:00.000Z'),
  },
  ...(interview && { interview }),
});

const rows = [
  row(1, 'Sara Al Qahtani', 68, 84, round1),
  row(2, 'Arjun Menon', 64, 76, round1),
  row(3, 'Huda Al Mansoori', 61, 82),
  row(4, 'Daniel Novak', 55, 78),
  row(5, 'Maria Santos', 31, 69),
];

export default function StageChartDev() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <main id="content" tabIndex={-1} className="p-6">
      <h1 className="sr-only">{String(metadata.title)}</h1>
      <StageChart rows={rows} filtered={false} />
    </main>
  );
}
