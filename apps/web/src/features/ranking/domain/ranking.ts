import type { RankingRow, RankingSkill } from '@credalent/assessment';
import type { RequestState } from '@credalent/evidence';
import type { Interview, InterviewStatus } from '@credalent/interviews';
import type { ApplicationListItem, RemovalReason, Stage } from '@credalent/intake';
import { inProgressCv, type CvView, type RetryTarget } from '@/features/evidence-profile/domain/cvStatus.ts';
import type { RereadState } from '@/features/evidence-profile/domain/reread.ts';
import type { RowDuplicates } from './duplicates.ts';
import { glanceStatus, type Glance } from './glance.ts';
import { suggestion, type Suggestion } from './simple.ts';
import type { BulkActionId } from './selection.ts';

/** Removed from the job by a person (AIV-P1-465) or withdrawn by the candidate (AIV-P3-014): off the job's ranking. */
export const offJob = (stage: Stage) => stage === 'removed' || stage === 'withdrawn';

/**
 * An assessed candidate's figures, with the missing critical competencies and the competencies a Round 1 interview
 * should investigate (AIV-P1-114) by name.
 */
/** A row's strongest cited words with their source. Candidate data: it goes to the page only, never to a log or URL. */
export type RowQuote = { text: string; source: string; checkedAt: Date | null };

/** The longest quote a row draws, in characters; the whole excerpt is one click away on the profile. */
export const QUOTE_MAX = 200;

/** A candidate's cited excerpt as the evidence module read it, with its source line. */
export type CitedQuote = RowQuote & { itemId: string };

/**
 * The quote under a row's score: the excerpt of the very item its reason cites. Nothing for a claim (AGENTS.md 1.6): a
 * claim is never highlighted.
 */
export function quoteOf(reason: CandidateScore['reason'], cited: CitedQuote | undefined): RowQuote | undefined {
  if (!reason || reason.claim || cited?.itemId !== reason.itemId) return undefined;
  const { itemId: _, text, ...rest } = cited;
  // By code point, so a cut never splits a character.
  const points = [...text];
  return { ...rest, text: points.length > QUOTE_MAX ? `${points.slice(0, QUOTE_MAX).join('').trimEnd()}…` : text };
}

export type CandidateScore = Omit<
  RankingRow,
  'candidateId' | 'notYetScored' | 'missingCritical' | 'gaps' | 'cited' | 'skills'
> & {
  missing: string[];
  investigate: string[];
  /** Each competency the rubric names, in the result's order (Simple mode's skill bars, AIV-P1-263). */
  skills: Skill[];
  /**
   * The row's one-line reason (AIV-P1-165 §9): the competency that adds most to the backed score and the cited item
   * behind it, or with nothing proven the largest claim, marked `claim` (it counts zero, AGENTS.md 1.6). Absent when
   * the result cites nothing or the rubric does not name the competency.
   */
  reason?: { competency: string; itemId: string; level: number; claim: boolean };
  /** The words that item cites and where they are from (AIV-P1-518): only for a backed reason, never a claim. */
  quote?: RowQuote;
  /**
   * The one status line (AIV-P1-256). `toCandidateRows` always sets it from the job's ranking rows; optional only so a
   * score built elsewhere (a fixture, a list that draws no status) need not carry one.
   */
  glance?: Glance;
  /**
   * The last position of the claims-only band this row shares with others (AIV-P1-277): the row reads "Tied
   * #{rank}–{tiedTo}", never a single rank its band's order does not hold. Absent when alone in its band or backed.
   */
  tiedTo?: number;
};

/** One competency's levels by name: proven (solid), claimed (striped, counts zero) and the job's need (tick). */
export type Skill = Omit<RankingSkill, 'competencyId'> & { name: string };

/**
 * A table row as the page hands it to the browser: plain data, keyed by the application id. The opaque person id is
 * the candidate profile's address (AIV-P1-043); `duplicates`, for the merge actions (AIV-P1-018), reaches only admins
 * and recruiters.
 */
