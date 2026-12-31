import { AI_CALL_COUNTERS, type AiCallEntry } from '@credalent/workspaces';
import { describe, expect, it } from 'vitest';
import {
  aiCostView,
  aiPeriod,
  aiQualityView,
  aiReleaseView,
  parseAiAddress,
  underACent,
  usd,
  type ReleaseMoves,
  type WorkspaceCost,
  type WorkspaceQualityCalls,
  type WorkspaceReleases,
} from './ai.ts';

// AIV-P2-253: the figures of "AI quality and cost", each from counts. Synthetic workspaces only (personas.md).

const NOW = new Date('2027-01-05T10:00:00Z');
const period = aiPeriod(NOW, 30);
const [MERIDIAN, GULF] = ['0190d4a2-0000-7000-8000-0000000000a1', '0190d4a2-0000-7000-8000-0000000000a2'];
const SUFFIX = '+citations@2+untrusted@1+retry@2';
const MAP9 = 'evidence.mapToCompetency@9';
const EXPLAIN8 = 'assessment.explainRanking@8';

const calls = (over: Partial<AiCallEntry> & { task: string }): AiCallEntry => ({
  ...(Object.fromEntries(AI_CALL_COUNTERS.map((counter) => [counter, 0])) as Record<
    (typeof AI_CALL_COUNTERS)[number],
    number
  >),
  workspaceId: MERIDIAN,
  day: '2027-01-04',
  templateVersion: `${over.task}@1${SUFFIX}`,
  deployment: 'gpt-main',
  ...over,
});
const use = (rows: AiCallEntry[], firstDay = '2026-10-01') => ({
  rows,
  firstDays: [...new Set(rows.map((r) => `${r.task} ${r.templateVersion}`))].map((key) => {
    const [task = '', templateVersion = ''] = key.split(' ');
    return { task, templateVersion, firstDay };
  }),
});
const verdicts = (templateVersion: string, verdict: 'helpful' | 'not_helpful' | 'corrected', count: number) => ({
  templateVersion: `${templateVersion}${SUFFIX}`,
  deployment: 'gpt-main',
  verdict,
  reasonCode: verdict === 'helpful' ? null : ('wrong_evidence_cited' as const),
  count,
});
const quality = (over: Partial<WorkspaceQualityCalls> = {}): WorkspaceQualityCalls => ({
  id: MERIDIAN,
  name: 'Meridian Talent',
  use: use([]),
  feedback: [],
  feedbackFromBefore: [],
  ...over,
});
const release = (people: ReleaseMoves['people']): ReleaseMoves => ({
  from: { promptVersion: 'evidence.mapToCompetency@8', model: 'gpt-4.1-mini' },
  to: { promptVersion: MAP9, model: 'gpt-4.1-mini' },
  firstRunAt: new Date('2026-12-31T09:00:00Z'),
  people,
});
const moved = (compared: number, movedCount: number, notComparable = 0) => ({
  compared,
  moved: movedCount,
  up: movedCount,
  down: 0,
  notComparable,
  medianMove: 3,
  largestMove: { from: 10, to: 14 },
});
const released = (over: Partial<WorkspaceReleases> = {}): WorkspaceReleases => ({
  id: MERIDIAN,
  name: 'Meridian Talent',
  releases: [],
  overrides: [],
  ...over,
});

describe('Scenario: The page opens on the last 30 days for all workspaces', () => {
  it('counts 30 UTC days ending today, and the 30 before them', () => {
    expect(period).toMatchObject({ from: '2026-12-07', to: '2027-01-05', beforeFrom: '2026-11-07' });
    expect(period.since.toISOString()).toBe('2026-12-07T00:00:00.000Z');
    expect(aiPeriod(NOW, 7)).toMatchObject({ from: '2026-12-30', to: '2027-01-05', beforeFrom: '2026-12-23' });
  });
});

describe('Scenario Outline: An address that is not valid', () => {
  it.each([
    [{}, { days: 30, workspaceId: null }],
    [
      { days: '7', workspace: GULF },
      { days: 7, workspaceId: GULF },
    ],
    [{ days: '12' }, { days: 30, workspaceId: null }],
    [{ workspace: 'Meridian Talent' }, { days: 30, workspaceId: null }],
    [{ workspace: '0190d4a2-0000-7000-8000-00000000dead' }, { days: 30, workspaceId: null }],
  ])('%j reads as %j', (params, address) => {
    expect(parseAiAddress(params, [MERIDIAN, GULF])).toEqual(address);
  });
});

