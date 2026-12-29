import { describe, expect, it } from 'vitest';
import {
  qualitySince,
  qualityView,
  rate,
  type QualityCounts,
  type WorkspaceQuality,
  lineStatus,
  qualityMonths,
  rankingView,
} from './quality.ts';

// AIV-P1-127: the Scoring quality page from per-workspace counts. Synthetic workspaces from personas.md.
const QUESTIONS = 'assessment.suggestQuestions@1';
const verdict = (
  verdictName: QualityCounts['feedback'][number]['verdict'],
  count: number,
  reasonCode: QualityCounts['feedback'][number]['reasonCode'] = null,
  templateVersion: string | null = QUESTIONS,
): QualityCounts['feedback'][number] => ({
  templateVersion,
  deployment: templateVersion && 'gpt-main',
  verdict: verdictName,
  reasonCode,
  count,
});
const gulf: WorkspaceQuality = {
  id: 'w-gulf',
  name: 'Gulf Talent Partners',
  counts: {
    feedback: [
      verdict('helpful', 36),
      verdict('not_helpful', 9, 'not_relevant_to_job'),
      verdict('corrected', 3, 'wrong_evidence_cited'),
      verdict('corrected', 2, 'claim_treated_as_evidence'),
    ],
    outcomes: [
      { outcome: 'confirmed', count: 4 },
      { outcome: 'contradicted', count: 1 },
      { outcome: 'new_evidence', count: 2 },
    ],
  },
};
const sample: WorkspaceQuality = {
  id: 'w-sample',
  name: 'Sample Logistics LLC',
  counts: { feedback: [verdict('helpful', 2, null, null), verdict('corrected', 1, 'unclear', null)], outcomes: [] },
};

describe('qualityView', () => {
  it('Scenario: Rates per prompt version: 72% helpful, 18% not helpful, 10% corrected with its reason codes', () => {
    const [row] = qualityView([gulf]).versions;
    expect(row).toMatchObject({
      templateVersion: QUESTIONS,
      deployment: 'gpt-main',
      total: 50,
      helpful: { kind: 'percent', value: 72 },
      notHelpful: { kind: 'percent', value: 18 },
      corrected: { kind: 'percent', value: 10 },
      reasons: [
        { code: 'wrong_evidence_cited', count: 3 },
        { code: 'claim_treated_as_evidence', count: 2 },
      ],
    });
  });

  it('tiles sum every workspace; interviews confirming counts confirmed out of confirmed and contradicted', () => {
    const view = qualityView([gulf, sample]);
    expect(view.helpful).toEqual({ kind: 'percent', value: 72 }); // 38 of 53
    expect(view.corrected).toEqual({ kind: 'percent', value: 11 }); // 6 of 53
    expect(view.confirming).toEqual({ kind: 'percent', value: 80 }); // 4 of 5
  });

  it('Scenario: Nothing to count yet: every tile is not yet available', () => {
    expect(qualityView([])).toMatchObject({
      helpful: { kind: 'none' },
      corrected: { kind: 'none' },
      confirming: { kind: 'none' },
      versions: [],
      workspaces: [],
    });
    expect(qualityView([{ ...gulf, counts: { ...gulf.counts, outcomes: [] } }]).confirming).toEqual({ kind: 'none' });
  });

  // SAFETY: mutation check: set MIN_CELL to 1 -> this test failed (Sample Logistics showed its count and rates)
  it('Scenario: Small numbers are hidden: 3 signals read "Too few to show", with no count', () => {
    const view = qualityView([gulf, sample]);
    expect(view.workspaces.find((w) => w.id === 'w-sample')).toEqual({
      id: 'w-sample',
      name: 'Sample Logistics LLC',
      few: true,
    });
    expect(view.versions.find((v) => v.templateVersion === null)).toMatchObject({
      total: null,
      helpful: { kind: 'few' },
      reasons: [],
    });
    expect(view.workspaces.find((w) => w.id === 'w-gulf')).toMatchObject({ few: false, signals: 57 });
  });

  it('rates round to a whole percent; under five read few, none read none', () => {
    expect(rate(2, 3)).toEqual({ kind: 'few' });
    expect(rate(0, 0)).toEqual({ kind: 'none' });
    expect(rate(1, 6)).toEqual({ kind: 'percent', value: 17 });
  });

  it('counts the last 30 days', () => {
    expect(qualitySince(new Date('2026-12-31T00:00:00Z')).toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });
});

const pct = (value: number) => ({ kind: 'percent', value }) as const;
const counted = (m: string, views: number, agreed: number) => ({ month: m, views, agreed });

describe('scoring quality by month (AIV-P5-024)', () => {
  const lines = { agreementMin: 70, overridesMax: 25, disputesMax: 2 };
  const few = { kind: 'few' } as const;
  const none = { kind: 'none' } as const;

  it('takes six Gulf months ending at this one, from the first instant of the oldest', () => {
    expect(qualityMonths(new Date('2026-11-30T21:00:00Z'))).toEqual({
      keys: ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'],
      since: new Date('2026-06-30T20:00:00Z'),
    });
  });

  it.each([
    ['agreement under the line', pct(69), pct(0), 'below'],
    ['agreement on the line', pct(70), pct(25), 'normal'],
    ['overrides over the line', pct(90), pct(26), 'below'],
    ['one measured figure, fine', none, pct(5), 'normal'],
    ['one measured figure, crossed, the other too few', few, pct(90), 'below'],
    ['too few for both', few, few, 'few'],
    ['too few for one, none for the other', none, few, 'few'],
    ['nothing at all', none, none, 'none'],
  ] as const)('%s reads %s %s as %s', (_label, agreement, overridden, status) => {
    expect(lineStatus(agreement, overridden, lines)).toBe(status);
  });

  // SAFETY: mutation check: rate() given a MIN_CELL of 0 -> this test failed ("below" for 4 views and 4 decisions)
  it('never flags a workspace on fewer than 5 views or decisions', () => {
    const view = rankingView(
      [
        {
          id: 'w',
          agreement: [{ month: '2026-12', views: 4, agreed: 0 }],
          overrides: [{ month: '2026-12', decisions: 4, overridden: 4 }],
        },
      ],
      ['2026-11', '2026-12'],
      lines,
    );
    expect(view.byWorkspace['w']).toMatchObject({ agreement: few, overridden: few, status: 'few' });
  });

  it('sums every workspace for the tiles and months, and gives the change in points', () => {
    const view = rankingView(
      [
        { id: 'a', agreement: [counted('2026-11', 10, 9), counted('2026-12', 10, 8)], overrides: [] },
        { id: 'b', agreement: [counted('2026-12', 10, 6)], overrides: [] },
      ],
      ['2026-11', '2026-12'],
      lines,
    );
    expect(view.agreement).toEqual(pct(70));
    expect(view.overridden).toEqual(none);
    expect(view.months.map((m) => m.agreement)).toEqual([pct(90), pct(70)]);
    expect(view.byWorkspace['a']?.change).toEqual({ kind: 'points', value: -10 });
    expect(view.byWorkspace['b']?.change).toEqual({ kind: 'none' });
  });
});
