// Which must-haves a CV mentions (AIV-P2-159). A mention is the candidate's claim: never a score, never "backed", never
// stored or written to assessment. Pure; AIV-P2-155 reuses it.
import { normaliseAlias } from '@credalent/jobs';
import { isSkillMention } from './cv.ts';
import { targetSkills } from './skill-signals/classify.ts';

export type MustHaveTerms = {
  id: string;
  name: string;
  evidenceExpected: string;
  /** The required skills' names and aliases. */
  skills: readonly string[];
};
export type Mention = 'mentioned' | 'not_mentioned' | 'cannot_tell';
export type MustHaveMention = { competencyId: string; name: string; mention: Mention };

const padded = (text: string) => ` ${normaliseAlias(text)} `;

/** One person's answer: `fromCv` false means no CV item was found, so nothing was looked through. */
export type CvMentions = { fromCv: boolean; mustHaves: MustHaveMention[] };

/**
 * A term is a required skill (name or alias) or a skill the competency's own wording asks for. It matches as whole words,
 * ignoring case, within one claim; "C", "C++" and "C#" differ (`normaliseAlias`).
 */
export function matchMentions(mustHaves: readonly MustHaveTerms[], claims: readonly string[]): MustHaveMention[] {
  const texts = claims.map(padded);
  return mustHaves.map(({ id, name, evidenceExpected, skills }) => {
    const terms = [...skills, ...targetSkills([{ id, name, evidenceExpected }]).map((t) => t.skill)]
      .map(padded)
      .filter((term) => term.trim() !== '');
    const mention: Mention =
      terms.length === 0
        ? 'cannot_tell'
        : terms.some((term) => texts.some((text) => text.includes(term)))
          ? 'mentioned'
          : 'not_mentioned';
    return { competencyId: id, name, mention };
  });
}

/**
 * AIV-P2-155: the CV listed skills and no term of any competency matches any stored excerpt. False with no listed skill
 * or no term: not knowing never leaves anyone out.
 */
export function noRelatedSkills(
  competencies: readonly MustHaveTerms[],
  items: readonly { excerpt: string; limit: string }[],
): boolean {
  if (!items.some(isSkillMention)) return false;
  const found = matchMentions(
    competencies,
    items.map((i) => i.excerpt),
  );
  return found.some((f) => f.mention === 'not_mentioned') && !found.some((f) => f.mention === 'mentioned');
}