describe('Scenario: Is the AI right, by task and prompt version', () => {
  const view = aiQualityView(
    [
      quality({
        use: use([
          calls({
            task: 'assessment.explainRanking',
            templateVersion: `${EXPLAIN8}${SUFFIX}`,
            requests: 96,
            answers: 100,
            rejectedCitation: 1,
          }),
          calls({ task: 'assessment.explainRanking', templateVersion: 'none', deployment: 'none', fallbacks: 2 }),
        ]),
        feedback: [
          verdicts(EXPLAIN8, 'helpful', 36),
          verdicts(EXPLAIN8, 'not_helpful', 6),
          verdicts(EXPLAIN8, 'corrected', 4),
        ],
        // The longer read holds this period's 46 and 50 from the period before, 37 of them helpful.
        feedbackFromBefore: [
          verdicts(EXPLAIN8, 'helpful', 36 + 37),
          verdicts(EXPLAIN8, 'not_helpful', 6 + 13),
          verdicts(EXPLAIN8, 'corrected', 4),
        ],
      }),
    ],
    [released()],
    period,
    null,
  );

  it('"Helpful" reads 78 %, 36 of 46, and its change against the period before', () => {
    expect(view.helpful).toEqual({
      rate: { kind: 'percent', value: 78 },
      part: 36,
      total: 46,
      // 37 of 50 before: 74 %.
      change: { kind: 'points', value: 4 },
    });
  });

  it('the row of the prompt opens to its not helpful and corrected shares, its top reasons and the templates shown', () => {
    expect(view.rows).toEqual([
      {
        key: EXPLAIN8,
        task: 'assessment.explainRanking',
        version: '@8',
        requests: 96,
        rejected: { kind: 'percent', value: 1 },
        verdicts: 46,
        helpful: { kind: 'percent', value: 78 },
        overridden: null,
        detail: {
          rejectedSchema: 0,
          rejectedCitation: 1,
          secondAsks: 0,
          contentFiltered: 0,
          fallbacks: 2,
          notHelpful: { kind: 'percent', value: 13 },
          corrected: { kind: 'percent', value: 9 },
          reasons: [{ code: 'wrong_evidence_cited', count: 10 }],
        },
      },
    ]);
  });
});

describe('Scenario: A task nobody can rate', () => {
  it('the mapping row has no verdicts, and shows its rejected answers and overridden share', () => {
    const view = aiQualityView(
      [
        quality({
          use: use([
            calls({
              task: 'evidence.mapToCompetency',
              templateVersion: `${MAP9}${SUFFIX}`,
              requests: 210,
              answers: 200,
              rejectedSchema: 8,
            }),
          ]),
        }),
      ],
      [
        released({
          overrides: [{ promptVersion: MAP9, people: { assessed: 124, overridden: 11, interviewChanged: 2 } }],
        }),
      ],
      period,
      null,
    );
    expect(view.rows[0]).toMatchObject({
      version: '@9',
      verdicts: null,
      helpful: { kind: 'none' },
      rejected: { kind: 'percent', value: 4 },
      overridden: { kind: 'percent', value: 9 },
    });
    expect(view.overridden).toMatchObject({ rate: { kind: 'percent', value: 9 }, part: 11, total: 124 });
    expect(view.helpful.rate).toEqual({ kind: 'none' });
  });
});

describe('Scenario: Fewer than five people', () => {
  // SAFETY: mutation check: MIN_CELL set to 1 -> the verdicts test and the cost per person test failed (a release's floor
  // is the assessment module's, FEWEST_SHOWN, checked there)
  it('4 verdicts read "too few", with no count and no reasons', () => {
    const view = aiQualityView(
      [quality({ feedback: [verdicts(EXPLAIN8, 'helpful', 3), verdicts(EXPLAIN8, 'corrected', 1)] })],
      [released()],
      period,
      null,
    );
    expect(view.helpful).toMatchObject({ rate: { kind: 'few' }, part: null, total: null });
    expect(view.rows[0]).toMatchObject({ verdicts: 'few', helpful: { kind: 'few' } });
    expect(view.rows[0]?.detail.reasons).toEqual([]);
  });

  it('a workspace under the floor is "too few" in a release and left out of its sums', () => {
    const rows = aiReleaseView(
      [
        released({ releases: [release(moved(42, 18, 2))] }),
        released({ id: GULF, name: 'Gulf Talent Partners', releases: [release('too_few')] }),
      ],
      null,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      releasedOn: '2026-12-31',
      task: 'evidence.mapToCompetency',
      from: '@8',
      to: '@9',
      people: { remapped: 44, compared: 42, moved: 18, largest: { from: 10, to: 14 } },
      workspaces: [
        { name: 'Gulf Talent Partners', people: 'too_few' },
        { name: 'Meridian Talent', people: { remapped: 44, compared: 42, moved: 18, median: 3 } },
      ],
    });
    // Shown alone, the small workspace's release reads "too few", never a count.
    expect(aiReleaseView([released({ id: GULF, releases: [release('too_few')] })], GULF)[0]?.people).toBe('too_few');
  });

  it('the cost per person is withheld under 5 people-and-jobs, while requests and the total are shown', () => {
    const view = aiCostView([{ ...cost(4), id: GULF, name: 'Gulf Talent Partners' }], period, null);
    expect(view.perPerson).toEqual({ kind: 'few' });
    expect(view.costMicros).toBe(6_200_000);
    expect(view.byWorkspace[0]).toMatchObject({ requests: 210, costMicros: 6_200_000, perPerson: { kind: 'few' } });
  });
});