export type CandidateRow = {
  id: string;
  personId: string;
  name: string | null;
  stage: Stage;
  /** Null until the candidate is assessed, or while nothing is cited: "Not yet scored", "Not yet available" (1.7). */
  score: CandidateScore | null;
  /** Assessed, but no evidence item cited (AIV-P1-325): "No evidence to score yet", listed after the scored. */
  noEvidence?: true;
  /**
   * With `noEvidence`: not counted as assessed (`gaveNothing`), listed only because someone chose or packed them. Every
   * count reads it through `isCounted` (AIV-P1-782).
   */
  uncounted?: true;
  duplicates?: RowDuplicates;
  /** Archived (AIV-P2-140): the row keeps its rank and score with the "Archived" badge; never left out of a ranking. */
  archived?: true;
  /**
   * Removed from the job (AIV-P1-465): who (their display name, null when gone), when and why. The row leaves the
   * default list and counts until "Stage: Removed" shows it, with "Restore to job".
   */
  removal?: { at: Date; by: string | null; reason: RemovalReason; note: string | null };
  /** In an undecided decision pack of this job (AIV-P2-010): the next action reads "In shortlist pack". */
  inPack?: true;
  /** Hired for this job (decisions' `listHiresForJobs`): one fact every page reads (AIV-P1-799). */
  hired?: true;
  /** Their open evidence request's status chip (AIV-P2-163), for members who read requests; absent with none. */
  request?: RequestState;
  /** The application's current interview round (AIV-P2-007): the stage reads "Round 1 on 20 Nov", "Round 1 complete". */
  interview?: RowInterview;
  /** Not yet scored: where the CV is, so the row says why (AIV-P1-165 §7). */
  cv?: CvView;
  /**
   * Not scored and the job open, for an admin or recruiter: what "Assess fully" runs (AIV-P2-161; the server decides who
   * gets it, AGENTS.md 1.3).
   */
  assess?: { candidateId: string; jobId: string };
  /** No CV on record, the job open, for an admin or recruiter: "Add CV" in place of "Assess fully" (AIV-P1-782). */
  addCv?: true;
  /** Someone else on the list has the same name (`tellApart`). */
  apart?: Apart;
  /** Held (AIV-P2-160): not assessed yet, only the CV has been read. */
  held?: true;
  /** A held person's must-haves as their CV mentions them (AIV-P2-159): a claim, never a score. */
  mentions?: { name: string; mention: 'mentioned' | 'not_mentioned' | 'cannot_tell' }[];
  /** Scored, for an admin or recruiter: what "Re-assess" re-runs (the server decides who gets it, AGENTS.md 1.3). */
  reassess?: RetryTarget;
  /** The same people and those held, for "Re-read CV and links" (AIV-P1-703), when they have a CV. */
  reread?: RereadState;
  /**
   * The uploaded CV's file name, while no name is read from it (admins and recruiters): shown on screen in place of
   * "Unnamed applicant" and nowhere else, never in a log, URL or browser storage (AGENTS.md 1.2).
   */
  fileName?: string;
};

/**
 * The name a row shows: `notRead` ("Name not read yet") while its CV's name is unread, never the file name, which is
 * the row's secondary line only (AIV-P1-172); else the person's, else `unnamed`.
 */
export const rowName = (row: Pick<CandidateRow, 'name' | 'fileName'>, unnamed: string, notRead: string) =>
  row.fileName ? notRead : (row.name ?? unnamed);

/**
 * The name a control's accessible label uses: an unread row adds its file name (`unreadFile`, "Name not read yet, {file}"),
 * so several unread rows' checkboxes and "Try again" buttons stay distinguishable (WCAG 2.4.6). The page already shows it.
 */
export const labelName = (row: Pick<CandidateRow, 'name' | 'fileName'>, unnamed: string, unreadFile: string) =>
  row.fileName ? unreadFile : (row.name ?? unnamed);

/** A row's last score time, for "Re-assess": the row says it is assessed again until the score changes. */
export const scoredAtOf = (rows: CandidateRow[]) => (target: RetryTarget) =>
  target.kind === 'cv'
    ? undefined
    : rows.find((row) => row.personId === target.candidateId)?.score?.assessedAt.getTime();

