// The CV against one job's public words (AIV-P3-011): no model. The match aid is adapted from Resume-Matcher
// (Apache-2.0), apps/backend/app/services/ats.py (`WEIGHTS`, `compute_ats_score`, `compute_title_match`,
// `compute_date_consistency`, `compute_section_completeness`), and modified: rewritten in TypeScript over the text layer,
// competency names as the job's skills, recommendations left out. See THIRD_PARTY_NOTICES.md.
// SAFETY: for the candidate's own screen only; never stored, and no recruiter-side module may import it (AGENTS.md 1.8).
import { EMAIL, hasPhone } from './checks.ts';
import { extractKeywords, inLowered, keywordInText, missingKeywords } from './keywords.ts';
import { outline, type CvOutline } from './outline.ts';
import type { CvExtraction, CvJob, CvJobMatch } from './types.ts';
import { checkWriting } from './writing.ts';

export const WEIGHTS = { keywords: 40, skills: 20, title: 15, sections: 15, dates: 10 };
type Part = keyof typeof WEIGHTS;

/** The weighted mean of the parts that could be scored: a null part's weight is shared across the rest. */
export function weighted(parts: Record<Part, number | null>): number {
  const scored = (Object.keys(WEIGHTS) as Part[]).filter((part) => parts[part] !== null);
  const total = scored.reduce((sum, part) => sum + WEIGHTS[part], 0);
  return Math.round(scored.reduce((sum, part) => sum + (parts[part] as number) * WEIGHTS[part], 0) / total);
}

const share = (words: readonly string[], has: (word: string) => boolean) =>
  words.length ? (words.filter(has).length / words.length) * 100 : null;

// NFKC can turn one character into eighteen, after the reader's own cap: cut again, so matching stays bounded.
const MAX_CHARACTERS = 100_000;
const normalised = (text: string) => text.normalize('NFKC').slice(0, MAX_CHARACTERS);

const TITLE_STOP = new Set(['a', 'an', 'and', 'the', 'of', 'for', 'in', 'to', 'at']);
const tokens = (text: string) =>
  new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !TITLE_STOP.has(word)));

/** 100: the exact title in the headline. 75: in the summary. Up to 50: shared words. Null with no headline to read. */
export function titleMatch(
  title: string,
  { headline, summary }: Pick<CvOutline, 'headline' | 'summary'>,
): number | null {
  if (keywordInText(title, headline)) return 100;
  if (keywordInText(title, summary)) return 75;
  const wanted = [...tokens(title)];
  if (!headline || !wanted.length) return null;
  const has = tokens(headline);
  return (wanted.filter((word) => has.has(word)).length / wanted.length) * 50;
}

const YEAR = '(?:19|20)\\d{2}';
const MONTH =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE = new RegExp(
  `(?<iso>\\b${YEAR}[-/]\\d{1,2}\\b)|(?<numeric>\\b\\d{1,2}[/.-]${YEAR}\\b)|(?<nameYear>\\b${MONTH}\\.?,?\\s+${YEAR}\\b)` +
    `|(?<nameShortYear>\\b${MONTH}\\.?\\s+'\\d{2}\\b)|(?<year>\\b${YEAR}\\b)`,
  'gi',
);

/** The share of dates written the most common way; null under two dates. */
export function dateConsistency(text: string): number | null {
  const styles = new Map<string, number>();
  for (const match of text.matchAll(DATE)) {
    const style = Object.keys(match.groups ?? {}).find((key) => match.groups?.[key] !== undefined) as string;
    styles.set(style, (styles.get(style) ?? 0) + 1);
  }
  const total = [...styles.values()].reduce((sum, n) => sum + n, 0);
  return total < 2 ? null : (Math.max(...styles.values()) / total) * 100;
}

/** shortcut: "English" is a text mostly in Latin letters, so a French CV gets the English rules; detect with Arabic. */
const isEnglish = (text: string) =>
  (text.match(/\p{Script=Latin}/gu)?.length ?? 0) >= 0.9 * (text.match(/\p{L}/gu)?.length ?? 0);

export function matchJob(doc: CvExtraction, job: CvJob): CvJobMatch {
  const body = normalised(doc.text);
  const text = normalised([body, doc.textBoxText, doc.marginText].join('\n'));
  const cv = outline(body);
  const haystack = text.toLowerCase();
  const found = new Map<string, boolean>();
  const has = (word: string) => found.get(word) ?? found.set(word, inLowered(word, haystack)).get(word) === true;
  const keywords = extractKeywords(
    [job.title, job.description, ...job.competencies.flatMap((c) => [c.name, c.candidateEvidence])]
      .filter(Boolean)
      .join('\n'),
  );
  const contact = EMAIL.test(text) || hasPhone(text);
  const sections = (['summary', 'experience', 'education', 'skills'] as const).filter((s) => cv.found.has(s)).length;
  return {
    missing: missingKeywords(keywords, has),
    writing: isEnglish(body) && cv.entries.length ? checkWriting(cv.entries) : null,
    aid: weighted({
      keywords: share(keywords, has),
      // shortcut: a competency counts only when the CV writes its name whole, as the source's skills do.
      skills: share(
        job.competencies.map((c) => c.name),
        has,
      ),
      title: titleMatch(job.title, cv),
      sections: ((sections + Number(contact)) / 5) * 100,
      dates: dateConsistency(cv.dated),
    }),
  };
}
