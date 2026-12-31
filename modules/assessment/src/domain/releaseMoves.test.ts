import { describe, expect, it } from 'vitest';
import {
  overrideCounts,
  releaseMoves,
  type InterviewFact,
  type RunChange,
  type RunFact,
  type ScoreFact,
} from './releaseMoves.ts';

// AIV-P2-252: what a release moved and how often a person corrected a prompt, as counts. Synthetic ids only.

const JOB = 'job-1';
const day = (n: number, hour = 9) => new Date(Date.UTC(2027, 0, n, hour));
const V8 = { promptVersion: 'evidence.mapToCompetency@8', model: 'gpt-4.1-mini' };
const V9 = { promptVersion: 'evidence.mapToCompetency@9', model: 'gpt-4.1-mini' };

const run = (candidateId: string, version: typeof V8, at: Date, over: Partial<RunFact> = {}): RunFact => ({
  id: `${candidateId}-${version.promptVersion}-${at.getTime()}`,
  candidateId,
  jobId: JOB,
  rubricVersionId: 'rubric-1',
  ...version,
  createdAt: at,
  sourceIds: ['cv', 'repo'],
  ...over,
});
const score = (candidateId: string, backedScore: number, at: Date, over: Partial<ScoreFact> = {}): ScoreFact => ({
  candidateId,
  jobId: JOB,
  rubricVersionId: 'rubric-1',
  policyVersion: 3,
  backedScore,
  assessedAt: at,
  mappingId: null,
  ...over,
});
const change = (mappingId: string | null, at: Date, candidateId = 'person-0'): RunChange => ({
  mappingId,
  candidateId,
  at,
});

/** `count` people mapped on @8 (day 1, scored `from`) and on @9 (day 5, scored `to(i)`). */
function released(count: number, from: number, to: (i: number) => number) {
  const people = Array.from({ length: count }, (_, i) => `person-${i}`);
  return {
    runs: people.flatMap((p) => [run(p, V8, day(1)), run(p, V9, day(5))]),
    // The score after is the result the @9 run itself caused.
    scores: people.flatMap((p, i) => [
      score(p, from, day(1, 10)),
      score(p, to(i), day(5, 10), { mappingId: run(p, V9, day(5)).id }),
    ]),
  };
}
const only = (moves: ReturnType<typeof releaseMoves>) => {
  expect(moves).toHaveLength(1);
  return moves[0];
};

describe('Scenario: What moved after a release', () => {
  it('counts 42 compared and 18 moved, with the median and the largest move as a band, and no id or score', () => {
    // 18 move: 10 up by 3, 7 down by 6, 1 up by 12; 24 keep their score.
    const { runs, scores } = released(42, 50, (i) => (i < 10 ? 53 : i < 17 ? 44 : i === 17 ? 62 : 50));
    const release = only(releaseMoves(runs, [], scores, []));
    expect(release).toEqual({
      from: V8,
      to: V9,
      firstRunAt: day(5),
      people: {
        compared: 42,
        moved: 18,
        up: 11,
        down: 7,
        notComparable: 0,
        medianMove: 3,
        largestMove: { from: 10, to: 14 },
      },
    });
    expect(JSON.stringify(release)).not.toMatch(/person-|job-1|"backedScore"/);
  });

  it('reads a person with no result after the new run as not moved: an unchanged assessment stores none', () => {
    const { runs, scores } = released(5, 40, () => 40);
    const release = only(
      releaseMoves(
        runs,
        [],
        scores.filter((s) => s.assessedAt < day(5)),
        [],
      ),
    );
    expect(release?.people).toMatchObject({ compared: 5, moved: 0, medianMove: null, largestMove: null });
  });

  it('takes the median of an even number of moves as the mean of the middle two', () => {
    const { runs, scores } = released(7, 20, (i) => 20 + ([0, 1, 2, 2, 4, 5, 9][i] ?? 0)); // moves 1, 2, 2, 4, 5, 9
    expect(only(releaseMoves(runs, [], scores, []))?.people).toMatchObject({
      moved: 6,
      medianMove: 3,
      largestMove: { from: 5, to: 9 },
    });
  });

  it('counts a change of model as a release of its own, and a return to an earlier version as none', () => {
    const base = released(5, 30, () => 35);
    const mini = { ...V9, model: 'gpt-4.1' };
    const runs = [
      ...base.runs,
      ...base.runs.filter((r) => r.promptVersion === V9.promptVersion).map((r) => run(r.candidateId, mini, day(8))),
      // Back on @8: these people were on it before.
      ...base.runs.filter((r) => r.promptVersion === V9.promptVersion).map((r) => run(r.candidateId, V8, day(9))),
    ];
    expect(releaseMoves(runs, [], base.scores, []).map((r) => [r.from, r.to])).toEqual([
      [V8, V9],
      [V9, mini],
    ]);
  });
});