/** Rows whose CV is being read or assessed: "Assessing N CVs", and the page refreshes itself meanwhile. */
export const inProgress = (rows: CandidateRow[]) =>
  rows.filter((row) => !row.score && row.cv && inProgressCv(row.cv)).length;

/** An application's current interview, as a row shows it: plain data, the time as ISO. */
export type RowInterview = {
  id: string;
  round: number;
  /** The plan's name for the round when planned (AIV-P2-095); null reads "Round N". */
  roundName: string | null;
  status: Exclude<InterviewStatus, 'cancelled'>;
  scheduledAt: string | null;
  /** Its time falls on the viewer's calendar day, decided on the server: "Round 1 today, 14:00". */
  today: boolean;
  /** Its scorecard is in before its time (AIV-P1-487): it still reads scheduled, but there is nothing to start. */
  scored?: true;
};

const OPEN: readonly InterviewStatus[] = ['to_schedule', 'scheduled', 'in_progress', 'scorecard_due'];

// One scored before its time reads scheduled but stands as held, so a panel interview still to be held comes first.
const standing = (i: Interview & { scorecardEarly?: boolean }) =>
  i.scorecardEarly || i.status === 'completed' ? 1 : OPEN.includes(i.status) ? 2 : 0;

/**
 * Each application's current interview: an open one (the latest round when several), else the last one held. A
 * cancelled interview is never shown. `interviews` are those the interviews contract returned for the member; `today`
 * says whether a time falls on the viewer's day.
 */
export function currentInterviews(
  interviews: (Interview & { scorecardEarly?: boolean })[],
  today: (at: Date) => boolean,
): Map<string, RowInterview> {
  const current = new Map<string, Interview & { scorecardEarly?: boolean }>();
  for (const i of interviews) {
    if (standing(i) === 0) continue;
    const held = current.get(i.applicationId);
    if (!held || standing(i) > standing(held) || (standing(i) === standing(held) && i.createdAt > held.createdAt))
      current.set(i.applicationId, i);
  }
  return new Map(
    [...current].flatMap(([applicationId, i]) =>
      i.status === 'cancelled'
        ? []
        : [
            [
              applicationId,
              {
                id: i.id,
                round: i.round,
                roundName: i.roundName,
                status: i.status,
                scheduledAt: i.scheduledAt?.toISOString() ?? null,
                today: !!i.scheduledAt && today(i.scheduledAt),
                ...(i.scorecardEarly && { scored: true as const }),
              },
            ] as const,
          ],
    ),
  );
}

/** The row with its application's current interview, when it has one (rows are keyed by application id). */
export const withInterview = <T extends { id: string }>(row: T, interviews: Map<string, RowInterview>) => {
  const interview = interviews.get(row.id);
  return interview ? { ...row, interview } : row;
};

/** Which round line a row shows ("Round 1 today, 14:00" when it falls on the viewer's day). */
export function roundLabelKey({ status, scheduledAt, today }: Pick<RowInterview, 'status' | 'scheduledAt' | 'today'>) {
  if (status === 'scheduled' && scheduledAt) return today ? 'today' : 'scheduled';
  return status === 'scheduled' ? 'to_schedule' : status;
}

/**
 * Whether the row reads its stage rather than its interview (AIV-P1-689): there is none, the person is off the job or not
 * advanced, or a recorded decision put them on the Round 2 shortlist after Round 1 was held.
 */
export const stageLineIsStage = ({ stage, interview, hired }: Pick<CandidateRow, 'stage' | 'interview' | 'hired'>) =>
  !interview ||
  !!hired ||
  stage === 'not_advanced' ||
  stage === 'withdrawn' ||
  stage === 'removed' ||
  (stage === 'round2_shortlist' && (interview.status === 'completed' || !!interview.scored) && interview.round === 1);

/**
 * The stage in words. Intake keeps `assessing` until a person moves someone on, so with a result in it reads "Assessed"
 * (AIV-P1-782).
 */
