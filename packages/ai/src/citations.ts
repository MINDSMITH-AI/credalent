import { z } from 'zod';
import { charEnd, fold, foldChar } from './fold.ts';
import type { Redaction } from './identifiers.ts';

// The citation contract (AIV-P0-028, ADR-006 points 3 to 5, AGENTS.md 1.6): the model sees numbered sources, every
// cited statement names the sources it rests on with a verbatim quote, and code, not the model, checks each quote and
// decides what is only a claim. Errors carry the task and a source label at most: never a quote, source text or the
// model's raw output (AGENTS.md 1.2).

export type SourceKind = 'cv' | 'repo' | 'document' | 'reference' | 'interview' | 'job_description';

/** One piece of text the model may cite. `id` is the caller's opaque id (an evidence id); it never reaches the model. */
export type Source = { id: string; kind: SourceKind; text: string; uri?: string };

// A statement citing the candidate's own account is a claim (zero in the backed score) unless a source about the
// candidate's work backs it too; the job description says nothing about the candidate, so it backs nothing.
// Here only `cv` sets `claim`: `document` stands for several evidence kinds, so evidence mapping decides per kind
// (modules/evidence/src/domain/mapping.ts, AIV-P1-087): a candidate-written source with no second, independent source
// is a claim, and every non-repository kind is capped below Strong.
const CANDIDATE_WORDS: ReadonlySet<SourceKind> = new Set(['cv']);
const BACKS_NOTHING: ReadonlySet<SourceKind> = new Set(['cv', 'job_description']);

// shortcut: any non-empty quote passes, so a one-word quote proves little; set a minimum if the eval set (AIV-P0-029)
// shows short quotes slipping through.
/** What the model returns for each citation: the source label it was shown (`S1`) and a quote from that source. */
export const citation = z.object({ sourceId: z.string(), quote: z.string().min(1) });

/** Makes an object schema a cited statement: the model must give at least one citation for it. */
export const cited = <T extends z.ZodRawShape>(item: z.ZodObject<T>) =>
  item.extend({ citations: z.array(citation).min(1) });

/**
 * A statement cited by whole lines (AIV-P1-793): its first and last line number in the call's one source, shown numbered
 * (`numberedLines` in client.ts), and `opens`, the first three words of its first line, which narrows the chance that a
 * wrong number stores another real line. An item with its own `text` (a role's dates) is held to that text instead, and
 * takes `lineRange` alone. Code cuts the words; the checked item also carries them as `text`, as the model saw them.
 * An answer holding such items may list `brokenWords`: words a line end breaks in two, closed in what is cut.
 */
export const lineRange = { line: z.int(), lastLine: z.int() };
export const onLines = <T extends z.ZodRawShape>(item: z.ZodObject<T>) =>
  item.extend({ opens: z.string(), ...lineRange });
/** One word or name cited by the line it is on (AIV-P1-793): the item's text must stand there, and is given back as the source writes it. */
export const onLine = <T extends z.ZodRawShape>(item: z.ZodObject<T>) => item.extend({ line: z.int() });

/**
 * A checked citation: the caller's source id, the exact source text quoted (a CV's words broken by a line end closed), and
 * its offsets for `EvidenceHighlight`.
 */
export type Citation = { sourceId: string; quote: string; start: number; end: number };

/** The model's output after the contract: every cited statement has checked citations and a `claim` flag set by code. */
export type Checked<T> = T extends { citations: unknown[] }
  ? { [K in keyof T]: K extends 'citations' ? Citation[] : Checked<T[K]> } & { claim: boolean }
  : T extends { line: number }
    ? { [K in keyof T]: Checked<T[K]> } & { citations: Citation[]; claim: boolean } & (T extends { lastLine: number }
          ? { text: string }
          : unknown)
    : T extends readonly (infer U)[]
      ? Checked<U>[]
      : T extends object
        ? { [K in keyof T]: Checked<T[K]> }
        : T;

// One failed rule as `path:code`: schema keys and list positions, then zod's issue code. Prompt schemas declare their
// keys (no z.record, enforced by prompts.test.ts), so a path never holds output text; anything else is dropped rather
// than logged (AGENTS.md 1.2).
const RULE = /^(?:[a-z][A-Za-z]{0,40}|\d{1,3})(?:\.(?:[a-z][A-Za-z]{0,40}|\d{1,3})){0,8}:[a-z_]{1,40}$|^:[a-z_]{1,40}$/;

