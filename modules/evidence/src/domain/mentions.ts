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
const isTerm = (term: string) => term.trim() !== '';
/** The skills the competency's own wording asks for, and those with the skills linked to it. */
const wordedTerms = ({ id, name, evidenceExpected }: MustHaveTerms) =>
  targetSkills([{ id, name, evidenceExpected }]).map((t) => padded(t.skill));
const termsOf = (m: MustHaveTerms) => [...m.skills.map(padded), ...wordedTerms(m)].filter(isTerm);

/** With this many must-haves or more, a skill linked to over half of them says nothing about any one of them. */
const SHARED_FROM = 3;

/** One person's answer: `fromCv` false means no CV item was found, so nothing was looked through. */
export type CvMentions = { fromCv: boolean; mustHaves: MustHaveMention[] };

/**
 * A term is a required skill (name or alias) or a skill the competency's own wording asks for. It matches as whole words,
 * ignoring case, within one claim; "C", "C++" and "C#" differ (`normaliseAlias`). A CV that names only a skill linked to
 * most must-haves ("some Python") cannot tell which of them the person has done.
 */
export function matchMentions(mustHaves: readonly MustHaveTerms[], claims: readonly string[]): MustHaveMention[] {
  const texts = claims.map(padded);
  const linked = mustHaves.map((m) => new Set(m.skills.map(padded)));
  const shared = (term: string) => {
    const count = linked.filter((skills) => skills.has(term)).length;
    return linked.length >= SHARED_FROM && count > linked.length / 2;
  };
  return mustHaves.map((m) => {
    const terms = termsOf(m);
    const worded = new Set(wordedTerms(m));
    const named = terms.filter((term) => texts.some((text) => text.includes(term)));
    const mention: Mention = named.some((term) => worded.has(term) || !shared(term))
      ? 'mentioned'
      : terms.length === 0 || named.length > 0
        ? 'cannot_tell'
        : 'not_mentioned';
    return { competencyId: m.id, name: m.name, mention };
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
  // Any term counts here, one shared by every competency too: it is still a related skill.
  const terms = competencies.flatMap(termsOf);
  const texts = items.map((i) => padded(i.excerpt));
  return terms.length > 0 && !terms.some((term) => texts.some((text) => text.includes(term)));
}