export const shownStage = (row: Parameters<typeof isCounted>[0] & Pick<CandidateRow, 'stage' | 'hired'>) =>
  row.hired ? 'hired' : row.stage === 'assessing' && isCounted(row) ? 'assessed' : row.stage;

const CHOSEN: readonly Stage[] = ['interview', 'round2_shortlist', 'not_advanced'];

/**
 * A row under that rule: with a result citing nothing and `nothing` it could rest on (`gaveNothing`), it reads "not
 * assessed yet". Someone already chosen, interviewed, packed or decided stays listed with their stage and actions,
 * `uncounted`.
 */
export function underOneRule<T extends CandidateRow>(row: T, nothing: boolean): T {
  if (!row.noEvidence || !nothing) return row;
  if (row.inPack || row.interview || CHOSEN.includes(row.stage)) return { ...row, uncounted: true };
  const { noEvidence: _, ...rest } = row;
  return rest as T;
}

/** The one rule for "assessed" on a row, as `assessedResults` has it for a result: every count of rows uses it. */
export const isCounted = (row: { score?: unknown; noEvidence?: true; uncounted?: true }) =>
  !!row.score || (!!row.noEvidence && !row.uncounted);

/** What tells a person from another of the same name (AIV-P1-782): their address, else when they were added. */
export type Apart = { email: string } | { addedAt: Date };

/** An undecided decision pack of the job, for "Add to decision pack" (AIV-P2-010); its members by person id. */
export type PackChoice = { id: string; name: string; candidateIds: string[] };

/**
 * The page's data: the job, whether its rubric is approved yet, every applicant's row, and the bulk actions this
 * member may use on selected rows (AIV-P1-036): none means no selection is offered.
 */
export type RankingData = {
  jobId: string;
  awaitingRubric: boolean;
  rows: CandidateRow[];
  bulkActions: BulkActionId[];
  /** Admins and recruiters, who may download the whole ranking as CSV (`ranking.export`, AIV-P1-209). */
  canExport?: true;
  /** Admins and recruiters, who may remove an application from the job and restore it (AIV-P1-465). */
  canRemove?: true;
  /** Admins and recruiters on an open job, who get "Add from your candidates" (AIV-P2-153). */
  canAddFromCandidates?: true;
  /** The job's undecided packs, for members who may add to one (AIV-P2-010). */
  packs?: PackChoice[];
  /** The job's title, which an evidence request's message (AIV-P1-038) and a new pack's default name (AIV-P1-290) use. */
  jobTitle?: string;
  /**
   * The approved rubric's competency names, in its order: "All read against the N skills", also while assessing
   * (AIV-P1-277), and every choice of the Missing-evidence filter (AIV-P1-278).
   */
  competencies?: string[];
};

/**
 * Ranked rows in rank order, then everyone not yet assessed, newest first: ranking orders attention and nobody drops
 * out of the list (AGENTS.md 1.5). A ranking row with no application on this job has no name to show and is left out.
 */
