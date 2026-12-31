// What a prompt or model release moved, and how often a person corrected a prompt's answers (AIV-P2-252), for the
// operator console (ADR-012 points 6 and 7). Counts only come out: never a person, a job or a score. Pure.

/** A mapping run as the evidence module hands it over: opaque ids, versions and times. */
export type RunFact = {
  id: string;
  candidateId: string;
  jobId: string;
  rubricVersionId: string;
  promptVersion: string;
  model: string;
  createdAt: Date;
  /** Null: stored before a run's sources were, so nothing can be compared with it. */
  sourceIds: readonly string[] | null;
};
/** A stored result's backed score, with what it was scored on. */
export type ScoreFact = {
  candidateId: string;
  jobId: string;
  rubricVersionId: string;
  policyVersion: number | null;
  backedScore: number;
  assessedAt: Date;
  /** The mapping run whose answer caused the result, from its audit entry; null for any other cause. */
  mappingId: string | null;
};
/** A score change a person applied after an interview. */
export type InterviewFact = { candidateId: string; jobId: string; at: Date };
/** A person's change to the evidence: an item's level, a contradiction resolved. `mappingId` null: an item no run wrote. */
export type RunChange = { mappingId: string | null; candidateId: string; at: Date };

/** A figure on fewer people than this is not shown: it would say too much about each of them. */
export const FEWEST_SHOWN = 5;

export type Version = { promptVersion: string; model: string };
export type ReleaseMoves = {
  from: Version;
  to: Version;
  /** The first run on `to` on the platform. */
  firstRunAt: Date;
  people:
    | 'too_few'
    | {
        compared: number;
        moved: number;
        up: number;
        down: number;
        /** Mapped on both, but with another source, scoring guide or scoring policy, or a person's change between. */
        notComparable: number;
        /** Of the absolute moves; null when fewer than `FEWEST_SHOWN` moved. */
        medianMove: number | null;
        /** The largest absolute move as a 5-point band ("10 to 14"), never the move itself; null when fewer than `FEWEST_SHOWN` moved. */
        largestMove: { from: number; to: number } | null;
      };
};
export type OverrideCounts = {
  promptVersion: string;
  people:
    | 'too_few'
    | {
        /** People-and-jobs mapped on this prompt version. */
        assessed: number;
        /** Those with an evidence level a person changed or a contradiction a person resolved: one each, never two. */
        overridden: number;
        /** Those whose score a person changed after an interview: new information, not a correction of the AI. */
        interviewChanged: number;
      };
};

const pairOf = (fact: { candidateId: string; jobId: string }) => `${fact.candidateId} ${fact.jobId}`;
const keyOf = (run: Version) => `${run.promptVersion} ${run.model}`;
const byTime =
  <T>(time: (value: T) => Date) =>
  (a: T, b: T) =>
    time(a).getTime() - time(b).getTime();

function grouped<T>(values: readonly T[], key: (value: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const value of values) groups.set(key(value), [...(groups.get(key(value)) ?? []), value]);
  return groups;
}

const sameSet = (a: readonly string[], b: readonly string[]) => {
  const other = new Set(b);
  return new Set(a).size === other.size && a.every((id) => other.has(id));
};

/** How long after a run starts its own assessment may store the result: the model calls, the outbox and the queue. */
const SETTLE_MS = 24 * 60 * 60 * 1000;

/**
 * Per change of prompt version or model: the people-and-jobs mapped on the one, then first on the other, and how far
 * their backed score moved. The score after is the result the new run itself caused; none means the score stood, as an
 * unchanged assessment stores no result. A pair is compared when both runs read the same sources on the same scoring
 * guide, the scores before and after used the same guide and scoring policy, a score stood before, and no person
 * changed anything between the earlier run and the new score; the rest are "not comparable", never a move. A move is
 * 1 point or more. A version that was already running on the platform before the other first ran is a rollback, not
 * a release.
 * shortcut: "the same sources" is the same source ids; a source read again under its id (a repository re-read) still
 * compares. Compare item times per source when that shows in the counts.
 * shortcut: a result the same run causes again within a day (a code reading published on it) reads as the release's;
 * store the cause on assessment.result when that shows.
 * shortcut: a run whose assessment failed reads as "stood", like one that changed nothing; so does a run whose
 * person another event scored first, in the moment between the run's storing and its own assessment.
 */
