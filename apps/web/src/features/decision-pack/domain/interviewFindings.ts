import type { CompetencyResult, HistoryStep, Rating } from '@credalent/assessment';
import type { MemberSummary } from '@credalent/decisions';
import { isAssessment } from './pack.ts';

// AIV-P1-785: what the interviews found, for the client and the results email. Pure. Only the rating and its round: an
// interviewer's note, name and recommendation never come through here (AGENTS.md 1.9).

export type Round = { round: number; roundName: string | null };
/** "Retrieval pipelines: asked in Round 2, not shown". */
export type InterviewFinding = Round & { competency: string; rating: Rating };

/**
 * The rating each interview gave each competency (its latest), by round. `history` is newest first, as the assessment
 * module returns it; `roundOf` holds the job's interviews with a submitted scorecard.
 */
export function interviewFindings(
  history: readonly HistoryStep[],
  names: ReadonlyMap<string, string>,
  roundOf: ReadonlyMap<string, Round>,
): InterviewFinding[] {
  const rated = new Set<string>();
  const found = new Map<string, InterviewFinding>();
  for (const step of history) {
    const round = step.kind === 'interview' && roundOf.get(step.interviewId);
    if (!round) continue;
    for (const { competencyId, rating } of step.changes) {
      const key = `${step.interviewId}:${competencyId}`;
      const competency = names.get(competencyId);
      if (rated.has(key) || !rating || !competency) continue;
      rated.add(key);
      // Two interviewers of one round who agree make one line.
      found.set(`${round.round}:${competencyId}:${rating}`, {
        round: round.round,
        roundName: round.roundName,
        competency,
        rating,
      });
    }
  }
  return [...found.values()].toSorted((a, b) => a.round - b.round || a.competency.localeCompare(b.competency));
}

/**
 * The competencies of a result whose proven level an interviewer's rating sets, by name, with the latest such round:
 * their source is that interview, never inspected work (AGENTS.md 1.6). The rule is the ranking's `provenByInterview`: a
 * rating counts at the level the job needs, so a level above it comes from work.
 */
export function shownInInterview(
  competencies: readonly Pick<CompetencyResult, 'competencyId' | 'levelNeeded' | 'proven'>[],
  names: ReadonlyMap<string, string>,
  roundOf: ReadonlyMap<string, Round>,
): Map<string, Round> {
  const shown = new Map<string, Round>();
  for (const c of competencies) {
    const name = names.get(c.competencyId);
    const rounds = c.proven.itemIds.flatMap((id) => roundOf.get(id) ?? []).toSorted((a, b) => b.round - a.round);
    if (name && rounds[0] && c.proven.level <= c.levelNeeded) shown.set(name, rounds[0]);
  }
  return shown;
}

/**
 * The summary with each statement about such a competency citing its interview (`labels`: "Round 2 interview" by
 * competency name) where the stored text cites only the assessment. The assessment stays cited beside it unless the words
 * it quotes are about that competency.
 */
export function withInterviews(summary: MemberSummary, labels: ReadonlyMap<string, string>): MemberSummary {
  const cite = <S extends MemberSummary['strengths'][number]>(s: S): S => ({
    ...s,
    citations: s.citations.flatMap((c) => {
      if (!isAssessment(c)) return [c];
      const quoted = [...labels].filter(([name]) => c.quote.includes(name));
      const about = quoted.length > 0 ? quoted : [...labels].filter(([name]) => s.text.includes(name));
      return [...(quoted.length > 0 ? [] : [c]), ...about.map(([, label]) => ({ ...c, label }))];
    }),
  });
  return {
    ...summary,
    strengths: summary.strengths.map(cite),
    risks: summary.risks.map(cite),
    round1: summary.round1 && cite(summary.round1),
  };
}