/**
 * Which schema rules an answer broke, as `suggestions.0.weight:too_big` or `:custom` (a whole-answer rule), at most 5.
 * A refinement may name its rule in the schema (`params: { reason: 'question_too_long' }`, AIV-P1-113): the name stands
 * for `custom`. It is the schema author's word, never the model's, and passes the same pattern check.
 */
export const schemaRules = (
  issues: readonly { path: readonly PropertyKey[]; code: string; params?: Record<string, unknown> | undefined }[],
): string[] =>
  [
    ...new Set(
      issues.map((issue) => {
        const reason = issue.code === 'custom' ? issue.params?.['reason'] : undefined;
        return `${issue.path.map(String).join('.')}:${typeof reason === 'string' ? reason : issue.code}`;
      }),
    ),
  ]
    .filter((rule) => RULE.test(rule))
    .slice(0, 5);

/** The output did not parse or did not match the task's schema. Neither the output nor the schema error is kept. */
export class SchemaMismatch extends Error {
  override name = 'SchemaMismatch';
  /** Which rules failed (`schemaRules`), or `json:invalid` for text that is not JSON; never the output (AIV-P1-082). */
  readonly rules: readonly string[];
  constructor(task: string, rules: readonly string[]) {
    super(`AI task ${task} returned output that does not match its schema`);
    this.rules = rules;
  }
}

/** A statement that must be cited came back with no citations. */
export class UncitedOutput extends Error {
  override name = 'UncitedOutput';
  constructor(task: string) {
    super(`AI task ${task} returned a statement with no citations`);
  }
}

/** A citation names a source the model was not given, or quotes text that is not in that source. */
export class InvalidCitation extends Error {
  override name = 'InvalidCitation';
  readonly reason:
    | 'unknown source'
    | 'quote not in source'
    | 'lines not in source'
    | 'another line'
    | 'quotes removed text'
    | 'not a requested pair';
  constructor(
    task: string,
    label: string,
    reason: InvalidCitation['reason'],
    /** The quote the model wrote, for the client's second attempt only: never in the message, a log or telemetry. */
    quote?: string,
    /** The longest run of that quote found in its source (`longestRun`): offered to the second attempt only, same limits. */
    run?: string,
  ) {
    // The label comes from the model: named only when it has the shape we gave, so no model text reaches the message.
    super(`AI task ${task} cited ${/^S\d{1,4}$/.test(label) ? label : 'a source'}: ${reason}`);
    this.reason = reason;
    // Not enumerable, so no serialiser (pino's `err`, a span's exception event) carries source text out.
    Object.defineProperty(this, 'quote', { value: quote, enumerable: false });
    Object.defineProperty(this, 'run', { value: run, enumerable: false });
  }
  declare readonly quote?: string;
  declare readonly run?: string;
}

export const sourceLabel = (index: number) => `S${index + 1}`;

/**
 * Why a citation of code lines is refused (AIV-P1-194), or null: a file that was not sent (`lines` undefined), or a range
 * that does not lie inside it. Lines count from 1.
 */
export function codeCitationProblem(
  lines: number | undefined,
  startLine: number,
  endLine: number,
): 'citation_file' | 'citation_range' | null {
  if (lines === undefined) return 'citation_file';
  return startLine >= 1 && startLine <= endLine && endLine <= lines ? null : 'citation_range';
}

/** The lines of one of the candidate's files a source holds, both ends included (AIV-P1-191). */
export type CodeExcerptRange = { path: string; startLine: number; endLine: number };

/**
 * Why a question's citation of the candidate's code is refused (AIV-P1-191), or null: a file whose excerpt was not sent
 * (`excerpt` undefined, or another path), or lines outside the excerpt.
 */
export function codeExcerptProblem(excerpt: CodeExcerptRange | undefined, asked: CodeExcerptRange) {
  if (!excerpt || asked.path !== excerpt.path) return 'citation_file';
  const before = excerpt.startLine - 1;
  return codeCitationProblem(excerpt.endLine - before, asked.startLine - before, asked.endLine - before);
}

