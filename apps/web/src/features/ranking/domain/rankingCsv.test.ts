import { defaultTimeZone, getTranslations } from '@credalent/i18n';
import { describe, expect, it } from 'vitest';
import { rankingCsv, rankingFileName, type ExportRow } from './rankingCsv.ts';

// AIV-P1-209. Synthetic cast (docs/00-product/personas.md).
const t = await getTranslations('en', defaultTimeZone);
const JOB = '0190d4a2-0000-7000-8000-00000000000b';
const AT = new Date('2026-12-06T10:15:00.000Z');
const score = (over: Partial<NonNullable<ExportRow['score']>> = {}) => ({
  rank: 1,
  backedScore: 62,
  upperBound: 78,
  meetsNeed: 4,
  competencyCount: 6,
  missingCount: 1,
  ...over,
});
const sara: ExportRow = { name: 'Sara Al Qahtani', stage: 'interview', score: score() };
const csv = (rows: ExportRow[], guideVersion: number | null = 2) =>
  rankingCsv(t, { exportedAt: AT, guideVersion, rows });
const lines = (text: string) => text.split('\r\n').slice(0, -1);

describe('rankingCsv', () => {
  it('Scenario: lists every candidate in the order given, under the columns and the one-line intro', () => {
    const out = lines(
      csv([
        sara,
        { name: 'Omar Al Suwaidi', stage: 'new', score: score({ rank: 2, backedScore: 0 }) },
        { name: null, stage: 'new', score: null },
      ]),
    );
    expect(out[0]).toBe(
      '"Rank","Candidate","Score backed by evidence (of 100)","Up to if claims hold","At the needed level (N of M)","Missing critical evidence (count)","Stage on this job","Scoring guide version","Exported at (UTC)"',
    );
    expect(out[1]).toBe('"Ranking orders attention. Nobody is rejected by it."');
    expect(out).toHaveLength(5);
    expect(out[2]).toBe(
      '"1","Sara Al Qahtani","62","78","4 of 6","1","Chosen for interview","2","2026-12-06T10:15:00.000Z"',
    );
    expect(out[3]).toContain('"2","Omar Al Suwaidi","0"');
  });

  it('Scenario: an empty ranking gives the header and the intro line only', () => {
    expect(lines(csv([]))).toHaveLength(2);
  });

  // SAFETY: mutation check: wrote the claim range (upperBound) into the backed column -> this test failed
  it('Scenario: scores keep their basis: backed in one column, the claim range in the other', () => {
    const [row] = lines(csv([sara])).slice(2);
    expect(row?.split('","').slice(2, 4)).toEqual(['62', '78']);
  });

  it('Scenario: a candidate not yet assessed reads "Not yet available", still listed with their stage', () => {
    const [row] = lines(csv([{ name: 'Huda Al Mansoori', stage: 'new', score: null }], null)).slice(2);
    expect(row).toBe(
      '"Not yet available","Huda Al Mansoori","Not yet available","Not yet available","Not yet available","Not yet available","New","Not yet available","2026-12-06T10:15:00.000Z"',
    );
  });

  it("a claims-only band reads as a range and an unnamed applicant by the screen's words", () => {
    const [row] = lines(csv([{ name: 'Unnamed applicant', stage: 'new', score: score({ rank: 3, tiedTo: 5 }) }])).slice(
      2,
    );
    expect(row?.startsWith('"3–5","Unnamed applicant"')).toBe(true);
  });

  it('escapes commas, quotes and newlines inside a cell', () => {
    const [row] = csv([{ ...sara, name: 'Sara, "the" Al\nQahtani' }])
      .split('\r\n')
      .slice(2);
    expect(row).toContain('"Sara, ""the"" Al\nQahtani"');
  });

  // SAFETY: mutation check: dropped the formula prefix from the shared cell helper -> this test failed
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\rx'])(
    'Scenario: a name starting with %j cannot run as a formula',
    (name) => {
      expect(csv([{ ...sara, name }])).toContain(`"'${name}`);
    },
  );

  it('carries no contact detail: the row type has no such field and the file holds no address', () => {
    const row: ExportRow = { ...sara };
    expect(Object.keys(row).toSorted()).toEqual(['name', 'score', 'stage']);
    expect(csv([row])).not.toMatch(/@|\+\d{6}/);
  });

  it('names the file by the job id and the UTC day only', () => {
    expect(rankingFileName(JOB, AT)).toBe(`ranking-${JOB}-2026-12-06.csv`);
  });
});
