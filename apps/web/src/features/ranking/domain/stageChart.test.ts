import { describe, expect, it } from 'vitest';
import type { CandidateRow, RowInterview } from './ranking.ts';
import { chartInitials, chartPoints, columnCentre, hasStageData, scoreY, stageColumn } from './stageChart.ts';

const interview = (round: number, status: RowInterview['status']): RowInterview => ({
  id: 'i',
  round,
  roundName: null,
  status,
  scheduledAt: null,
  today: false,
});
const row = (n: number, backed: number | null, iv?: RowInterview): CandidateRow => ({
  id: `a${n}`,
  personId: `p${n}`,
  name: `Person ${n}`,
  stage: 'new',
  score:
    backed === null
      ? null
      : {
          rank: n,
          backedScore: backed,
          upperBound: backed + 10,
          verifiedScore: null,
          skills: [],
          meetsNeed: 1,
          competencyCount: 2,
          confidence: 'Low',
          missing: [],
          investigate: [],
          band: null,
          assessedAt: new Date('2026-12-04T12:00:00.000Z'),
        },
  ...(iv && { interview: iv }),
});
const show = (r: CandidateRow) => ({ name: r.name ?? '', initials: 'XX' });

describe('stageChart', () => {
  it('scales as the artboard', () => {
    expect([scoreY(0), scoreY(50), scoreY(100)]).toEqual([298, 177, 56]);
    expect([0, 1, 2, 3].map(columnCentre)).toEqual([183.75, 411.25, 638.75, 866.25]);
  });

  it('puts the last completed round in the column and an open round one before', () => {
    expect(stageColumn(undefined)).toBe(0);
    expect(stageColumn(interview(1, 'scheduled'))).toBe(0);
    expect(stageColumn(interview(1, 'completed'))).toBe(1);
    expect(stageColumn(interview(2, 'scorecard_due'))).toBe(1);
    expect(stageColumn(interview(3, 'completed'))).toBe(3);
    expect(stageColumn(interview(5, 'completed'))).toBe(3);
  });

  it('plots the first seven scored rows in rank order and skips the unscored', () => {
    const rows = [
      row(1, 68, interview(1, 'completed')),
      row(2, null),
      ...[3, 4, 5, 6, 7, 8, 9, 10].map((n) => row(n, 40)),
    ];
    const points = chartPoints(rows, show);
    expect(points.map((p) => p.id)).toEqual(['a1', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8']);
    expect(points[0]).toMatchObject({ backed: 68, bound: 78, column: 1 });
  });

  it('keeps dots in one column at least 31 apart and centred', () => {
    const xs = chartPoints(
      [1, 2, 3, 4, 5, 6, 7].map((n) => row(n, 40)),
      show,
    ).map((p) => p.x);
    for (let i = 1; i < xs.length; i++) expect((xs[i] ?? 0) - (xs[i - 1] ?? 0)).toBeGreaterThanOrEqual(31);
    expect(((xs[0] ?? 0) + (xs[6] ?? 0)) / 2).toBeCloseTo(columnCentre(0), 0);
  });
});

describe('chartInitials', () => {
  it('draws first and last initials as the artboard does', () => {
    expect(chartInitials('Sara Al Qahtani')).toBe('SQ');
    expect(chartInitials('Omar Al Suwaidi')).toBe('OS');
    expect(chartInitials('Madonna')).toBe('M');
  });
});

describe('hasStageData', () => {
  it('is false until someone scored has completed a round; a scheduled Round 1 is not enough', () => {
    expect(hasStageData([row(1, 60), row(2, null, interview(1, 'completed'))])).toBe(false);
    expect(hasStageData([row(1, 60, interview(1, 'scheduled'))])).toBe(false);
    expect(hasStageData([row(1, 60), row(2, 40, interview(1, 'completed'))])).toBe(true);
  });
});