/**
 * The text as the model reads it, without layout that means nothing: line endings, space runs, a line's trailing spaces and
 * blank lines (live, one blank line moved a mapped level by up to 2). findQuote reads whitespace as one, so a quote of the
 * tidied text still resolves to offsets in the stored text. A line's leading indentation stays (it is nesting in code). Line breaks stay: a quote never crosses a list item.
 * shortcut: space-aligned columns lose their alignment (interior runs collapse); keep them if a table-heavy source shows
 * the model misreading it. Unicode form is left as written (offsets are in the stored text); fold it if a variant moves a grade.
 */
const tidyLayout = (text: string) =>
  text
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim())
    .map((line) => line.replace(/\S.*$/, (rest) => rest.replace(/\s+/g, ' ').trimEnd()))
    .join('\n');

// Where a line is numbered in parts: at a sentence end and, in a header line holding an email or a phone, between its
// parts. The separator is captured, so `split` gives it back and the offsets stay true.
// SAFETY: a full stop after a short title word, a degree or an initial ends no sentence: "Asst. Manager" cited from its
// second word on would store a more senior job than the CV claims.
// shortcut: a short list; add the abbreviations pilot CVs split at.
const ABBREVIATED = String.raw`(?<!(?:^|[\s(,/.])(?:Sr|Jr|Asst|Assoc|Dr|Mr|Mrs|Ms|Prof|Eng|Mgr|Dept|St|No|no|vs|Vs|\p{L}|\p{L}\.(?:Sc|Eng|Tech|Com))\.)`;
const SENTENCE_END = String.raw`(?<=[.!?\u061F])${ABBREVIATED}\s+(?=[\p{Lu}\p{sc=Arabic}[])`;
const SENTENCES = new RegExp(`(${SENTENCE_END})`, 'u');
const HEADER_PARTS = new RegExp(String.raw`(${SENTENCE_END}|\s?[|·•]\s?|,\s|\s[-–—]\s)`, 'u');
const HOLDS_CONTACT = /@|\+\s?\d[\d\s().-]{6,}\d|(?<![\d.])0\d{1,3}[\s-]?\d{3}[\s-]?\d{3,4}(?!\d)/;

/**
 * The numbered lines of a source, as offsets in it, blank ones left out. A line of several sentences (a paragraph) is
 * numbered sentence by sentence, so an excerpt is the statement alone and text aimed at the AI beside it can be left out;
 * a header line holding an email or a phone is numbered part by part, so a title beside it is not lost with it.
 */
function sourceLines(text: string): { start: number; end: number }[] {
  return [...text.matchAll(/[^\r\n]+/g)].flatMap(({ index, 0: line }) => {
    let from = index;
    return line.split(HOLDS_CONTACT.test(line) ? HEADER_PARTS : SENTENCES).flatMap((piece, i) => {
      const start = from + piece.length - piece.trimStart().length;
      from += piece.length;
      return i % 2 === 1 || !piece.trim() ? [] : [{ start, end: start + piece.trim().length }];
    });
  });
}

const numberLines = (text: string) =>
  sourceLines(text)
    .map(({ start, end }, i) => `${i + 1}| ${text.slice(start, end)}`)
    .join('\n');

/**
 * The sources as the model sees them, numbered in order, each in a block marked untrusted (AIV-P1-070). A closing tag
 * or a fake opening tag inside the text is neutralised, so a CV cannot end its own block or forge another one. The model is told the block is
 * data (client.ts UNTRUSTED_CONTENT_RULES); labels resolve only to the real sources and code sets `claim`, so even an
 * obeyed instruction cannot forge backing.
 */
export const formatSources = (sources: readonly Source[], tidy = false, numbered = false) =>
  sources
    .map((source, i) => {
      // Every ASCII `<`, not only `</source`: a zero-width character or a backslash inside a tag would slip past a
      // narrower match. checkOutput maps a quoted `&lt;` back to `<`. shortcut: look-alike brackets (`＜`) are left
      // as they are, since only `<` is structural; escape them too if an eval shows a model reading one as a tag.
      const shown = numbered ? numberLines(source.text) : tidy ? tidyLayout(source.text) : source.text;
      const text = shown.replaceAll('<', '&lt;');
      return `<source id="${sourceLabel(i)}" kind="${source.kind}" trust="untrusted">\n${text}\n</source>`;
    })
    .join('\n');

