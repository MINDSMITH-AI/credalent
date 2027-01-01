import type { CompetencyResult, HistoryStep, Rating } from '@credalent/assessment';
import type { MemberSummary } from '@credalent/decisions';
import { isAssessment } from './pack.ts';

// AIV-P1-785: what the interviews found, for the client and the results email. Pure. Only the rating and its round: an
// interviewer's note, name and recommendation never come through here (AGENTS.md 1.9).

export type Round = { round: number; roundName: string | null };
/** "Retrieval pipelines: asked in Round 2, not shown". */
export type InterviewFinding = Round & { competency: string; rating: Rating };

/**
 * Whether a score as of `by` counts an interview: one submitted by then that moved the score or a competency's strength.
 * A rating that changed nothing is no part of the score.
 * shortcut: a Not shown that only lowered "up to", its claim staying a claim, is not seen here; compare the range before
 * and after once a history step keeps both.
 */
export const countsInterview = (history: readonly HistoryStep[], by: Date) =>
  history.some(
    (step) =>
      step.kind === 'interview' &&
      step.at <= by &&
      (step.from !== step.to || step.changes.some((change) => change.from !== change.to)),
  );

/**
 * The rating each interview gave each competency (its latest), by round. `history` is newest first, as the assessment
 * module returns it; `roundOf` holds the job's interviews with a submitted scorecard of the people read. `scorecards`: the
 * submitted ratings, for what the history leaves out: one that moved no score, or given before a merge (AIV-P1-801).
 */
export function interviewFindings(
  history: readonly HistoryStep[],
  names: ReadonlyMap<string, string>,
  roundOf: ReadonlyMap<string, Round>,
  scorecards: Readonly<Record<string, readonly { competencyId: string; rating: Rating }[]>> = {},
): InterviewFinding[] {
  const rated = new Set<string>();
  const found = new Map<string, InterviewFinding>();
  const add = (competencyId: string, rating: Rating, { round, roundName }: Round) => {
    const competency = names.get(competencyId);
    // Two interviewers of one round who agree make one line.
    if (competency) found.set(`${round}:${competencyId}:${rating}`, { round, roundName, competency, rating });
  };
  for (const step of history) {
    const round = step.kind === 'interview' && roundOf.get(step.interviewId);
    if (!round) continue;
    for (const { competencyId, rating } of step.changes) {
      const key = `${step.interviewId}:${competencyId}`;
      if (rated.has(key) || !rating) continue;
      rated.add(key);
      add(competencyId, rating, round);
    }
  }
  for (const [interviewId, ratings] of Object.entries(scorecards)) {
    const round = roundOf.get(interviewId);
    if (!round) continue;
    for (const { competencyId, rating } of ratings)
      if (!rated.has(`${interviewId}:${competencyId}`)) add(competencyId, rating, round);
  }
  return [...found.values()].toSorted((a, b) => a.round - b.round || a.competency.localeCompare(b.competency));
}

/**
 * The competencies of a result whose proven level rests on interviews alone, by name, with the latest such round: their
 * source is that interview, never inspected work (AGENTS.md 1.6). One that any inspected work backs too is not among
 * them. `work`: the ids that are evidence items and no interviewer's note (`readItemIdsButNotes`).
 */
export function shownInInterview(
  competencies: readonly Pick<CompetencyResult, 'competencyId' | 'proven'>[],
  names: ReadonlyMap<string, string>,
  roundOf: ReadonlyMap<string, Round>,
  work: ReadonlySet<string>,
): Map<string, Round> {
  const shown = new Map<string, Round>();
  for (const { competencyId, proven } of competencies) {
    const name = names.get(competencyId);
    const [latest] = proven.itemIds.flatMap((id) => roundOf.get(id) ?? []).toSorted((a, b) => b.round - a.round);
    if (name && latest && !proven.itemIds.some((id) => work.has(id))) shown.set(name, latest);
  }
  return shown;
}

/**
 * The summary with a citation of the assessment naming the interview instead (`labels`: "Round 2 interview" by
 * competency name) where the line it quotes is about such a competency: a line of the facts starts "<name>, "
 * (decisions' `sourcesOf`). `names` are all the job's competencies, so a name that begins another's is not mistaken for it.
 * shortcut: a quote from the middle of such a line names no competency, so it still reads "the assessment"; store the
 * competency with the citation when the summaries are next reworked.
 */
export function withInterviews(
  summary: MemberSummary,
  labels: ReadonlyMap<string, string>,
  names: Iterable<string>,
): MemberSummary {
  const longestFirst = [...names].toSorted((a, b) => b.length - a.length);
  const cite = <S extends MemberSummary['strengths'][number]>(s: S): S => ({
    ...s,
    citations: s.citations.map((c) => {
      const about = isAssessment(c) ? longestFirst.find((name) => c.quote.startsWith(`${name}, `)) : undefined;
      const label = about && labels.get(about);
      return label ? { ...c, label } : c;
    }),
  });
  return {
    ...summary,
    strengths: summary.strengths.map(cite),
    risks: summary.risks.map(cite),
    round1: summary.round1 && cite(summary.round1),
  };
}