export function toCandidateRows(
  applicants: ApplicationListItem[],
  ranking: RankingRow[],
  competencyName: (competencyId: string) => string | undefined,
  duplicates: ReadonlyMap<string, RowDuplicates> = new Map(),
  quotes: ReadonlyMap<string, CitedQuote> = new Map(),
): CandidateRow[] {
  const live = onJobRanking(ranking, applicants);
  // A removed row keeps its scores for "Stage: Removed", not a position: no screen, export or tool shows it ranked.
  const scores = new Map([...ranking, ...live].map((r) => [r.candidateId, r]));
  // An id the rubric does not name is left out, never shown raw.
  const names = (ids: string[]) => ids.flatMap((id) => competencyName(id) ?? []);
  const row = (a: ApplicationListItem): CandidateRow => {
    const dup = duplicates.get(a.personId);
    const base = {
      id: a.applicationId,
      personId: a.personId,
      name: a.displayName,
      stage: a.stage,
      ...(dup && { duplicates: dup }),
      ...(a.archivedAt && { archived: true as const }),
      ...(a.held && { held: true as const }),
      // `by` is the member's id until the page names them (loadRanking).
      ...(a.removal && { removal: a.removal }),
    };
    const r = scores.get(a.personId);
    if (!r) return { ...base, score: null };
    // SAFETY: a result citing nothing shows no match and sorts after the scored (AIV-P1-325, AGENTS.md 1.6).
    if (r.notYetScored) return { ...base, score: null, noEvidence: true };
    const { candidateId: _, notYetScored: _none, missingCritical, gaps, cited, skills, ...figures } = r;
    const competency = cited && competencyName(cited.competencyId);
    // SAFETY: `claim` passes through as the snapshot has it, so a claim's line is always labelled a claim.
    const reason = cited && competency && { competency, itemId: cited.itemId, level: cited.level, claim: cited.claim };
    const quote = quoteOf(reason || undefined, quotes.get(a.personId));
    return {
      ...base,
      score: {
        ...figures,
        missing: names(missingCritical),
        investigate: names(gaps),
        skills: skills.flatMap(({ competencyId, ...levels }) => {
          const name = competencyName(competencyId);
          return name ? [{ ...levels, name }] : [];
        }),
        ...(reason && { reason }),
        ...(quote && { quote }),
        glance: glanceStatus(r, live),
      },
    };
  };
  const rows = applicants.map(row);
  const rank = (r: CandidateRow) => r.score?.rank ?? Number.MAX_SAFE_INTEGER;
  // toSorted is stable, so the unscored keep intake's newest-first order.
  const sorted = rows.toSorted((a, b) => rank(a) - rank(b));
  // Every row of a claims-only band shows the band's first and last positions in "#"; the order stays assessment's.
  const bands = bandPositions(live);
  return sorted.map((r) =>
    r.score && !offJob(r.stage) ? { ...r, score: { ...r.score, ...tiedRank(r.score, bands) } } : r,
  );
}

/**
 * The job's ranking without anyone removed from the job (AIV-P1-465) or withdrawn (AIV-P3-014), the others numbered again in the assessment's
 * own order, which stays as it is: removal changes the view, never the ranking (AGENTS.md 1.5). Every rank, band, total
 * and status line a screen, export or tool shows is read from these rows.
 */
export function onJobRanking<R extends { candidateId: string; rank: number }>(
  ranking: readonly R[],
  applicants: readonly { personId: string; stage: Stage }[],
): R[] {
  const off = new Set(applicants.filter((a) => offJob(a.stage)).map((a) => a.personId));
  return ranking.filter((r) => !off.has(r.candidateId)).map((r, i) => ({ ...r, rank: i + 1 }));
}

/**
 * Everyone the job's ranking page lists: its applicants without anyone removed, assessed or not. The one denominator of
 * "#1 of 4" on every screen (AIV-P1-488), never the count of those with a score.
 */
export const listedCount = (applicants: readonly { stage: Stage }[]) =>
  applicants.filter((a) => !offJob(a.stage)).length;

/**
 * "In N jobs" (AIV-P1-527): each person's live applications, across the jobs the caller read. Candidates, the Inbox and
 * the profile's "Across your jobs" all count this way; a removed or withdrawn application is not in the figure.
 */
export const liveJobCounts = (applications: readonly { personId: string; stage: Stage }[]) => {
  const counts: Record<string, number> = {};
  for (const { personId, stage } of applications) if (!offJob(stage)) counts[personId] = (counts[personId] ?? 0) + 1;
  return counts;
};

/**
 * Each claims-only band's first and last positions in the job's ranking, by the band's `from` (AIV-P1-244,
 * AIV-P1-277). `ranking` is in rank order, so a band's last row seen holds its last position.
 */
export function bandPositions(ranking: readonly Pick<RankingRow, 'rank' | 'band'>[]) {
  const bands = new Map<number, { from: number; to: number }>();
  for (const { rank, band } of ranking)
    if (band) bands.set(band.from, { from: bands.get(band.from)?.from ?? rank, to: rank });
  return bands;
}