// What a PDF's layout leaves in extracted text and a model does not copy: list markers, and a dash standing alone
// between two spaces (a list dash or a date-range dash; never one between two figures, where it is a range of numbers).
// A list marker that opens a line starts a list item: a boundary a quote cannot cross (AIV-P1-156), since two items
// read together can say what neither says alone; a quote may still start or end on one. Inside a line
// ("Python \u2022 SQL") a marker, and a lone dash anywhere, read as a space on both sides of the comparison.
// shortcut: an item opened by a dash, a letter or an arrow ("-", "o", "\u2192") is not told from a date or sentence
// the PDF broke before its dash ("Jun 2020\n- Aug 2023") or from text, so a quote may still run into it; make those
// openers a boundary if pilot telemetry or an eval shows a quote joining such items.
const LIST_MARK = /[\u2022\u2023\u2043\u25AA\u25AB\u25CF\u25E6\u25A0\u27A2]/;
const DASH = /[-\u2013\u2014]/;
// Where a list item opened in the flattened text (a line-opening marker). findQuote refuses a needle holding one, so no match spans it.
const BOUNDARY = '\u0000';
const ENDS = new RegExp(`^[\\s${BOUNDARY}]+|[\\s${BOUNDARY}]+$`, 'g');

/** The nearest character that is not whitespace before (`step` -1) or after (`step` 1) `i`, or '' at an end. */
function nearest(text: string, i: number, step: -1 | 1): string {
  for (let k = i + step; k >= 0 && k < text.length; k += step) if (!/\s/.test(text.charAt(k))) return text.charAt(k);
  return '';
}

/**
 * `text` as it is compared: letters in compatibility forms folded ("\uFB01" to "fi", the shared rule in fold.ts),
 * layout marks and whitespace runs as one space.
 */
function flatten(text: string): { flat: string; at: number[] } {
  let flat = '';
  const at: number[] = []; // at[i]: the index in `text` of flat[i]
  // By whole character, so a letter outside the basic plane (a mathematical bold letter) folds too.
  for (let i = 0, next = 0; i < text.length; i = next) {
    next = charEnd(text, i);
    const char = text.slice(i, next);
    // Layout only when it stands alone: whitespace (or an end of the text) on both sides, and never beside another
    // mark or between two figures, however far apart: a rating drawn in dots and a range of numbers are content.
    const mark = LIST_MARK.test(char);
    let layout = false;
    // Only for a mark or a dash standing alone, so a long run of whitespace is walked once, not once per character.
    if ((mark || DASH.test(char)) && /^\s?$/.test(text.charAt(i - 1)) && /^\s?$/.test(text.charAt(i + 1))) {
      const [before, after] = [nearest(text, i, -1), nearest(text, i, 1)];
      layout = mark
        ? !LIST_MARK.test(before) && !LIST_MARK.test(after)
        : !(/\p{Nd}/u.test(before) && /\p{Nd}/u.test(after));
    }
    let opens = false;
    if (layout && mark) {
      let k = i - 1;
      while (k >= 0 && /[^\S\n]/.test(text.charAt(k))) k--;
      opens = k < 0 || text.charAt(k) === '\n';
    }
    const space = /\s/.test(char) || (layout && !opens);
    if (space && (flat === '' || flat.endsWith(' '))) continue;
    const folded = opens ? BOUNDARY : space ? ' ' : foldChar(char);
    // One entry per code unit, so an offset never drifts when a character folds to several.
    for (let k = 0; k < folded.length; k++) at.push(i);
    flat += folded;
  }
  return { flat, at };
}

/**
 * Where `quote` occurs in `text`, comparing with runs of whitespace collapsed to one space, lone dashes and list
 * markers read as a space, except a marker that opens a line, a boundary no quote crosses (AIV-P1-156), and letters'
 * compatibility forms folded (case, words, figures and punctuation must match): a CV extracted from a PDF keeps its
 * bullets, ligatures and line breaks, and a quote of it does not (AIV-P1-148). Offsets index the original text, so the
 * stored excerpt is the source's own characters.
 */
