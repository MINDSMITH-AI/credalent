// "AI quality and cost" in the operator console (AIV-P2-253, ADR-012): what the AI ledger, the verdicts on AI output and
// the release read say, per workspace and summed. Pure: no React, no I/O (ADR-003). Counts and rates only; never a
// candidate, recruiter, job or text. The types mirror the workspaces and assessment modules' counts: console code
// imports no candidate-bearing module (architecture rule `ops-metadata-contracts-only`); server/operator.ts hands them over.

import type { AiCallEntry, AiCallUse } from '@credalent/workspaces';
import { MIN_CELL, rate, type QualityCounts, type QualityReason, type Rate } from './quality.ts';

export const AI_DAYS = [7, 30, 90] as const;
export type AiDays = (typeof AI_DAYS)[number];
export type AiAddress = { days: AiDays; workspaceId: string | null };

/** The page's address: anything not valid falls back (30 days, all workspaces). An opaque id, never a name. */
export function parseAiAddress(
  params: { days?: string | undefined; workspace?: string | undefined },
  workspaceIds: readonly string[],
): AiAddress {
  return {
    days: AI_DAYS.find((days) => String(days) === params.days) ?? 30,
    workspaceId: workspaceIds.find((id) => id === params.workspace) ?? null,
  };
}

const DAY = 86_400_000;
const dayOf = (at: Date) => at.toISOString().slice(0, 10);

/**
 * The period shown: `days` UTC days ending today ("today so far"), and the same number of days before it. UTC because
 * the token budget, the ledger and the audit log count by UTC day.
 */
export function aiPeriod(now: Date, days: AiDays) {
  const today = Date.parse(dayOf(now));
  const since = new Date(today - (days - 1) * DAY);
  const before = new Date(since.getTime() - days * DAY);
  return { from: dayOf(since), to: dayOf(now), beforeFrom: dayOf(before), since, before };
}
export type AiPeriod = ReturnType<typeof aiPeriod>;

/** A share that names nobody (requests, answers, tokens): shown from any count. */
const share = (part: number, total: number): Rate =>
  total === 0 ? { kind: 'none' } : { kind: 'percent', value: Math.round((part / total) * 100) };

/** This period against the one before, in points; "none" when either has nothing to show. */
export type Change = { kind: 'none' } | { kind: 'points'; value: number };
const change = (now: Rate, was: Rate): Change =>
  now.kind === 'percent' && was.kind === 'percent'
    ? { kind: 'points', value: now.value - was.value }
    : { kind: 'none' };

/** A tile: its rate, the counts behind it (null while there is nothing or too few to show), and its change. */
export type Tile = { rate: Rate; part: number | null; total: number | null; change: Change };
const tile = (value: Rate, part: number, total: number, was?: Rate): Tile => ({
  rate: value,
  part: value.kind === 'percent' ? part : null,
  total: value.kind === 'percent' ? total : null,
  change: was ? change(value, was) : { kind: 'none' },
});

/** `evidence.mapToCompetency@9` from the template version as sent (`…@9+citations@2+…`); `task` is the part before `@`. */
export const promptOf = (templateVersion: string) => templateVersion.split('+')[0] ?? templateVersion;
const taskOf = (prompt: string) => prompt.split('@')[0] ?? prompt;
/** The task whose release re-maps everyone in play (AIV-P1-744): its score effect comes from the mapping runs. */
export const MAPPING_TASK = 'evidence.mapToCompetency';

type Feedback = QualityCounts['feedback'];
/** What one release moved in one workspace, as the assessment module counts it (`ReleaseMoves`). */
export type ReleaseMoves = {
  from: { promptVersion: string; model: string };
  to: { promptVersion: string; model: string };
  firstRunAt: Date;
  people:
    | 'too_few'
    | {
        compared: number;
        moved: number;
        up: number;
        down: number;
        notComparable: number;
        medianMove: number | null;
        largestMove: { from: number; to: number } | null;
      };
};
/** How often a person corrected a prompt version's answers in one workspace (`OverrideCounts`). */
export type OverrideCounts = {
  promptVersion: string;
  people: 'too_few' | { assessed: number; overridden: number; interviewChanged: number };
};
export type WorkspaceReleases = { id: string; name: string; releases: ReleaseMoves[]; overrides: OverrideCounts[] };
export type WorkspaceCalls = { id: string; name: string; use: AiCallUse };
export type WorkspaceQualityCalls = WorkspaceCalls & { feedback: Feedback; feedbackFromBefore: Feedback };
export type WorkspaceCost = WorkspaceCalls & { assessed: number; packs: number };

