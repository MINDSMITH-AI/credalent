// Adapted from Resume-Matcher (Apache-2.0), apps/frontend/lib/utils/keyword-matcher.ts (`extractKeywords`,
// `keywordInText`), and modified: stop words reformatted and de-duplicated, the missing list added, highlighting and
// resume-data flattening left out. See THIRD_PARTY_NOTICES.md.

// English stop words and job-advert filler.
const STOP_WORDS = new Set(
  `a an the i me my myself we our ours ourselves you your yours yourself yourselves he him his himself she her hers
  herself it its itself they them their theirs themselves what which who whom this that these those am is are was
  were be been being have has had having do does did doing will would could should might must shall can need dare
  ought used and but if or because as until while of at by for with about against between into through during
  before after above below to from up down in out on off over under again further then once nor so yet both either
  neither not only here there when where why how all each every few more most other some such no own same than too
  very just also now etc within role position job work working team company looking seeking required requirements
  responsibilities qualifications preferred experience years year ability skills knowledge strong excellent good
  great well include including includes may like e.g i.e via join plus similar using familiarity familiar
  equivalent bonus comfort comfortable ideal ideally candidate opportunity environment inc ltd llc us and/or`.split(
    /\s+/,
  ),
);

const MIN_WORD_LENGTH = 3;
const MAX_MISSING = 10;

// Han, Kana and Hangul.
const CJK =
  '[\\u1100-\\u11ff\\u3040-\\u30ff\\u3130-\\u318f\\u31f0-\\u31ff\\u3400-\\u9fff\\ua960-\\ua97f' +
  '\\uac00-\\ud7ff\\uf900-\\ufaff\\uff66-\\uffdc\\u{1b000}-\\u{1b16f}\\u{20000}-\\u{3ffff}]';
const CJK_RE = new RegExp(CJK, 'u');
// A CJK character also ends a term, so a Latin skill written next to CJK text still matches.
const WORD = '[\\p{L}\\p{N}_]';
const TERM_START = `(?:(?<!${WORD})|(?<=${CJK}))`;
const TERM_END = `(?:(?!${WORD})|(?=${CJK}))`;

// Letters and digits joined by . - / (Node.js, CI/CD), an optional leading dot (.NET) and trailing + or # (C++, C#).
const TERM_RE = /\.?[\p{L}\p{N}]+(?:[.\-/][\p{L}\p{N}]+)*[+#]*/gu;

const escapeRegExp = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** Terms in posting order. Slashes split words (Python/Django) but keep short pairs (CI/CD, UI/UX). */
function terms(text: string): string[] {
  return (text.match(TERM_RE) ?? []).flatMap((term) => {
    const parts = term.split('/');
    return parts.length > 1 && parts.some((part) => part.length > 3) ? parts : [term];
  });
}

/**
 * The words of a job's text, lower case, in the order it states them.
 * shortcut: CJK text has no word breaks to split on, so no keyword is taken from it; add a segmenter with Arabic and
 * CJK job posts.
 */
export function extractKeywords(text: string): string[] {
  const keywords = new Set<string>();
  for (const term of terms(text)) {
    const word = term.toLowerCase();
    // Two-letter acronyms (AI, ML, QA) and C# count despite their length.
    const significant = word.length >= MIN_WORD_LENGTH || /[+#]/.test(word) || /^\p{Lu}{2}$/u.test(term);
    if (significant && !STOP_WORDS.has(word) && !/^[\p{N}.\-/]+$/u.test(word) && !CJK_RE.test(word)) keywords.add(word);
  }
  return [...keywords];
}

/** `keywordInText` over text already lower-cased, so a long CV is lower-cased once and not once a keyword. */
export function inLowered(keyword: string, haystack: string): boolean {
  const term = keyword.trim().toLowerCase();
  if (!term) return false;
  if (CJK_RE.test(term)) return haystack.includes(term);
  return new RegExp(`${TERM_START}${escapeRegExp(term)}${TERM_END}`, 'u').test(haystack);
}

/** Whether a keyword appears in text: a CJK substring, or a whole term otherwise. */
export const keywordInText = (keyword: string, text: string): boolean => inLowered(keyword, text.toLowerCase());

/** The keywords the CV lacks, in the job's order, at most ten (services/ats.py). `has` says which it holds. */
export const missingKeywords = (keywords: readonly string[], has: (keyword: string) => boolean): string[] =>
  keywords.filter((keyword) => !has(keyword)).slice(0, MAX_MISSING);