export function findQuote(text: string, quote: string): { start: number; end: number } | undefined {
  const { flat, at } = flatten(text);
  // A list marker the model copied ('- ', '* ', '1. ') is layout, not the author's words (AIV-P1-484).
  const needle = flatten(quote)
    .flat.replace(ENDS, '')
    .replace(/^(?:[-*]|\d+[.)])\s+/, '');
  const found = needle === '' || needle.includes(BOUNDARY) ? -1 : flat.indexOf(needle);
  if (found < 0) return undefined;
  return { start: at[found] ?? 0, end: charEnd(text, at[found + needle.length - 1] ?? 0) };
}

// One line break between a letter and a lower-case letter: where a PDF may have broken a word ("m\nerchants").
const WORD_BREAK = /(?<=\p{L})[^\S\n]*\n[^\S\n]*(?=\p{Ll})/gu;

/**
 * `text` with each word that `quote` writes whole closed again; a break `quote` reads as a space stays.
 * shortcut: a line-cited answer's `brokenWords` stand for the whole CV, not one quote, and match inside a longer word:
 * ["Notable", "into"] also joins "Not" / "able" and "in" / "to" elsewhere; ask for the line of each if a live run shows it.
 */
const closeBreaks = (text: string, quote: string) => {
  const words = flatten(quote).flat;
  return text.replace(WORD_BREAK, (gap, at: number) => {
    const before = /\p{L}+$/u.exec(text.slice(0, at))?.[0] ?? '';
    const after = /^\p{L}+/u.exec(text.slice(at + gap.length))?.[0] ?? '';
    const [whole, apart] = [flatten(before + after).flat, flatten(`${before} ${after}`).flat];
    return words.includes(whole) && !words.includes(apart) ? '' : gap;
  });
};

/**
 * `quote` in a CV whose lines break inside words, which a model quotes whole: its span in `text`, and the words of that
 * span with those breaks closed. Only for a `cv` source, whose lines are claims and back nothing: every other source, and
 * the guards that read a quote, keep `findQuote`'s exact words.
 * shortcut: "Not\nable" also reads as "Notable", as nothing in the text tells a broken word from two words; check both
 * halves against a word list if a pilot CV shows a claim read that way. Arabic has no lower case, so its broken words
 * are not found and the line is refused; add it when a pilot CV needs it.
 */
function findInBrokenLines(text: string, quote: string): { start: number; end: number; quote: string } | undefined {
  if (text.search(WORD_BREAK) < 0) return undefined;
  const needle = flatten(quote).flat.trim().replaceAll(' ', '');
  // Compared without spaces to find the place only.
  let squeezed = '';
  const at: number[] = [];
  const { flat, at: flatAt } = flatten(text);
  for (let i = 0; i < flat.length; i++)
    if (flat[i] !== ' ') {
      squeezed += flat[i];
      at.push(flatAt[i] ?? 0);
    }
  let found = needle ? squeezed.indexOf(needle) : -1;
  // A real quote is found at its first place or two; the cap bounds a file made to repeat it.
  for (let tried = 0; found >= 0 && tried < 20; tried++, found = squeezed.indexOf(needle, found + 1)) {
    const start = at[found] ?? 0;
    const end = charEnd(text, at[found + needle.length - 1] ?? 0);
    const joined = closeBreaks(text.slice(start, end), quote);
    // SAFETY: the exact comparison decides: with only those breaks closed, the text must hold the quote word for word.
    if (findQuote(joined, quote)) return { start, end, quote: joined };
  }
  return undefined;
}

/** Where a source holds `quote`: word for word, or in a CV with the words its lines break closed (`quote` then set). */
export const findCited = (
  source: Pick<Source, 'kind' | 'text'>,
  quote: string,
): { start: number; end: number; quote?: string } | undefined =>
  findQuote(source.text, quote) ?? (source.kind === 'cv' ? findInBrokenLines(source.text, quote) : undefined);

/** The most numbered lines one item may cite: a sentence a PDF breaks into short lines, never a section. */
const MAX_CITED_LINES = 8;
// What opens a list item: a dash, an arrow, a middle dot, a lone "o" (a hollow bullet) or a number before a space; or a
// bullet sign, a word processor's private-use one too, with or without one. SAFETY: never the first sign of a rating
// drawn in stars or dots, which is content: cutting it would understate the candidate. An Arabic line may start with a
// direction mark.
const ITEM_MARK =
  /^[\u200E\u200F]*(?:(?:[-\u2013\u2014*\u2192\u00B7]|o|\d+[.)])\s+|[\u2022\u2023\u2043\u25AA\u25AB\u25CF\u25E6\u25A0\u27A2\u27A4\u25BA\u25B6\u2605\u2606\u2713\u2714\u25C6\u2756\uF000-\uF0FF](?!\s*[\u25A0-\u25FF\u2605\u2606])\s*)/;
