// Which must-haves a CV mentions (AIV-P2-159). A mention is the candidate's claim: never a score, never "backed", never
// stored or written to assessment. Pure; AIV-P2-155 reuses it.
import { normaliseAlias } from '@credalent/jobs';
import { isSkillMention, listItems, namesFromCv, overlaps } from './cv.ts';
import { besideContacts, REFEREE, withoutEmails } from './cvContact.ts';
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
 * also finds Java in JavaScript, and a one-letter skill almost anywhere: then code cannot tell, the safe answer. Two forms,
 * each compared with its own: "CI+CD" is CI/CD without its plus, and "Security+" is found with it.
 */
const squeezed = (text: string): [string, string] => {
  const kept = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}+#]+/gu, '');
  return [kept, kept.replace(/(?<=\p{L})\+(?=\p{L})/gu, '')];
};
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
 * most must-haves ("some Python") cannot tell which of them the person has done. In a CV no model has read (`cvs`), a
 * term found only in its `loose` text, which may not be the person's own claim, cannot tell either: there it is looked for
 * inside words and over breaks too. A one-letter skill (C, R) counts there only as an item of a list: elsewhere it is as
 * often an initial or an address.
 */
export function matchMentions(
  mustHaves: readonly MustHaveTerms[],
  claims: readonly string[],
  cvs: readonly CvText[] = [],
): MustHaveMention[] {
  const texts = claims.map(padded);
  const lines = cvs.flatMap((cv) => cv.lines.map(padded));
  const listed = new Set(cvs.flatMap((cv) => cv.listed.map(padded)));
  const unsure = cvs.map((cv) => squeezed(cv.loose));
  const inLines = (term: string) =>
    // SAFETY: mutation check: one-letter skills matched in any line -> mentions.test.ts "one letter" failed
    term.trim().length > 1 ? lines.some((text) => text.includes(term)) : listed.has(term);
  const inLoose = (term: string) => {
    const [kept, stripped] = squeezed(term);
    return unsure.some((text) => text[0].includes(kept) || text[1].includes(stripped));
  };
  const linked = mustHaves.map((m) => new Set(m.skills.map(padded)));
  const shared = (term: string) => {
    const count = linked.filter((skills) => skills.has(term)).length;
    return linked.length >= SHARED_FROM && count > linked.length / 2;
  };
  return mustHaves.map((m) => {
    const terms = termsOf(m);
    const worded = new Set(wordedTerms(m));
    const named = terms.filter((term) => texts.some((text) => text.includes(term)) || inLines(term));
    const mention: Mention = named.some((term) => worded.has(term) || !shared(term))
      ? 'mentioned'
      : // SAFETY: mutation check: dropped `unsure` -> mentions.test.ts "a CV's own text" failed (read "not mentioned")
        terms.length === 0 || named.length > 0 || terms.some(inLoose)
        ? 'cannot_tell'
        : 'not_mentioned';
    return { competencyId: m.id, name: m.name, mention };
  });
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DENIED = /\b(?:no(?![.-])|not|never|nor|none|zero|except|without|lack(?:s|ing)?|unfamiliar)\b|n['’]t\b/iu;
const ENDS = /[.!?;]\s*$/u;
const REFERENCES = /^\P{L}*(?:references?|referees?)\P{L}*$/iu;
/** "Test automation:" or "TEST AUTOMATION": names a section, not what the person did. */
const isHeading = (line: string) =>
  /[:：]\s*$/u.test(line) ||
  (line === line.toUpperCase() && /\p{Lu}/u.test(line) && !/[,|;:•·]/u.test(line) && /\S\s+\S/u.test(line.trim()));

/** What code takes from a CV no model has read: the lines that are the person's own claims, their list items, all of it. */
export type CvText = { lines: string[]; listed: string[]; loose: string };

/**
 * AIV-P2-251: a skill found only in a denial, a line about a referee, a heading, the person's name or contacts, or across a
 * line end is one code cannot tell, so those are in `loose` alone. `excluded`: text aimed at the AI.
 */
// shortcut: denials are English and run on over one line end only, so "Playwright" with "No experience yet" under it reads
// as a mention, as does "I hope to learn X"; and a skill with other text between its words ("REST", a date column,
// "Assured") reads "not mentioned". Widen when recruiters see a wrong one. It never scores anyone.
export function claimsInText(text: string, excluded: readonly { start: number; end: number }[]): CvText {
  // "Ruby Santos" and "Maria C. Santos" are people.
  const names = namesFromCv(text).map(
    (name) =>
      new RegExp(
        String.raw`(?<!\p{L})${name
          .split(/\s+/)
          .map(escape)
          .join(String.raw`\s+`)}(?!\p{L})`,
        'giu',
      ),
  );
  const lines: string[] = [];
  const listed: string[] = [];
  let at = 0;
  let references = false;
  let runsOn = false;
  for (const line of text.split('\n')) {
    const span = { start: at, end: at + line.length };
    at = span.end + 1;
    references ||= REFERENCES.test(line);
    const notOwn = DENIED.test(line) || REFEREE.test(line);
    const own =
      !references &&
      !runsOn &&
      !notOwn &&
      !isHeading(line) &&
      !excluded.some((x) => overlaps(x, span)) &&
      !!besideContacts(line);
    runsOn = notOwn && !ENDS.test(line);
    if (!own) continue;
    // SAFETY: mutation check: the names left in -> mentions.test.ts "their own name" failed (read "mentioned")
    const claim = names
      .reduce((left, name) => left.replace(name, ' '), withoutEmails(line))
      .replace(/\bhttps?:\/\/\S+/giu, ' ');
    lines.push(claim);
    listed.push(...listItems(claim, 0).map((item) => item.value));
  }
  return { lines, listed, loose: text };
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