const only = <T extends { id: string }>(all: readonly T[], workspaceId: string | null) =>
  workspaceId ? all.filter((workspace) => workspace.id === workspaceId) : [...all];

const sum = <T>(rows: readonly T[], of: (row: T) => number) => rows.reduce((n, row) => n + of(row), 0);
const rejectedOf = (row: AiCallEntry) => row.rejectedSchema + row.rejectedCitation;
const verdictCount = (rows: Feedback, verdict?: string) =>
  sum(
    rows.filter((r) => !verdict || r.verdict === verdict),
    (r) => r.count,
  );
const helpfulRate = (rows: Feedback) => rate(verdictCount(rows, 'helpful'), verdictCount(rows));

/** The first day the ledger counted anything in these workspaces; null while it is empty. */
const firstLedgerDay = (all: readonly WorkspaceCalls[]) =>
  all
    .flatMap((w) => w.use.firstDays.map((f) => f.firstDay))
    .toSorted()
    .at(0) ?? null;

/**
 * The ledger's first day when it started inside the period or the one before: the page then says "Counted since" and
 * shows no change against the period before, which the ledger did not cover in full.
 */
const countedSince = (all: readonly WorkspaceCalls[], period: AiPeriod) => {
  const first = firstLedgerDay(all);
  return first !== null && first > period.beforeFrom ? first : null;
};

export type QualityRow = {
  key: string;
  task: string;
  /** `@9`. A task with fallbacks only has no row: a fallback has no version. */
  version: string;
  requests: number;
  rejected: Rate;
  /** How many verdicts; null where the task cannot be rated or has none, 'few' under the floor. */
  verdicts: number | 'few' | null;
  helpful: Rate;
  /** Null: no person corrects this task's answers, so the cell is an em dash. */
  overridden: Rate | null;
  detail: {
    rejectedSchema: number;
    rejectedCitation: number;
    secondAsks: number;
    contentFiltered: number;
    /** Templates shown in place of an answer, for the task (a fallback has no version). */
    fallbacks: number;
    notHelpful: Rate;
    corrected: Rate;
    reasons: { code: QualityReason; count: number }[];
  };
};
export type QualityView = {
  helpful: Tile;
  overridden: Tile;
  rejected: Tile;
  /** Of the newest release: 'few' when no workspace may show it. */
  moved: Tile;
  rows: QualityRow[];
  countedSince: string | null;
};

/** People-and-jobs a person corrected over those mapped, for these prompt versions, from the workspaces that may show it. */
function overriddenOf(releases: readonly WorkspaceReleases[], versions: ReadonlySet<string>) {
  const counts = releases.flatMap((w) => w.overrides.filter((o) => versions.has(o.promptVersion)));
  const shown = counts.flatMap((o) => (o.people === 'too_few' ? [] : [o.people]));
  const [part, total] = [sum(shown, (p) => p.overridden), sum(shown, (p) => p.assessed)];
  // Workspaces under the floor are left out; when only such workspaces mapped anyone, the figure is withheld.
  const value: Rate = shown.length === 0 && counts.length > 0 ? { kind: 'few' } : rate(part, total);
  return { value, part, total };
}