// A date a PDF broke before its dash ("Jun 2020" / "- Aug 2023") opens no item.
const DASHED_DATE =
  /^[\u200E\u200F]*[-\u2013\u2014]\s+(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4}|\d{1,2}[./]\d{4}|Present|Current|Now|Ongoing)(?=\s*(?:$|[-\u2013\u2014)]|to\b))/i;

/**
 * The words on lines `line` to `lastLine` of `text`, without the list marker that opens them, or undefined for lines that
 * are not there, a range out of order or longer than a sentence runs, or one that runs into another list item (AIV-P1-156).
 * SAFETY: refused, never clamped to a line that exists.
 */
function linesSpan(text: string, line: number, lastLine: number): { start: number; end: number } | undefined {
  const lines = sourceLines(text);
  if (codeCitationProblem(lines.length, line, lastLine) || lastLine - line >= MAX_CITED_LINES) return undefined;
  const range = lines.slice(line - 1, lastLine);
  const [start, end] = [range[0]?.start ?? 0, range.at(-1)?.end ?? 0];
  const shown = range.map((l) => text.slice(l.start, l.end));
  if (shown.slice(1).some((l) => ITEM_MARK.test(l) && !DASHED_DATE.test(l))) return undefined;
  const { flat, at } = flatten(text.slice(start, end));
  const words = flat.replace(ENDS, '');
  if (!words) return undefined;
  const opens = flat.indexOf(words);
  const from = opens + (ITEM_MARK.exec(words)?.[0].length ?? 0);
  return {
    start: start + (at[from] ?? 0),
    end: start + charEnd(text.slice(start, end), at[opens + words.length - 1] ?? 0),
  };
}

// A line's words as its opening is compared: letters and figures only, folded, accents aside, so a bullet no list here
// names, an apostrophe or a hyphen the model writes its own way refuses nothing.
const openingWords = (text: string) =>
  fold(text.replaceAll('&lt;', '<').trim().replace(ITEM_MARK, ''))
    .normalize('NFD')
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean);

/**
 * Whether a line opens with the words the model copied from it: two at least, when it has two.
 * shortcut: this narrows a wrong line number, it does not rule one out: lines that open alike ("Responsible for the") are
 * not told apart, an answer giving only the signs of a spaced rating ("● ● ●") is refused, and nothing checks `lastLine`, so a statement may take in the line after it; ask for its last words too
 * if the live run (#1892) shows either.
 */
function opensWith(line: string, words: string): boolean {
  const [own, asked] = [openingWords(line), openingWords(words)];
  const n = Math.min(own.length, asked.length);
  return n >= Math.max(1, Math.min(2, own.length)) && own.slice(0, n).every((word, i) => word === asked[i]);
}

// Arabic-Indic and Persian digits as plain ones: each ends in its own value (U+0660, U+06F0).
const plainDigits = (text: string) =>
  text.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) & 0xf));

/**
 * Whether the lines cited for a role's dates hold them: as written, or a figure of them where the model reworded them.
 * shortcut: "Jan '20" does not hold "2020", so a role dated that way is dropped when the model writes the year out; read
 * two-digit years if the live run (#1892) shows it.
 */
const holdsDates = (lines: string, dates: string) =>
  !!findQuote(lines, dates) ||
  (plainDigits(dates).match(/\d{2,}/g) ?? []).some((figure) => plainDigits(lines).includes(figure));