/** A row's shown rank: its band's first position, with `tiedTo` when the band holds more than one; else its own. */
export function tiedRank(
  { rank, band }: Pick<RankingRow, 'rank' | 'band'>,
  bands: ReturnType<typeof bandPositions>,
): { rank: number; tiedTo?: number } {
  const tie = band && bands.get(band.from);
  if (!tie) return { rank };
  return tie.to > tie.from ? { rank: tie.from, tiedTo: tie.to } : { rank };
}

/**
 * The one wording of a position on every profile place (AIV-P2-164): "#3 of 22", "Tied #7–19 of 22" when a
 * claims-only band shares it, and "Claims only" for a claims-only row alone in its band, never a rank that reads as a
 * lead on claims (AIV-P1-277, AGENTS.md 1.6). `position` is `tiedRank`'s, never a row's raw place inside its band.
 */
export const rankOf = (
  t: (key: 'rankOf' | 'rankOfTied' | 'claimsOnly', values: { rank: number; tiedTo: number; total: number }) => string,
  { rank, tiedTo, claimsOnly }: { rank: number; tiedTo?: number | undefined; claimsOnly?: boolean | undefined },
  total: number,
) => t(tiedTo ? 'rankOfTied' : claimsOnly ? 'claimsOnly' : 'rankOf', { rank, tiedTo: tiedTo ?? rank, total });

/** The rows on the job (AIV-P1-465): every view, count and chart reads these; "Stage: Removed" shows the removed. */
export const liveRows = <T extends { stage: Stage }>(rows: readonly T[]) => rows.filter((row) => !offJob(row.stage));
export const removedRows = <T extends { stage: Stage }>(rows: readonly T[]) =>
  rows.filter((row) => row.stage === 'removed');

/** The first rows shown before "Show all N" (Candidates artboard), on the Evidence matrix. */
export const FIRST_ROWS = 7;

export type RankingFilters = {
  query: string;
  /** '' is every stage ("Stage: all"); a round key narrows to one interview line. */
  stage: Stage | RoundKey | 'hired' | '';
  /** A competency name; '' is any ("Missing evidence: any"). */
  missing: string;
  /** Simple mode's bucket (AIV-P1-263); '' is "All". It narrows the list shown and changes no one. */
  suggestion: Suggestion | '';
};

export const NO_FILTERS: RankingFilters = { query: '', stage: '', missing: '', suggestion: '' };

/**
 * Missing evidence on a competency: proven below the job's need (AIV-P1-278), so every competency the filter lists can
 * match; a mandatory one below its need is also in `missing`.
 */
const lacks = (score: CandidateScore, name: string) =>
  score.missing.includes(name) || score.skills.some((s) => s.name === name && s.proven < s.levelNeeded);

export function filterRows(rows: CandidateRow[], { query, stage, missing, suggestion: bucket }: RankingFilters) {
  const q = query.trim().toLocaleLowerCase();
  return rows.filter(
    (row) =>
      // The file name stands in for an unread name in the search, as on the row's secondary line.
      (!q || (row.fileName ?? row.name ?? '').toLocaleLowerCase().includes(q)) &&
      (!stage || stageKey(row) === stage || roundKey(row) === stage) &&
      // A row with no evidence to score lacks every competency and needs evidence (AIV-P1-325).
      (!missing || row.noEvidence || (row.score !== null && lacks(row.score, missing))) &&
      (!bucket ||
        (row.noEvidence
          ? bucket === 'moreEvidence' && isCounted(row)
          : row.score !== null && suggestion(row.score) === bucket)),
  );
}

/** The pipeline order the Stage filter and sort follow; a new intake stage fails the type check here. */
const PIPELINE: Record<Stage, number> = {
  new: 0,
  first_pass_done: 1,
  assessing: 2,
  interview: 3,
  in_process: 4,
  round2_shortlist: 5,
  in_pool: 6,
  not_advanced: 7,
  withdrawn: 8,
  removed: 9,
};
/** The filter's value for a row's stage: hired outranks the stage it was hired at (AIV-P1-799). */
const stageKey = (row: Pick<CandidateRow, 'stage' | 'hired'>) => (row.hired ? 'hired' : row.stage);
/** After every round there is, before those no longer in process. */
const stagePosition = (row: Pick<CandidateRow, 'stage' | 'hired'>) =>
  row.hired ? PIPELINE.in_pool - 0.5 : PIPELINE[row.stage];
