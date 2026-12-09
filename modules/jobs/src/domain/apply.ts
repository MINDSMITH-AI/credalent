// What the candidate site's apply form asks of a job (AIV-P3-008). Pure: no I/O.

/**
 * One work link the form asks for: the competency's name and the candidate-facing evidence wording (AIV-P1-374), null
 * for the form's fallback. Never its weight, nor the recruiter's third-person `evidenceExpected`.
 */
export type ApplyCompetency = { name: string; candidateEvidence: string | null };

/** How many competencies "3. Your work" asks a link for. */
export const APPLY_LINKS = 2;

/**
 * The job's two heaviest competencies, by weight (ties keep the rubric's order). Weights are read here, on the server,
 * and dropped: the result carries only what the form shows (AGENTS.md 1.7: no weight reaches the candidate).
 */
export const heaviestTwo = (
  competencies: readonly { name: string; candidateEvidence: string | null; weightPercent: number }[],
): ApplyCompetency[] =>
  competencies
    .toSorted((a, b) => b.weightPercent - a.weightPercent)
    .slice(0, APPLY_LINKS)
    .map(({ name, candidateEvidence }) => ({ name, candidateEvidence }));