describe('Scenario: Only what the release itself moved is a move', () => {
  // SAFETY: mutation check: took the first result at or after the run, whatever caused it -> the first two tests failed
  // SAFETY: mutation check: dropped the time bound on the result a run caused -> the second test failed
  it('a later score from another cause, with no new run, leaves the person not moved', async () => {
    const { runs, scores } = released(6, 50, () => 50);
    const stood = scores.filter((s) => s.assessedAt < day(5));
    // Day 25: a reviewed work sample re-scores everyone to 80. No mapping run caused it.
    const later = runs
      .filter((r) => r.promptVersion === V9.promptVersion)
      .map((r) => score(r.candidateId, 80, day(25)));
    expect(only(releaseMoves(runs, [], [...stood, ...later], []))?.people).toMatchObject({ compared: 6, moved: 0 });
  });

  it('a later score the same run is named for (a code reading published on it) is no move either', () => {
    const { runs, scores } = released(6, 50, () => 50);
    const stood = scores.filter((s) => s.assessedAt < day(5));
    const later = runs
      .filter((r) => r.promptVersion === V9.promptVersion)
      .map((r) => score(r.candidateId, 80, day(25), { mappingId: r.id }));
    expect(only(releaseMoves(runs, [], [...stood, ...later], []))?.people).toMatchObject({ compared: 6, moved: 0 });
  });

  // SAFETY: mutation check: took the score before as the last one before the run started -> this test failed
  it("measures the run's own move: a score another cause stored while the run was read is where it starts", () => {
    const { runs, scores } = released(6, 50, () => 81);
    // A minute into each run a reviewed work sample scores the person 80; the run's own result then says 81.
    const between = runs
      .filter((r) => r.promptVersion === V9.promptVersion)
      .map((r) => score(r.candidateId, 80, new Date(day(5).getTime() + 60_000)));
    expect(only(releaseMoves(runs, [], [...scores, ...between], []))?.people).toMatchObject({
      compared: 6,
      moved: 6,
      medianMove: 1,
      largestMove: { from: 0, to: 4 },
    });
  });

  // SAFETY: mutation check: removed the `before !== undefined` term -> this test failed
  it('a new score with none stored before it is not comparable: the earlier assessment may have failed', () => {
    const { runs, scores } = released(6, 0, () => 60);
    expect(
      releaseMoves(
        runs,
        [],
        scores.filter((s) => s.assessedAt >= day(5)),
        [],
      ),
    ).toEqual([{ from: V8, to: V9, firstRunAt: day(5), people: 'too_few' }]);
    // With nothing stored at all the people were never assessed: a first assessment always stores a result.
    expect(only(releaseMoves(runs, [], [], []))?.people).toBe('too_few');
  });

  // SAFETY: mutation check: removed the `began < earlierBegan` return -> this test failed
  it('people mapped on the new version first and then on the old one (a rollback) are no release', () => {
    const base = released(5, 50, () => 55);
    const late = ['late-0', 'late-1', 'late-2', 'late-3', 'late-4'].flatMap((p) => [
      run(p, V9, day(6)),
      run(p, V8, day(7)),
    ]);
    expect(releaseMoves([...base.runs, ...late], [], base.scores, []).map((r) => [r.from, r.to])).toEqual([[V8, V9]]);
  });

  // SAFETY: mutation check: ignored the platform's first runs handed in -> this test failed
  it('a workspace that first ran the new version, then the old one, shows no release: the platform ran the old one first', () => {
    const here = ['p-0', 'p-1', 'p-2', 'p-3', 'p-4'].flatMap((p) => [run(p, V9, day(6)), run(p, V8, day(7))]);
    const platform = [
      { ...V8, at: day(1) },
      { ...V9, at: day(5) },
    ];
    expect(releaseMoves(here, [], [], [], platform)).toEqual([]);
    // And a workspace whose first run of all was on the new version still shows the real release, dated by the platform.
    const base = released(5, 50, () => 55);
    const mixed = [run('early-bird', V9, day(1, 8)), ...base.runs];
    expect(releaseMoves(mixed, [], base.scores, [], platform).map((r) => [r.from, r.to, r.firstRunAt])).toEqual([
      [V8, V9, day(5)],
    ]);
  });

  it('dates a release by the first run on the version for anybody, a newcomer included', () => {
    const base = released(5, 50, () => 55);
    expect(only(releaseMoves([...base.runs, run('newcomer', V9, day(4))], [], base.scores, []))?.firstRunAt).toEqual(
      day(4),
    );
  });

  // SAFETY: mutation check: showed the median and the band for any number of moves -> this test failed
  it('gives no median and no band when fewer than 5 moved: they would say how far one person moved', () => {
    const { runs, scores } = released(6, 50, (i) => (i === 0 ? 62 : 50));
    expect(only(releaseMoves(runs, [], scores, []))?.people).toEqual({
      compared: 6,
      moved: 1,
      up: 1,
      down: 0,
      notComparable: 0,
      medianMove: null,
      largestMove: null,
    });
  });
});

