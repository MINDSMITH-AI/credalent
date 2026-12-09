import { defaultLocale, defaultTimeZone, intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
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

/** An interview of `round`, held: the candidate sits in that round's "complete" column. */
const held = (round: number): RowInterview => ({
  id: `i${round}`,
  round,
  roundName: null,
  status: 'completed',
  scheduledAt: null,
  today: false,
});

const row = (
  n: number,
  name: string,
  backed: number,
  upperBound: number,
  extra: { interview?: RowInterview; band?: { from: number; to: number } } = {},
): CandidateRow => ({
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
    band: extra.band ? { ...extra.band, width: 10, measured: new Date('2026-12-04T00:00:00.000Z') } : null,
    assessedAt: new Date('2026-12-04T12:00:00.000Z'),
  },
  ...(extra.interview && { interview: extra.interview }),
});

// Neutral fixture names, not the seeded personas: a sample that names a persona must use that persona's computed
// numbers. These cover the chart's visual cases: three columns used and one empty, a claims-only band row, a row with
// no open claim, and two dots in one column.
const rows = [
  row(1, 'Finn Sample', 82, 82, { interview: held(3) }),
  row(2, 'Casey Sample', 68, 84, { interview: held(1) }),
  row(3, 'Drew Sample', 64, 76, { interview: held(1) }),
  row(4, 'Alex Sample', 55, 78),
  row(5, 'Eden Sample', 31, 69),
  row(6, 'Blair Sample', 0, 67, { band: { from: 60, to: 70 } }),
];

export default async function StageChartDev() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <main id="content" tabIndex={-1} className="p-6">
      <h1 className="sr-only">{String(metadata.title)}</h1>
      <IntlProvider {...await intlConfig(defaultLocale, defaultTimeZone)}>
        <StageChart rows={rows} filtered={false} />
      </IntlProvider>
    </main>
  );
}