/** Section 1, "Is the AI right": the four tiles and one row per task and prompt version. */
export function aiQualityView(
  quality: readonly WorkspaceQualityCalls[],
  releases: readonly WorkspaceReleases[] | null,
  period: AiPeriod,
  workspaceId: string | null,
): QualityView {
  const shown = only(quality, workspaceId);
  const since = countedSince(shown, period);
  const calls = shown.flatMap((w) => w.use.rows);
  const [now, was] = [calls.filter((r) => r.day >= period.from), calls.filter((r) => r.day < period.from)];
  const feedback = shown.flatMap((w) => w.feedback);
  // The earlier read covers both periods: what is not in this one was given in the one before.
  const earlier = verdictsBefore(
    shown.flatMap((w) => w.feedbackFromBefore),
    feedback,
  );
  const rejectedRate = (rows: readonly AiCallEntry[]) =>
    share(
      sum(rows, rejectedOf),
      sum(rows, (r) => r.answers),
    );
  const released = releases && only(releases, workspaceId);

  const keys = new Map<string, { task: string; prompt: string }>();
  for (const row of now) {
    if (row.templateVersion === 'none') continue;
    const prompt = promptOf(row.templateVersion);
    keys.set(prompt, { task: row.task, prompt });
  }
  for (const row of feedback)
    if (row.templateVersion) {
      const prompt = promptOf(row.templateVersion);
      keys.set(prompt, { task: taskOf(prompt), prompt });
    }
  const rows = [...keys.values()]
    .map(({ task, prompt }): QualityRow => {
      const mine = now.filter((r) => r.templateVersion !== 'none' && promptOf(r.templateVersion) === prompt);
      const rated = feedback.filter((r) => r.templateVersion && promptOf(r.templateVersion) === prompt);
      const total = verdictCount(rated);
      const few = total > 0 && total < MIN_CELL;
      return {
        key: prompt,
        task,
        version: `@${prompt.split('@')[1] ?? ''}`,
        requests: sum(mine, (r) => r.requests),
        rejected: rejectedRate(mine),
        verdicts: total === 0 ? null : few ? 'few' : total,
        helpful: helpfulRate(rated),
        overridden: task === MAPPING_TASK && released ? overriddenOf(released, new Set([prompt])).value : null,
        detail: {
          rejectedSchema: sum(mine, (r) => r.rejectedSchema),
          rejectedCitation: sum(mine, (r) => r.rejectedCitation),
          secondAsks: sum(mine, (r) => r.secondAsks),
          contentFiltered: sum(mine, (r) => r.contentFiltered),
          fallbacks: sum(
            now.filter((r) => r.task === task),
            (r) => r.fallbacks,
          ),
          notHelpful: rate(verdictCount(rated, 'not_helpful'), total),
          corrected: rate(verdictCount(rated, 'corrected'), total),
          reasons: few ? [] : topReasons(rated),
        },
      };
    })
    .toSorted((a, b) => b.requests - a.requests || a.key.localeCompare(b.key));

  // The newest mapping prompt used in the period, alone: a release maps the same people again on the new version, so
  // adding versions up would count a person once for each.
  const newest = rows
    .filter((r) => r.task === MAPPING_TASK)
    .map((r) => r.key)
    .toSorted((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    .at(0);
  const overridden = released && newest ? overriddenOf(released, new Set([newest])) : null;
  const latest = released ? latestMoves(aiReleaseView(released, null)) : null;
  return {
    helpful: tile(
      helpfulRate(feedback),
      verdictCount(feedback, 'helpful'),
      verdictCount(feedback),
      helpfulRate(earlier),
    ),
    overridden: overridden ? tile(overridden.value, overridden.part, overridden.total) : tile({ kind: 'none' }, 0, 0),
    rejected: tile(
      rejectedRate(now),
      sum(now, rejectedOf),
      sum(now, (r) => r.answers),
      since ? undefined : rejectedRate(was),
    ),
    moved:
      latest === 'few'
        ? tile({ kind: 'few' }, 0, 0)
        : latest
          ? tile(rate(latest.moved, latest.compared), latest.moved, latest.compared)
          : tile({ kind: 'none' }, 0, 0),
    rows,
    countedSince: since,
  };
}

/** The verdicts of the period before: those of the longer read, less this period's, per version, verdict and reason. */
function verdictsBefore(fromBefore: Feedback, current: Feedback): Feedback {
  const key = (r: Feedback[number]) => `${r.templateVersion} ${r.deployment} ${r.verdict} ${r.reasonCode}`;
  const now = new Map<string, number>();
  for (const row of current) now.set(key(row), (now.get(key(row)) ?? 0) + row.count);
  const left = new Map<string, Feedback[number]>();
  for (const row of fromBefore) {
    const kept = left.get(key(row));
    left.set(key(row), { ...row, count: (kept?.count ?? 0) + row.count });
  }
  return [...left].flatMap(([k, row]) => {
    const count = row.count - (now.get(k) ?? 0);
    return count > 0 ? [{ ...row, count }] : [];
  });
}

/** The three reason codes given most often with "corrected" or "not helpful". */
function topReasons(rows: Feedback): { code: QualityReason; count: number }[] {
  const counts = new Map<QualityReason, number>();
  for (const row of rows) if (row.reasonCode) counts.set(row.reasonCode, (counts.get(row.reasonCode) ?? 0) + row.count);
  return [...counts]
    .map(([code, count]) => ({ code, count }))
    .toSorted((a, b) => b.count - a.count || a.code.localeCompare(b.code))
    .slice(0, 3);
}

/** A workspace's people for one release: withheld under the floor of 5 compared. */
export type ReleasePeople =
  | 'too_few'
  | {
      remapped: number;
      compared: number;
      moved: number;
      median: number | null;
      largest: { from: number; to: number } | null;
    };
export type ReleaseRow = {
  key: string;
  /** The UTC day the version first ran on the platform. */
  releasedOn: string;
  task: string;
  from: string;
  to: string;
  /** Summed over the workspaces that may show it; 'too_few' when none may. */
  people:
    { remapped: number; compared: number; moved: number; largest: { from: number; to: number } | null } | 'too_few';
  workspaces: { id: string; name: string; people: ReleasePeople }[];
};

const releaseKey = (r: ReleaseMoves) => `${r.from.promptVersion} ${r.from.model} > ${r.to.promptVersion} ${r.to.model}`;
/** `@8` and `@9` for a new prompt; the model names when only the model changed. */
const versionLabels = (r: ReleaseMoves) =>
  r.from.promptVersion === r.to.promptVersion
    ? { from: r.from.model, to: r.to.model }
    : { from: `@${r.from.promptVersion.split('@')[1] ?? ''}`, to: `@${r.to.promptVersion.split('@')[1] ?? ''}` };

const peopleOf = (people: ReleaseMoves['people']): ReleasePeople =>
  people === 'too_few'
    ? 'too_few'
    : {
        remapped: people.compared + people.notComparable,
        compared: people.compared,
        moved: people.moved,
        median: people.medianMove,
        largest: people.largestMove,
      };

/**
 * Moved over compared for the newest release: every row released that day onto that version (people who skipped a
 * version make a second row), over the workspaces that may show them. 'few' when none may; null with no release.
 */
function latestMoves(rows: readonly ReleaseRow[]): { moved: number; compared: number } | 'few' | null {
  const latest = rows.at(0);
  if (!latest) return null;
  const shown = rows
    .filter((row) => row.releasedOn === latest.releasedOn && row.to === latest.to)
    .flatMap((row) => (row.people === 'too_few' ? [] : [row.people]));
  return shown.length === 0 ? 'few' : { moved: sum(shown, (p) => p.moved), compared: sum(shown, (p) => p.compared) };
}

/**
 * "After a release": each change of the mapping prompt or model with what it moved, newest first. Every release is
 * listed, whatever period is shown: it is dated by its first run, and its figures are of the people it re-mapped.
 * A new prompt version of any other task is not listed: such a task scores nobody again, and the ledger cannot tell a
 * release from two versions that run side by side (a pasted summary and a transcript) or from a rollback.
 */
export function aiReleaseView(releases: readonly WorkspaceReleases[], workspaceId: string | null): ReleaseRow[] {
  const byKey = new Map<string, { release: ReleaseMoves; workspaces: ReleaseRow['workspaces'] }>();
  for (const workspace of only(releases, workspaceId))
    for (const release of workspace.releases) {
      const found = byKey.get(releaseKey(release)) ?? { release, workspaces: [] };
      byKey.set(releaseKey(release), found);
      found.workspaces.push({ id: workspace.id, name: workspace.name, people: peopleOf(release.people) });
    }
  return [...byKey]
    .map(([key, { release, workspaces }]): ReleaseRow => {
      const shown = workspaces.flatMap((w) => (w.people === 'too_few' ? [] : [w.people]));
      const bands = shown.flatMap((p) => (p.largest ? [p.largest] : [])).toSorted((a, b) => b.from - a.from);
      return {
        key,
        releasedOn: dayOf(release.firstRunAt),
        task: MAPPING_TASK,
        ...versionLabels(release),
        people:
          shown.length === 0
            ? 'too_few'
            : {
                remapped: sum(shown, (p) => p.remapped),
                compared: sum(shown, (p) => p.compared),
                moved: sum(shown, (p) => p.moved),
                largest: bands.at(0) ?? null,
              },
        workspaces: workspaces.toSorted((a, b) => a.name.localeCompare(b.name)),
      };
    })
    .toSorted((a, b) => b.releasedOn.localeCompare(a.releasedOn) || a.key.localeCompare(b.key));
}

/** An amount in USD micros, or why there is none: nothing counted yet, or too few people to divide by. */
export type Money = { kind: 'none' } | { kind: 'few' } | { kind: 'micros'; value: number };
const per = (micros: number, count: number, floor = 1): Money =>
  count === 0 || micros === 0
    ? { kind: 'none' }
    : count < floor
      ? { kind: 'few' }
      : { kind: 'micros', value: Math.round(micros / count) };

/** A real cost too small for two decimals: shown as "under USD 0.01", never as free. */
export const underACent = (micros: number) => micros > 0 && micros < 5_000;

/** USD with two decimals from micro-dollars: 6,200,000 is "6.20". The page adds "USD". */
export const usd = (micros: number) => (micros / 1_000_000).toFixed(2);

export type CostTaskRow = {
  task: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cached: Rate;
  costMicros: number;
  days: { day: string; requests: number; inputTokens: number; outputTokens: number; costMicros: number }[];
};
export type CostWorkspaceRow = {
  id: string;
  name: string;
  requests: number;
  costMicros: number;
  perPerson: Money;
  /** Days with at least one request refused for the daily token budget. */
  budgetDays: number;
};
export type CostView = {
  /** Null while the ledger holds nothing for the period. */
  costMicros: number | null;
  perPerson: Money;
  perPack: Money;
  cached: Rate;
  byTask: CostTaskRow[];
  byWorkspace: CostWorkspaceRow[];
  countedSince: string | null;
  /** The ledger began inside the period: the cost covers fewer days than the people and packs do, so no average is given. */
  partial: boolean;
};

const cachedShare = (rows: readonly AiCallEntry[]) =>
  share(
    sum(rows, (r) => r.cachedInputTokens),
    sum(rows, (r) => r.cacheReportedInputTokens),
  );

/**
 * Section 2, "What it costs": estimates from list prices, never a bill. Per person assessed is withheld under 5
 * people-and-jobs; requests, tokens and the total name nobody and are always shown.
 * shortcut: the platform totals sum every workspace, so subtracting the rows shown could approximate a hidden
 * workspace's per-person figure; suppress the complement too if the pilot grows past a handful of workspaces (as
 * `MIN_CELL` in quality.ts).
 */
export function aiCostView(cost: readonly WorkspaceCost[], period: AiPeriod, workspaceId: string | null): CostView {
  const shown = only(cost, workspaceId);
  const inPeriod = (w: WorkspaceCost) => w.use.rows.filter((r) => r.day >= period.from);
  const rows = shown.flatMap(inPeriod);
  const total = sum(rows, (r) => r.costMicros);
  const byTask = [...Map.groupBy(rows, (r) => r.task)]
    .map(([task, mine]): CostTaskRow => ({
      task,
      requests: sum(mine, (r) => r.requests),
      inputTokens: sum(mine, (r) => r.inputTokens),
      outputTokens: sum(mine, (r) => r.outputTokens),
      cached: cachedShare(mine),
      costMicros: sum(mine, (r) => r.costMicros),
      days: [...Map.groupBy(mine, (r) => r.day)]
        .map(([day, on]) => ({
          day,
          requests: sum(on, (r) => r.requests),
          inputTokens: sum(on, (r) => r.inputTokens),
          outputTokens: sum(on, (r) => r.outputTokens),
          costMicros: sum(on, (r) => r.costMicros),
        }))
        .toSorted((a, b) => b.day.localeCompare(a.day)),
    }))
    // A task with fallbacks only made no request and cost nothing.
    .filter((row) => row.requests > 0)
    .toSorted((a, b) => b.costMicros - a.costMicros || a.task.localeCompare(b.task));
  // A ledger that began inside the period holds part of its cost, while people and packs are counted over all of it:
  // dividing one by the other would understate the cost of each, so the averages wait for a whole period.
  const first = firstLedgerDay(cost);
  const whole = first !== null && first <= period.from;
  return {
    // Fallbacks alone make no request and cost nothing: that is nothing counted, not a cost of zero.
    costMicros: sum(rows, (r) => r.requests) === 0 ? null : total,
    perPerson: whole
      ? per(
          total,
          sum(shown, (w) => w.assessed),
          MIN_CELL,
        )
      : { kind: 'none' },
    perPack: whole
      ? per(
          total,
          sum(shown, (w) => w.packs),
        )
      : { kind: 'none' },
    cached: cachedShare(rows),
    byTask,
    byWorkspace: shown
      .map((w): CostWorkspaceRow => {
        const mine = inPeriod(w);
        const micros = sum(mine, (r) => r.costMicros);
        return {
          id: w.id,
          name: w.name,
          requests: sum(mine, (r) => r.requests),
          costMicros: micros,
          perPerson: whole ? per(micros, w.assessed, MIN_CELL) : { kind: 'none' },
          budgetDays: new Set(mine.filter((r) => r.budgetRefused > 0).map((r) => r.day)).size,
        };
      })
      .filter((row) => row.requests > 0)
      .toSorted((a, b) => b.costMicros - a.costMicros || a.name.localeCompare(b.name)),
    countedSince: countedSince(shown, period),
    partial: first !== null && !whole,
  };
}