describe('Scenario: A new source is not a release effect', () => {
  const base = released(6, 50, () => 60);
  const first = 'person-0';
  const second = (over: Partial<RunFact>) =>
    base.runs.map((r) => (r.candidateId === first && r.promptVersion === V9.promptVersion ? { ...r, ...over } : r));
  const counts = (
    runs: RunFact[],
    changes: RunChange[] = [],
    scores: ScoreFact[] = base.scores,
    interviews: InterviewFact[] = [],
  ) => only(releaseMoves(runs, changes, scores, interviews))?.people;

  it('compares all six when nothing else changed', () => {
    expect(counts(base.runs)).toMatchObject({ compared: 6, moved: 6, notComparable: 0 });
  });

  // SAFETY: mutation check: removed the sameSet(earlier.sourceIds, run.sourceIds) term -> 'a new source' and 'a source gone' failed
  // (and tests/integration ops-releases.test.ts: the release counts and the "not comparable" case)
  it.each([
    ['a new source', second({ sourceIds: ['cv', 'repo', 'reference'] })],
    ['a source gone', second({ sourceIds: ['cv'] })],
    ['a new scoring guide', second({ rubricVersionId: 'rubric-2' })],
    [
      'an earlier run stored without its sources',
      base.runs.map((r) =>
        r.candidateId === first && r.promptVersion === V8.promptVersion ? { ...r, sourceIds: null } : r,
      ),
    ],
  ])('%s leaves the pair out of the compared and the moved', (_, runs) => {
    expect(counts(runs)).toMatchObject({ compared: 5, moved: 5, notComparable: 1 });
  });

  // SAFETY: mutation check: replaced the check of a person's change between the runs with `true` -> this test and the interview one failed
  // SAFETY: mutation check: left changes to items no run wrote out of that check -> this test failed
  it("a person's change to the evidence between the runs leaves the pair out", () => {
    const earlier = base.runs.find((r) => r.candidateId === first && r.promptVersion === V8.promptVersion);
    expect(counts(base.runs, [change(earlier?.id ?? '', day(3))])).toMatchObject({
      compared: 5,
      notComparable: 1,
    });
    // A level changed on an item no run wrote counts for the person, whatever the job.
    expect(counts(base.runs, [change(null, day(3))])).toMatchObject({ compared: 5, notComparable: 1 });
    expect(counts(base.runs, [change(null, day(3), 'someone-else')])).toMatchObject({ compared: 6 });
    // Before the earlier run, it is part of both scores.
    expect(counts(base.runs, [change(earlier?.id ?? '', day(1, 8))])).toMatchObject({ compared: 6 });
  });

  it('a score a person changed after an interview between the runs, or as the new score, leaves the pair out', () => {
    expect(counts(base.runs, [], base.scores, [{ candidateId: first, jobId: JOB, at: day(3) }])).toMatchObject({
      compared: 5,
      notComparable: 1,
    });
    expect(counts(base.runs, [], base.scores, [{ candidateId: first, jobId: JOB, at: day(5, 10) }])).toMatchObject({
      compared: 5,
      notComparable: 1,
    });
    // After the new score, it changes neither.
    expect(counts(base.runs, [], base.scores, [{ candidateId: first, jobId: JOB, at: day(7) }])).toMatchObject({
      compared: 6,
    });
  });

  it('a score under another scoring policy or guide leaves the pair out', () => {
    const rescored = (over: Partial<ScoreFact>) =>
      base.scores.map((s) => (s.candidateId === first && s.assessedAt >= day(5) ? { ...s, ...over } : s));
    expect(counts(base.runs, [], rescored({ policyVersion: 4 }))).toMatchObject({ compared: 5, notComparable: 1 });
    expect(counts(base.runs, [], rescored({ rubricVersionId: 'rubric-2' }))).toMatchObject({ compared: 5 });
  });
});