export function releaseMoves(
  runs: readonly RunFact[],
  changes: readonly RunChange[],
  scores: readonly ScoreFact[],
  interviews: readonly InterviewFact[],
  /** When each version first ran on the platform, in any workspace; without one, in this workspace. */
  firstRuns: readonly (Version & { at: Date })[] = [],
): ReleaseMoves[] {
  const pairOfRun = new Map(runs.map((run) => [run.id, pairOf(run)]));
  const scoresOf = grouped(scores, pairOf);
  // When a person changed something: the answer of a run or a score after an interview, for that person and job; an
  // item no run wrote, for the person on every job.
  const touched = grouped(
    [
      ...changes.map((c) => ({ key: (c.mappingId && pairOfRun.get(c.mappingId)) || c.candidateId, at: c.at })),
      ...interviews.map((i) => ({ key: pairOf(i), at: i.at })),
    ],
    (t) => t.key,
  );
  // When each version first ran, for anybody: a release is its first appearance on the platform.
  const firstRun = firstRunsOf(runs);
  for (const first of firstRuns) firstRun.set(keyOf(first), first.at);
  const releases = new Map<string, { from: Version; to: Version; firstRunAt: Date; moves: number[]; other: number }>();

  for (const [pair, unordered] of grouped(runs, pairOf)) {
    const ordered = unordered.toSorted(byTime((run) => run.createdAt));
    const results = (scoresOf.get(pair) ?? []).toSorted(byTime((score) => score.assessedAt));
    const seen = new Set<string>();
    ordered.forEach((run, i) => {
      const earlier = ordered[i - 1];
      const first = !seen.has(keyOf(run));
      seen.add(keyOf(run));
      // Only the pair's first run on a version: a later return to it (a rollback, then forward again) is no release.
      if (!earlier || !first || keyOf(earlier) === keyOf(run)) return;
      const [began, earlierBegan] = [firstRun.get(keyOf(run)), firstRun.get(keyOf(earlier))];
      if (!began || !earlierBegan || began < earlierBegan) return;
      const after = results.find(
        (score) => score.mappingId === run.id && score.assessedAt.getTime() - run.createdAt.getTime() <= SETTLE_MS,
      );
      // The score the new result replaced, whatever caused it: a change from another cause while the run was read is
      // not the run's. With no new result, the score in force when the run started.
      const before = after
        ? results[results.indexOf(after) - 1]
        : results.findLast((score) => score.assessedAt < run.createdAt);
      const until = after?.assessedAt ?? run.createdAt;
      const [candidateId = ''] = pair.split(' ');
      const comparable =
        earlier.rubricVersionId === run.rubricVersionId &&
        earlier.sourceIds !== null &&
        run.sourceIds !== null &&
        sameSet(earlier.sourceIds, run.sourceIds) &&
        [before, after].every((score) => !score || score.rubricVersionId === run.rubricVersionId) &&
        (!before || !after || before.policyVersion === after.policyVersion) &&
        // A first assessment always stores a result, so no score before means the person was never assessed.
        before !== undefined &&
        ![...(touched.get(pair) ?? []), ...(touched.get(candidateId) ?? [])].some(
          (t) => t.at > earlier.createdAt && t.at <= until,
        );
      const key = `${keyOf(earlier)} > ${keyOf(run)}`;
      const release = releases.get(key) ?? {
        from: { promptVersion: earlier.promptVersion, model: earlier.model },
        to: { promptVersion: run.promptVersion, model: run.model },
        firstRunAt: began,
        moves: [],
        other: 0,
      };
      releases.set(key, release);
      if (comparable) release.moves.push(((after ?? before)?.backedScore ?? 0) - (before?.backedScore ?? 0));
      else release.other++;
    });
  }

  return [...releases.values()]
    .toSorted(byTime((release) => release.firstRunAt))
    .map(({ from, to, firstRunAt, moves, other }) => {
      if (moves.length < FEWEST_SHOWN) return { from, to, firstRunAt, people: 'too_few' as const };
      const sizes = moves
        .filter((move) => move !== 0)
        .map(Math.abs)
        .toSorted((a, b) => a - b);
      const middle = sizes.length / 2;
      const largest = Math.floor((sizes.at(-1) ?? 0) / 5) * 5;
      // A median or a band of fewer moves would say how far one person moved.
      const shown = sizes.length >= FEWEST_SHOWN;
      return {
        from,
        to,
        firstRunAt,
        people: {
          compared: moves.length,
          moved: sizes.length,
          up: moves.filter((move) => move > 0).length,
          down: moves.filter((move) => move < 0).length,
          notComparable: other,
          medianMove: shown ? ((sizes[Math.floor(middle)] ?? 0) + (sizes[Math.ceil(middle) - 1] ?? 0)) / 2 : null,
          largestMove: shown ? { from: largest, to: largest + 4 } : null,
        },
      };
    });
}

/** When each prompt version and model first ran among these runs. */
function firstRunsOf(runs: readonly RunFact[]): Map<string, Date> {
  const firstRun = new Map<string, Date>();
  for (const run of runs) {
    const first = firstRun.get(keyOf(run));
    if (!first || run.createdAt < first) firstRun.set(keyOf(run), run.createdAt);
  }
  return firstRun;
}

/**
 * Per mapping prompt version: the people-and-jobs mapped on it, those whose answer a person corrected (a level changed
 * or a contradiction resolved on a run of that version), and, apart, those whose score a person changed after an
 * interview while a run of that version was their latest.
 */
export function overrideCounts(
  runs: readonly RunFact[],
  changes: readonly RunChange[],
  interviews: readonly InterviewFact[],
): OverrideCounts[] {
  const byId = new Map(runs.map((run) => [run.id, run]));
  const runsOf = grouped(runs, pairOf);
  const counts = new Map<string, { assessed: Set<string>; overridden: Set<string>; interviewChanged: Set<string> }>();
  const of = (promptVersion: string) => {
    const found = counts.get(promptVersion) ?? {
      assessed: new Set(),
      overridden: new Set(),
      interviewChanged: new Set(),
    };
    counts.set(promptVersion, found);
    return found;
  };
  for (const run of runs) of(run.promptVersion).assessed.add(pairOf(run));
  for (const change of changes) {
    const run = change.mappingId ? byId.get(change.mappingId) : undefined;
    if (run) of(run.promptVersion).overridden.add(pairOf(run));
  }
  for (const interview of interviews) {
    const latest = (runsOf.get(pairOf(interview)) ?? [])
      .toSorted(byTime((run) => run.createdAt))
      .findLast((run) => run.createdAt <= interview.at);
    if (latest) of(latest.promptVersion).interviewChanged.add(pairOf(interview));
  }
  return [...counts]
    .toSorted(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
    .map(([promptVersion, { assessed, overridden, interviewChanged }]) => ({
      promptVersion,
      people:
        assessed.size < FEWEST_SHOWN
          ? ('too_few' as const)
          : { assessed: assessed.size, overridden: overridden.size, interviewChanged: interviewChanged.size },
    }));
}