/** Where `text` holds `words` as words of their own, compared as `findQuote` does: "Java" is not in "JavaScript", nor "C" in "C++". */
function findWords(text: string, words: string): { start: number; end: number } | undefined {
  const { flat, at } = flatten(text);
  const needle = flatten(words).flat.replace(ENDS, '');
  const latin = /\p{sc=Latin}/u; // Arabic joins "and" and "the" to a word, so only a Latin one has edges
  for (let i = needle ? flat.indexOf(needle) : -1; i >= 0; i = flat.indexOf(needle, i + 1)) {
    const inside =
      (latin.test(needle.charAt(0)) && latin.test(flat.charAt(i - 1))) ||
      (latin.test(needle.at(-1) ?? '') && /^(?:\p{sc=Latin}|#|\+\+)/u.test(flat.slice(i + needle.length)));
    if (!inside) return { start: at[i] ?? 0, end: charEnd(text, at[i + needle.length - 1] ?? 0) };
  }
  return undefined;
}

/**
 * The sentence or line of `text` around the longest run (in characters) of at least three words and 15 characters of
 * `quote` that `text` holds, in the source's own characters, or undefined: what a second attempt may quote when its
 * first quote joined a label to a line or added a word (AIV-P1-150). Runs are compared as `findQuote` does.
 */
function longestRun(text: string, quote: string): string | undefined {
  // shortcut: only the first 40 words of a quote are tried, to bound the work; raise it if a longer quote is mis-quoted.
  const words = flatten(quote).flat.split(' ').filter(Boolean).slice(0, 40);
  const { flat, at } = flatten(text); // once: each try below is one search of it
  let best: { start: number; length: number } | undefined;
  for (let i = 0; i + 2 < words.length; i++) {
    let run = '';
    for (let j = i; j < words.length; j++) {
      const word = words[j] ?? '';
      if (word.includes(BOUNDARY)) break;
      const next = run ? `${run} ${word}` : word;
      const found = flat.indexOf(next);
      if (found < 0) break;
      run = next;
      if (j - i >= 2 && run.length >= 15 && run.length > (best?.length ?? 0))
        best = { start: found, length: run.length };
    }
  }
  if (!best) return undefined;
  const [from, to] = [at[best.start] ?? 0, charEnd(text, at[best.start + best.length - 1] ?? 0)];
  // The sentence or line around it, so the model quotes a whole item and not a clipped tail (live: a run that began
  // mid-sentence was copied as it was). Still one unbroken run of the source; a very long one stays the bare run.
  const open = [...text.slice(0, from).matchAll(/[.!?]\s+|\n\s*/g)].at(-1);
  const close = /^(?:[^\n.!?]|[.!?](?=\S))*(?:[.!?](?=\s|$))?/.exec(text.slice(to));
  const [start, end] = [open ? open.index + open[0].length : 0, to + (close?.[0].length ?? 0)];
  return end - start > 500 ? text.slice(from, to) : text.slice(start, end);
}

// Set in code, whatever `claim` the model gave, so only the sources decide it.
const claimOf = (kinds: SourceKind[]) =>
  kinds.some((kind) => CANDIDATE_WORDS.has(kind)) && kinds.every((kind) => BACKS_NOTHING.has(kind));

type LineItem = { line: number; lastLine?: number; opens?: string; text?: string; [key: string]: unknown };

/**
 * Parses the model's raw text against `schema` and the citation contract, or throws one of the three errors above.
 * With `onDropped`, a list element whose citation is invalid is left out (and `onDropped` called once per element)
 * instead of rejecting the whole answer: for extraction, where one bad statement must not lose the rest (AIV-P1-025),
 * and for suggested questions, where one bad question must not lose the set (AIV-P1-158).
 * With `redaction` (identifiers.ts, AIV-P1-080), quotes are checked against the text the model saw and their offsets and
 * quote returned in the original source.
 */
export function checkOutput<S extends z.ZodType>(
  task: string,
  text: string,
  schema: S,
  sources: readonly Source[],
  onDropped?: (reason: InvalidCitation['reason']) => void,
  redaction?: Redaction,
): Checked<z.infer<S>> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new SchemaMismatch(task, ['json:invalid']);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const uncited = parsed.error.issues.every(
      (issue) => issue.path.at(-1) === 'citations' && (issue.code === 'too_small' || issue.code === 'invalid_type'),
    );
    throw uncited ? new UncitedOutput(task) : new SchemaMismatch(task, schemaRules(parsed.error.issues));
  }

  const brokenWords = (z.object({ brokenWords: z.array(z.string()) }).safeParse(json).data?.brokenWords ?? []).join(
    ' ',
  );
  const byLabel = new Map(sources.map((source, i) => [sourceLabel(i), i]));
  const dropped = Symbol('dropped');
  const keep = (element: unknown) => {
    try {
      return check(element);
    } catch (error) {
      if (!onDropped || !(error instanceof InvalidCitation)) throw error;
      onDropped(error.reason);
      return dropped;
    }
  };
  /** The source's own words at a span of the text the model saw, each word of `closed` that a line end breaks closed. */
  const cut = (index: number, source: Source, found: { start: number; end: number }, closed?: string): Citation => {
    const span = redaction ? redaction.original(index, found) : found;
    if (!span) throw new InvalidCitation(task, sourceLabel(index), 'quotes removed text');
    const own = source.text.slice(span.start, span.end);
    const quote = closed ? closeBreaks(own, closed) : own;
    // The redaction read the words broken, so the words closed again are held to it too.
    if (quote !== own && redaction && !redaction.clean(quote))
      throw new InvalidCitation(task, sourceLabel(index), 'quotes removed text');
    return { sourceId: source.id, quote, ...span };
  };
  const checkLines = (item: LineItem) => {
    const [source] = sources;
    if (!source) throw new InvalidCitation(task, sourceLabel(0), 'unknown source');
    const seen = redaction?.sources[0]?.text ?? source.text;
    const { line, lastLine } = item;
    const lines = linesSpan(seen, line, lastLine ?? line);
    if (!lines) throw new InvalidCitation(task, sourceLabel(0), 'lines not in source');
    const claim = claimOf([source.kind]);
    if (lastLine !== undefined) {
      // SAFETY: the line must be the one the model read: an off-by-one number would store a real but wrong claim.
      const first = linesSpan(seen, line, line);
      const held =
        typeof item.text === 'string'
          ? holdsDates(seen.slice(lines.start, lines.end), item.text)
          : !!first && opensWith(seen.slice(first.start, first.end), item.opens ?? '');
      if (!held) throw new InvalidCitation(task, sourceLabel(0), 'another line');
      const own = cut(0, source, lines, brokenWords);
      // SAFETY: a name a line end breaks in two passed the redaction, and the model may not say the word is broken.
      const joined = own.quote.replace(WORD_BREAK, '');
      if (joined !== own.quote && redaction && !redaction.clean(joined))
        throw new InvalidCitation(task, sourceLabel(0), 'quotes removed text');
      return {
        text: closeBreaks(seen.slice(lines.start, lines.end), brokenWords).replace(/\s+/g, ' '),
        ...item,
        citations: [own],
        claim,
      };
    }
    // SAFETY: a word the model gives is kept only where its line holds it, and in the source's own characters.
    const [key, words] = Object.entries(item).find((entry) => typeof entry[1] === 'string') ?? ['', ''];
    const at = findWords(seen.slice(lines.start, lines.end), String(words));
    if (!at) throw new InvalidCitation(task, sourceLabel(0), 'quote not in source');
    const own = cut(0, source, { start: lines.start + at.start, end: lines.start + at.end });
    return { ...item, [key]: own.quote, citations: [own], claim };
  };
  const check = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(keep).filter((element) => element !== dropped);
    if (node === null || typeof node !== 'object') return node;
    const entries = Object.entries(node).filter(([key]) => key !== 'citations');
    const out = Object.fromEntries(entries.map(([key, value]) => [key, check(value)]));
    if ('line' in node && !('citations' in node)) return checkLines(out as LineItem);
    if (!('citations' in node)) return out;
    const kinds: SourceKind[] = [];
    const citations = (node.citations as z.infer<typeof citation>[]).map(({ sourceId: label, quote }): Citation => {
      const index = byLabel.get(label);
      const source = index === undefined ? undefined : sources[index];
      if (index === undefined || !source) throw new InvalidCitation(task, label, 'unknown source');
      // The model saw the redacted text, and `<` as `&lt;` (formatSources), so a quote may carry either back.
      const seen = redaction?.sources[index]?.text ?? source.text;
      const unescaped = quote.replaceAll('&lt;', '<');
      const found: ReturnType<typeof findCited> =
        findQuote(seen, quote) ?? findCited({ kind: source.kind, text: seen }, unescaped);
      if (!found)
        throw new InvalidCitation(
          task,
          label,
          'quote not in source',
          quote,
          onDropped ? undefined : longestRun(seen, quote),
        );
      kinds.push(source.kind);
      return cut(index, source, found, found.quote);
    });
    return { ...out, citations, claim: claimOf(kinds) };
  };
  return check(parsed.data) as Checked<z.infer<S>>;
}