const cost = (assessed: number, packs = 7): WorkspaceCost => ({
  id: MERIDIAN,
  name: 'Meridian Talent',
  use: use([
    calls({
      task: 'evidence.mapToCompetency',
      requests: 200,
      inputTokens: 840_000,
      outputTokens: 105_000,
      cachedInputTokens: 260_400,
      cacheReportedInputTokens: 840_000,
      costMicros: 6_000_000,
    }),
    calls({
      task: 'evidence.parseCv',
      day: '2027-01-03',
      requests: 10,
      inputTokens: 1000,
      outputTokens: 100,
      costMicros: 200_000,
      budgetRefused: 1,
    }),
    // Before the period: not in it.
    calls({ task: 'evidence.parseCv', day: '2026-12-01', requests: 99, costMicros: 9_000_000 }),
  ]),
  assessed,
  packs,
});

describe('Scenario: The cost says it is an estimate', () => {
  it('USD 6.20 over 124 people assessed and 7 packs decided reads 0.05 a person and 0.89 a pack', () => {
    const view = aiCostView([cost(124)], period, null);
    expect(view.costMicros).toBe(6_200_000);
    expect([view.perPerson, view.perPack].map((m) => (m.kind === 'micros' ? usd(m.value) : m.kind))).toEqual([
      '0.05',
      '0.89',
    ]);
    expect(usd(view.costMicros ?? 0)).toBe('6.20');
    // 260,400 of 840,000: the calls with no cached count reported are not in the share.
    expect(view.cached).toEqual({ kind: 'percent', value: 31 });
  });

  it('lists the tasks by cost with a row per day, and the days at the budget per workspace', () => {
    const view = aiCostView([cost(124)], period, null);
    expect(view.byTask.map((r) => [r.task, r.requests, r.costMicros, r.days.map((d) => d.day)])).toEqual([
      ['evidence.mapToCompetency', 200, 6_000_000, ['2027-01-04']],
      ['evidence.parseCv', 10, 200_000, ['2027-01-03']],
    ]);
    expect(view.byWorkspace).toEqual([
      {
        id: MERIDIAN,
        name: 'Meridian Talent',
        requests: 210,
        costMicros: 6_200_000,
        perPerson: { kind: 'micros', value: 50_000 },
        budgetDays: 1,
      },
    ]);
  });
});

describe('Scenario: Choosing a period and a workspace', () => {
  it('shows only the chosen workspace', () => {
    const both = [cost(124), { ...cost(10), id: GULF, name: 'Gulf Talent Partners' }];
    expect(aiCostView(both, period, null).costMicros).toBe(12_400_000);
    expect(aiCostView(both, period, GULF)).toMatchObject({ costMicros: 6_200_000, byWorkspace: [{ id: GULF }] });
  });
});

describe('Scenario: Nothing has happened yet', () => {
  it('every figure is "none", never a zero', () => {
    const view = aiQualityView([quality()], [released()], period, null);
    for (const tile of [view.helpful, view.overridden, view.rejected, view.moved])
      expect(tile).toEqual({ rate: { kind: 'none' }, part: null, total: null, change: { kind: 'none' } });
    expect(view.rows).toEqual([]);
    const costs = aiCostView([{ ...cost(0, 0), use: use([]) }], period, null);
    expect(costs).toMatchObject({
      costMicros: null,
      perPerson: { kind: 'none' },
      perPack: { kind: 'none' },
      cached: { kind: 'none' },
      byTask: [],
      byWorkspace: [],
    });
    expect(aiReleaseView([released()], null)).toEqual([]);
  });
});

describe('Scenario: The ledger started inside the period', () => {
  it('says since when it counts, and shows no change against the period before', () => {
    const started = quality({
      use: use([calls({ task: 'evidence.parseCv', requests: 10, answers: 10, rejectedSchema: 1 })], '2027-01-02'),
    });
    const view = aiQualityView([started], [released()], period, null);
    expect(view.countedSince).toBe('2027-01-02');
    expect(view.rejected).toMatchObject({ rate: { kind: 'percent', value: 10 }, change: { kind: 'none' } });
    expect(aiCostView([{ ...cost(124), use: started.use }], period, null).countedSince).toBe('2027-01-02');
    // A ledger older than both periods needs no such line.
    expect(aiCostView([cost(124)], period, null).countedSince).toBeNull();
  });
});

