// Which must-haves a CV mentions (AIV-P2-159). A mention is the candidate's claim: never a score, never "backed", never
// stored or written to assessment. Pure; AIV-P2-155 reuses it.
import { normaliseAlias } from '@credalent/jobs';
import { isSkillMention, overlaps } from './cv.ts';
import { REFEREE, withoutEmails } from './cvContact.ts';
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
/**
 * Without spaces, line ends or punctuation, so a skill glued to the next word or broken by a line end is still found. It
 * also finds Java in JavaScript, and a one-letter skill almost anywhere: then code cannot tell, the safe answer.
 */
const squeezed = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}+#]+/gu, '');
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
 * most must-haves ("some Python") cannot tell which of them the person has done. A term found only in `loose` text, which
 * may not be the person's own claim, cannot tell either: there it is looked for inside words and over breaks too.
 */
export function matchMentions(
  mustHaves: readonly MustHaveTerms[],
  claims: readonly string[],
  loose: readonly string[] = [],
): MustHaveMention[] {
  const texts = claims.map(padded);
  const unsure = loose.map(squeezed);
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
      : // SAFETY: mutation check: dropped `unsure` -> mentions.test.ts "a CV's own text" failed (read "not mentioned")
        terms.length === 0 ||
          named.length > 0 ||
          terms.some((term) => unsure.some((text) => text.includes(squeezed(term))))
        ? 'cannot_tell'
        : 'not_mentioned';
    return { competencyId: m.id, name: m.name, mention };
  });
}

const DENIED = /\b(?:no(?![.-])|not|never|nor|none|zero|except|without|lack(?:s|ing)?|unfamiliar)\b|n['’]t\b/iu;
const ENDS = /[.!?;]\s*$/u;
const REFERENCES = /^\P{L}*(?:references?|referees?)\P{L}*$/iu;
/** "Test automation:" or "TEST AUTOMATION": names a section, not what the person did. */
const isHeading = (line: string) =>
  /[:：]\s*$/u.test(line) ||
  (line === line.toUpperCase() && /\p{Lu}/u.test(line) && !/[,|;:•·]/u.test(line) && /\S\s+\S/u.test(line.trim()));

/**
 * AIV-P2-251: the lines of a CV no model has read that code takes as the person's own claims, and the whole text as
 * `loose`: a skill found only in a denial, a line about a referee, a heading, an address, or across a line end is one code
 * cannot tell. `excluded`: text aimed at the AI.
 */
// shortcut: denials are English and one line end long, and "I hope to learn X" reads as a mention; widen when recruiters
// see a wrong one. It never scores anyone.
export function claimsInText(
  text: string,
  excluded: readonly { start: number; end: number }[],
): { claims: string[]; loose: string[] } {
  const claims: string[] = [];
  let at = 0;
  let references = false;
  let runsOn = false;
  for (const line of text.split('\n')) {
    const span = { start: at, end: at + line.length };
    at = span.end + 1;
    references ||= REFERENCES.test(line);
    const notOwn = DENIED.test(line) || REFEREE.test(line);
    const own = !references && !runsOn && !notOwn && !isHeading(line) && !excluded.some((x) => overlaps(x, span));
    runsOn = notOwn && !ENDS.test(line);
    if (own) claims.push(withoutEmails(line).replace(/\bhttps?:\/\/\S+/giu, ' '));
  }
  return { claims, loose: [text] };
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
