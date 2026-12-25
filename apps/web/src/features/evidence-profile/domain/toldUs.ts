import type { QuestionAnswers, QuestionType, ReviewRating } from '@credalent/evidence';

// "You told us" (AIV-P2-163): the candidate's answers to the recruiter's own questions. Never evidence, never scored
// (AGENTS.md 1.6). Pure: the service reads, this shapes.

/** One answer as the panel says it, in words; `href` is the way to a raw file or link, for a member who may open one. */
export type ToldUsAnswer =
  | { kind: 'text'; text: string }
  | { kind: 'number'; value: number }
  | { kind: 'yesNo'; yes: boolean }
  | { kind: 'choices'; choices: string[] }
  | { kind: 'file' }
  | { kind: 'link'; link: string | null }
  | { kind: 'declined' }
  /** A work sample given (text, a file or both): stored only, waiting for a person's review (AIV-P2-114). */
  | { kind: 'workSample' }
  | { kind: 'none' };

export type ToldUsRow = {
  id: string;
  label: string;
  type: QuestionType;
  answer: ToldUsAnswer;
  /** A work sample's competency, named from the approved scoring guide; null for any other question or one off it. */
  competency: string | null;
  /** A work sample's answer text, its AI-use disclosure; each null for none. */
  workText: string | null;
  aiUse: string | null;
  href: string | null;
  /** A work sample's rating once a person reviewed it (AIV-P2-114). */
  review: ReviewRating | null;
  /** Set for a work sample this member may review now: what the form shows beside the rating. */
  toReview: { levelNeeded: number | null; anchor: string | null; disclosureAllowed: boolean } | null;
};

export type ToldUsView = { sentAt: Date; answered: boolean; rows: ToldUsRow[] };

/**
 * `names`: the approved scoring guide's competency names by id, for a work sample's row; `levels`: the level each needs
 * and its description.
 */
export function toldUsRows(
  found: QuestionAnswers,
  names: ReadonlyMap<string, string>,
  levels: ReadonlyMap<string, { levelNeeded: number; anchor: string | null }> = new Map(),
): ToldUsView {
  const rows = found.rows.map(({ question, answer: a, review }): ToldUsRow => {
    const answer: ToldUsAnswer = !a
      ? { kind: 'none' }
      : a.declined
        ? { kind: 'declined' }
        : question.type === 'work_sample'
          ? a.fileId || a.text
            ? { kind: 'workSample' }
            : { kind: 'none' }
          : a.text !== null
            ? { kind: 'text', text: a.text }
            : a.number !== null
              ? { kind: 'number', value: a.number }
              : a.yes !== null
                ? { kind: 'yesNo', yes: a.yes }
                : a.choices
                  ? { kind: 'choices', choices: a.choices }
                  : question.type === 'link'
                    ? { kind: 'link', link: a.link }
                    : question.type === 'file'
                      ? { kind: 'file' }
                      : { kind: 'none' };
    return {
      id: question.id,
      label: question.label,
      type: question.type,
      answer,
      competency: (question.competencyId && names.get(question.competencyId)) || null,
      workText: question.type === 'work_sample' ? (a?.text ?? null) : null,
      aiUse: a?.aiUse ?? null,
      // The file opens through the route that issues its 5-minute link and audits it; the id is opaque.
      href: a?.fileId ? `/api/files/${a.fileId}/link` : (a?.link ?? null),
      review,
      // Only a text answer can be quoted, so only one can be reviewed.
      toReview:
        found.canReview && !review && question.type === 'work_sample' && a?.text
          ? {
              levelNeeded: (question.competencyId && levels.get(question.competencyId)?.levelNeeded) || null,
              anchor: (question.competencyId && levels.get(question.competencyId)?.anchor) || null,
              disclosureAllowed: question.aiPolicy === 'allowed_with_disclosure',
            }
          : null,
    };
  });
  return { sentAt: found.sentAt, answered: found.answered, rows };
}