const ROUND_ORDER = ['to_schedule', 'scheduled', 'in_progress', 'scorecard_due', 'completed'] as const;

/** The filter's value for a row that reads an interview line ("Round 1, scorecard due") instead of its stage. */
export type RoundKey = `round:${number}:${(typeof ROUND_ORDER)[number]}`;
export const roundKey = (row: Pick<CandidateRow, 'stage' | 'interview' | 'hired'>): RoundKey | null =>
  stageLineIsStage(row) || !row.interview ? null : `round:${row.interview.round}:${row.interview.status}`;

/** Where a row's shown line stands in the pipeline: Round 1 lines after "Chosen for interview", later rounds after the shortlist. */
export function pipelinePosition(row: Pick<CandidateRow, 'stage' | 'interview' | 'hired'>): number {
  const { interview } = row;
  if (stageLineIsStage(row) || !interview) return stagePosition(row);
  const after = interview.round > 1 ? PIPELINE.round2_shortlist : PIPELINE.interview;
  return after + (interview.round * 10 + ROUND_ORDER.indexOf(interview.status) + 1) / 1000;
}

export type StageOption = { value: Stage | 'hired' } | { value: RoundKey; interview: RowInterview };

/** The filter's choices: the stages the rows have and the interview lines they read, in pipeline order. */
export function stageOptions(rows: CandidateRow[]): StageOption[] {
  const found = new Map<string, { at: number; option: StageOption }>();
  for (const row of rows) {
    found.set(stageKey(row), { at: stagePosition(row), option: { value: stageKey(row) } });
    const value = roundKey(row);
    if (value && row.interview)
      found.set(value, { at: pipelinePosition(row), option: { value, interview: row.interview } });
  }
  return [...found.values()].toSorted((a, b) => a.at - b.at).map((f) => f.option);
}

/** The filter's choices: the missing competencies the rows have, in first-seen (rank) order. */
export const missingOptions = (rows: CandidateRow[]) => [...new Set(rows.flatMap((row) => row.score?.missing ?? []))];

/** Columns the Columns menu can hide; "#" and "Candidate" always show. */
export const HIDEABLE_COLUMNS = [
  'score',
  'skillFit',
  'upTo',
  'stage',
  'verified',
  'suggestion',
  'meetsNeed',
  'gap',
  'confidence',
  'missing',
  'lastScored',
] as const;
export type HideableColumn = (typeof HIDEABLE_COLUMNS)[number];
/**
 * Hidden until asked for: the review table opens on the score (backed and "up to" in one cell), evidence coverage, the
 * main gap and the stage (ranking redesign, 15 Dec 2026; AIV-P1-685: the stage has its own column so every row is one
 * line, and the next step is in the row menu). The rest stay one tick away in Columns.
 */
export const HIDDEN_BY_DEFAULT: readonly HideableColumn[] = [
  'upTo',
  'skillFit',
  'verified',
  'suggestion',
  'confidence',
  'missing',
  'lastScored',
];

/** "Compare top 3": the three highest-ranked candidates' person ids; null until three are scored or nobody is backed. */
export const TOP_COMPARED = 3;
export const topRanked = (rows: readonly CandidateRow[]): string[] | null => {
  const top = rows.filter((row) => row.score).slice(0, TOP_COMPARED);
  // AIV-P1-277: while nobody has a backed score the order rests on claims alone, so there is no "top" to compare (the
  // page says "No top 3 yet"); once someone leads on evidence, the three highest ranked compare as before.
  return top.length === TOP_COMPARED && (top[0]?.score?.backedScore ?? 0) > 0 ? top.map((row) => row.personId) : null;
};

/** A row's open details on the page, for "Show competencies" to bring them into view (AIV-P1-510). Opaque id only. */
export const rankedRowId = (personId: string) => `ranked-${personId}`;