describe('Scenario: Too few people', () => {
  // SAFETY: mutation check: FEWEST_SHOWN set to 1 -> this test, the next and the overrides' "fewer than 5" failed
  it('returns "too few" for 4 compared people, with no count of moves, median or band', () => {
    const { runs, scores } = released(4, 50, () => 70);
    expect(only(releaseMoves(runs, [], scores, []))).toEqual({
      from: V8,
      to: V9,
      firstRunAt: day(5),
      people: 'too_few',
    });
  });

  it('counts the compared, not the mapped: 6 mapped with 2 not comparable is too few', () => {
    const { runs, scores } = released(6, 50, () => 70);
    const two = runs.map((r, i) =>
      i < 4 && r.promptVersion === V9.promptVersion ? { ...r, sourceIds: ['other'] } : r,
    );
    expect(only(releaseMoves(two, [], scores, []))?.people).toBe('too_few');
  });
});

describe('Scenario: Overrides are tied to the prompt that wrote the answer', () => {
  const { runs } = released(5, 0, () => 0);
  const nine = runs.find((r) => r.candidateId === 'person-0' && r.promptVersion === V9.promptVersion);

  it('counts a level change and a resolved contradiction for one person and job once, on the run version', () => {
    // And a level changed on an item no run wrote: no prompt version's answer was corrected.
    const changes = [change(nine?.id ?? '', day(6)), change(nine?.id ?? '', day(7)), change(null, day(7), 'person-3')];
    expect(overrideCounts(runs, changes, [])).toEqual([
      { promptVersion: V8.promptVersion, people: { assessed: 5, overridden: 0, interviewChanged: 0 } },
      { promptVersion: V9.promptVersion, people: { assessed: 5, overridden: 1, interviewChanged: 0 } },
    ]);
  });

  it('counts a score changed after an interview apart, under the version in force then', () => {
    const interviews = [
      { candidateId: 'person-1', jobId: JOB, at: day(3) },
      { candidateId: 'person-2', jobId: JOB, at: day(6) },
    ];
    expect(overrideCounts(runs, [], interviews).map((c) => c.people)).toEqual([
      { assessed: 5, overridden: 0, interviewChanged: 1 },
      { assessed: 5, overridden: 0, interviewChanged: 1 },
    ]);
  });

  it('shows nothing for a version fewer than 5 people-and-jobs were mapped on', () => {
    expect(overrideCounts(runs.slice(0, 8), [], [])).toEqual([
      { promptVersion: V8.promptVersion, people: 'too_few' },
      { promptVersion: V9.promptVersion, people: 'too_few' },
    ]);
  });
});