describe('Scenario: A release that scores nobody again', () => {
  it('a new prompt version of another task is not listed: the ledger cannot tell a release from two versions run side by side', () => {
    // Only mapping runs make a release row; the ledger's rows of other tasks make none, whatever their versions.
    expect(aiReleaseView([released({ releases: [release(moved(42, 18))] })], null).map((r) => r.task)).toEqual([
      'evidence.mapToCompetency',
    ]);
  });
});

/** A release onto @10 on 3 Jan 2027, after the one of 31 Dec. */
const later = (people: ReleaseMoves['people'], from = 'evidence.mapToCompetency@9'): ReleaseMoves => ({
  from: { promptVersion: from, model: 'gpt-4.1-mini' },
  to: { promptVersion: 'evidence.mapToCompetency@10', model: 'gpt-4.1-mini' },
  firstRunAt: new Date('2027-01-03T09:00:00Z'),
  people,
});
/** The "Scores moved" tile for these releases of one workspace. */
const movedTile = (releases: ReleaseMoves[]) =>
  aiQualityView([quality()], [released({ releases })], period, null).moved;

describe('Scenario: After the release of 31 Dec 2026', () => {
  it('"Scores moved" is of the newest release', () => {
    expect(movedTile([release(moved(42, 18)), later(moved(20, 5))])).toMatchObject({
      rate: { kind: 'percent', value: 25 },
      part: 5,
      total: 20,
    });
  });

  // SAFETY: mutation check: returned nothing for a newest release under the floor -> this test failed
  it('a newest release no workspace may show reads "too few", never the release before it', () => {
    expect(movedTile([release(moved(42, 18)), later('too_few')])).toMatchObject({ rate: { kind: 'few' }, part: null });
  });

  it('people who skipped a version make a second row of the same release: the tile adds both', () => {
    expect(movedTile([later(moved(20, 5)), later(moved(10, 4), 'evidence.mapToCompetency@8')])).toMatchObject({
      rate: { kind: 'percent', value: 30 },
      part: 9,
      total: 30,
    });
  });
});

/** A period's mapping calls on one prompt version. */
const mappedOn = (version: number) =>
  calls({
    task: 'evidence.mapToCompetency',
    templateVersion: `evidence.mapToCompetency@${version}${SUFFIX}`,
    requests: 50,
    answers: 50,
  });

describe('Overridden', () => {
  // SAFETY: mutation check: added up every mapping version used in the period -> this test failed
  it('counts the newest mapping prompt alone: a release maps the same people again on the new version', () => {
    const view = aiQualityView(
      [quality({ use: use([mappedOn(8), mappedOn(9)]) })],
      [
        released({
          overrides: [8, 9].map((version) => ({
            promptVersion: `evidence.mapToCompetency@${version}`,
            people: { assessed: 50, overridden: 5, interviewChanged: 0 },
          })),
        }),
      ],
      period,
      null,
    );
    expect(view.overridden).toMatchObject({ rate: { kind: 'percent', value: 10 }, part: 5, total: 50 });
  });
});

describe('Scenario: The cost says it is an estimate, with a ledger that began inside the period', () => {
  // SAFETY: mutation check: divided the cost by the people and packs of the whole period whenever the ledger held rows -> this test failed
  it('gives no cost per person or per pack: the cost covers fewer days than the people and packs do', () => {
    const started = { ...cost(124), use: use(cost(124).use.rows, '2027-01-03') };
    const view = aiCostView([started], period, null);
    expect(view).toMatchObject({
      costMicros: 6_200_000,
      perPerson: { kind: 'none' },
      perPack: { kind: 'none' },
      partial: true,
    });
    expect(view.byWorkspace[0]).toMatchObject({ costMicros: 6_200_000, perPerson: { kind: 'none' } });
    expect(aiCostView([cost(124)], period, null).partial).toBe(false);
  });

  it('a period with templates shown but no request has no cost, not a cost of zero', () => {
    const fallbacks = {
      ...cost(124),
      use: use([calls({ task: 'assessment.explainRanking', templateVersion: 'none', fallbacks: 3 })]),
    };
    expect(aiCostView([fallbacks], period, null)).toMatchObject({ costMicros: null, byTask: [], byWorkspace: [] });
  });

  it('a real cost under a cent is told from none', () => {
    expect([0, 1, 4_999, 5_000].map(underACent)).toEqual([false, true, true, false]);
  });
});
