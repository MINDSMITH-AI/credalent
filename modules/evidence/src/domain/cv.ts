// CV parsing (AIV-P1-025): pure rules over Document Intelligence's layout and the model's checked extraction. A CV says
// what someone claims and never proves it, so every item made here is "Claim awaiting validation", strength Claim only.
// Every excerpt is the CV's own text, sliced from it by offset, so nothing here can add a word the CV does not have.
// The date and skill repair passes are adapted from Resume-Matcher's `restore_dates_from_markdown` and
// `restore_skills_from_markdown` (Apache-2.0, modified): THIRD_PARTY_NOTICES.md.
import { arabicNamesIn } from './arabicName.ts';
import { REFEREE } from './cvContact.ts';
import type { UnusualContent } from '@credalent/ai';
import type { EvidenceItem } from './evidence.ts';
import { MAX_LINK_LENGTH } from './link.ts';
import { isGitHubLogin, parseRepositoryUrl } from './repository.ts';

/**
 * `waiting`: the workspace's daily AI budget is spent and the parse is scheduled for the next UTC day (AIV-P1-089).
 * `refused`: Azure's content filter refused the CV's text, so a person reads it (AIV-P1-136).
 * `read`: a held person's CV, its text read and kept; the model parses it once a person picks them (AIV-P2-251).
 * `needs_name`: a person picked them, and the CV shows no name to hide from the model; it is parsed once they are named.
 */
export const CV_PARSE_STATUSES = [
  'pending',
  'waiting',
  'read',
  'needs_name',
  'parsed',
  'unreadable',
  'refused',
  'failed',
] as const;
export type CvParseStatus = (typeof CV_PARSE_STATUSES)[number];
/**
 * A parse still `pending` this long after it was asked for is shown as failed and may be retried (AIV-P1-165, 20 minutes
 * since AIV-P1-424, so a model outage's first retry 15 minutes later does not read as failed): usually its last delivery was lost, since only the last one writes `failed`.
 * shortcut: ten slow deliveries (each up to the 2.5-minute analysis limit, plus back-off) or a long scan can outlast it,
 * so "Try again" may be offered while a delivery is still in flight; the status guards make the second read a no-op
 * (cv-parse.test.ts). Store each delivery's start and time out from the last one if pilot recruiters see it.
 */
export const PARSE_GIVE_UP_MS = 20 * 60_000;

// Heading and title words that are never part of a name. Words that are also real name parts ("Key", "Work", "Abu")
// stay out: a two-word heading is caught by its other word ("Key Achievements", "Work History", "Abu Dhabi").
const NOT_A_NAME =
  /\b(curriculum|vitae|resume|résumé|cv|profile|summary|contact|about|personal|experience|education|skills|objective|engineer|developer|manager|designer|analyst|scientist|consultant|architect|director|lead|senior|junior|intern|specialist|officer|coordinator|administrator|assistant|accountant|executive|representative|tester|qa|software|product|project|technical|professional|career|employment|history|achievements|competencies|qualifications|certifications|projects|languages|references|details|united|emirates|arab|saudi|kingdom|dubai|riyadh|dhabi)\b/iu;
const PARTICLE = /^(?:bin|bint|ben|ibn|van|von|de|del|da|di|al|el|abu)$/u;
const NAME_WORD = /^(?!\p{Ll})\p{L}[\p{L}\p{M}'’.-]*$/u;

/**
 * What may follow the name on its line: a spaced dash, bar or dot ("Priya Nair – Senior AI Engineer"), a comma ("Sara
 * Al Qahtani, Senior AI Engineer"), or a tab or wide gap, as a table or header row reads ("Sara Al Qahtani   sara@…").
 */
const AFTER_NAME = /\s+[–—|·•-]\s+|,|\t|\s{2,}/u;
/** A line's words before its first address, and the address's own part before the @. */
const ADDRESS_AFTER = /^(.{1,120}?)\s([^\s@]{1,64})@/u;
const NAME_LABEL = /^(?:full\s+)?name\s*[:：]\s*/iu;
/** A note in brackets beside the name, such as pronouns: "Sara Al Qahtani (she/her)". */
const BRACKETED = /\s*\([^)]*\)/gu;
/** Lines read for the name: a header of address and contact lines can come first. */
const NAME_LINES = 8;
const MAX_NAME_LINE = 300;
/** Particles that stay in lower case inside a name: "TARIQ BIN NASSER" -> "Tariq bin Nasser". */
const LOWER_PARTICLE = /^(?:bin|bint|ben|ibn|van|von|de|del|da|di)$/u;
/** Particles that keep only their first letter capitalised inside a name: "Sara AL Qahtani" -> "Sara Al Qahtani". */
const CAPITAL_PARTICLE = /^(?:al|el|abu)$/u;

const capitalise = (word: string) => word.toLowerCase().replace(/(^|[-'’])\p{L}/gu, (c) => c.toUpperCase());

/**
 * "MARIA SANTOS" -> "Maria Santos", "huda al mansoori" -> "Huda Al Mansoori", "O'BRIEN-AL NUAIMI" -> "O'Brien-Al
 * Nuaimi"; a name in mixed case keeps its words, but a particle between its first and last word is put in particle
 * case wherever it is (AIV-P1-172: "Sara AL Qahtani" -> "Sara Al Qahtani").
 */
// shortcut: capitals inside a part are lost ("MCDONALD" -> "Mcdonald"); the recruiter corrects the name on the profile.
const nameCase = (name: string) => {
  const recase = name === name.toUpperCase() || name === name.toLowerCase();
  return name
    .split(' ')
    .map((word, i, words) => {
      const lower = word.toLowerCase();
      if (i > 0 && i < words.length - 1 && LOWER_PARTICLE.test(lower)) return lower;
      if (i > 0 && i < words.length - 1 && CAPITAL_PARTICLE.test(lower)) return capitalise(lower);
      return recase ? (LOWER_PARTICLE.test(lower) ? lower : capitalise(word)) : word;
    })
    .join(' ');
};

// Words that open a job title ("Backend engineer", "AI engineer") and are never a name part (AIV-P1-159). The acronyms
// match in capitals only, so a name part spelled "Ai" is still read.
// shortcut: a name with a qualifier as a part (any case: "Data", "Web") or an acronym in capitals is not read (the parse
// fails closed), and a title read onto the name line keeps an unlisted first word ("Mark Reyes Payments engineer" ->
// "Mark Reyes Payments"); corroborate with the CV's email or read DI's lines if pilot CVs show either.
const TITLE_QUALIFIER = /\b(backend|frontend|full-?stack|data|devops|cloud|platform|machine|mobile|web)\b/iu;
const TITLE_ACRONYM = /^(AI|ML|LLM|NLP|UX|UI)$/u;

/**
 * The words of a line before its first heading or title word, so a name with its title beside it on one line, as a
 * layout read can join them ("Sara Al Qahtani Senior AI Engineer"), is still the name; a heading alone leaves nothing.
 */
const beforeTitle = (line: string) => {
  const words = line.split(/\s+/);
  const at = words.findIndex((w) => NOT_A_NAME.test(w) || TITLE_QUALIFIER.test(w) || TITLE_ACRONYM.test(w));
  return (at < 0 ? words : words.slice(0, at)).join(' ');
};

/**
 * The applicant's name, read locally from the first lines of the CV (two to five words of letters, none starting in
 * lower case, before any title, contact detail or bracketed note on the line, AIV-P1-172), so it is known before any text goes to the model (AIV-P1-090). A section heading is never the name, what
 * follows the name on its line after a spaced dash or bar is cut, and a name in capitals is put in name case
 * (AIV-P1-165 §8). Null when no line looks like a name.
 */
// shortcut: a name that does not start one of the first eight lines is not found (the parse then fails closed), and a
// non-name line of two to five capitalised words that avoids the deny list above can be taken for one (it then renames the
// applicant and redacts the wrong words; the recruiter corrects it on the profile, AIV-P1-165), as can a first line in
// lower case of two to four words (AIV-P1-172); upgrade to
// corroborating the name with the CV's email address, or a name-only pass, if pilot CVs show either.
export function nameFromCv(text: string): string | null {
  for (const [i, line] of headerOf(text).entries()) {
    const latin = latinNamesIn(line, i === 0)[0];
    const arabic = arabicNamesIn(line)[0];
    // A line with both names gives the one it starts with, so a CV in English keeps its name in English.
    const name = STARTS_IN_ARABIC.test(line) ? (arabic ?? latin) : (latin ?? arabic);
    if (name) return name;
  }
  return nameBesideContact(text);
}

/** Lower case, without accents, digits or marks: as an address spells a name. */
const lettersOf = (value: string) =>
  value
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^\p{L}]/gu, '');

/**
 * The name on the CV's first line with an address joined after it ("Nadia Petrova nadia.petrova@example.com"),
 * AIV-P1-800. Asked only when no line is a name on its own.
 */
// SAFETY: taken only when the address spells it: whole, first and last, or one of them as an initial. A place beside a
// phone or an address is never the person: their real name would then go to the model (AGENTS.md 1.2), where no name
// stops the parse and asks a person for it.
// shortcut: a company on line 1 with an address spelling it ("Falcon Offices falconoffices@") and no readable name below
// is still taken; ask for the name in every joined case if a pilot CV shows one.
function nameBesideContact(text: string): string | null {
  const [, before = '', address = ''] = ADDRESS_AFTER.exec(headerOf(text)[0] ?? '') ?? [];
  const name = latinNameIn(before, true);
  const parts = name ? partsOf(name) : [];
  if (!name || parts.length < 2) return null;
  const [first = '', last = ''] = [parts[0], parts.at(-1)];
  // "Al Qahtani" is written with its particle as often as without.
  const family = lettersOf(name.split(' ').slice(1).join(''));
  const spelled = [first + family, first.slice(0, 1) + family, first + last, last + first];
  spelled.push(first.slice(0, 1) + last, first + last.slice(0, 1));
  return spelled.map(lettersOf).includes(lettersOf(address)) ? name : null;
}

/**
 * Every name the header of the CV may give the applicant, in both scripts: a bilingual CV has two, and none may reach
 * the model (AIV-P1-755). Beside an Arabic name every Latin candidate counts, a place or an employer too, since either
 * can stand above the name: a wrong one only hides more.
 */
export function namesFromCv(text: string): string[] {
  const name = nameFromCv(text);
  if (!name) return [];
  const lines = headerOf(text);
  const arabic = lines.map(arabicNamesIn);
  // SAFETY: another line may have been taken for the name while the real one stands beside a contact: both are hidden.
  const joined = nameBesideContact(text);
  if (!arabic.flat().length) return [...new Set([name, ...(joined ? [joined] : [])])];
  // In lower case only on or next to the line of the Arabic name: further off it is a sentence.
  const beside = (i: number) => [i - 1, i, i + 1].some((at) => arabic[at]?.length);
  return [...new Set([name, ...arabic.flat(), ...lines.flatMap((line, i) => latinNamesIn(line, beside(i), true))])];
}

const ARABIC = /\p{Script=Arabic}/u;
const partsOf = (name: string) =>
  name
    .toLowerCase()
    .split(/[\s.-]+/)
    .filter((part) => part.length > 1 && !PARTICLE.test(part));

/**
 * The names of `namesFromCv` that are the person's own, for every AI call after the parse (AIV-P1-758). `namesFromCv`
 * also takes header lines that are no name ("Risk Models"), and here a wrong one would hide that skill in all their
 * evidence. So once the record holds a Latin name, a Latin one from the CV must share a part with it.
 */
// shortcut: under a record with only an Arabic name nothing tells the Latin name from such a line, so all are hidden; and
// a Latin name with no part as the record spells it ("Sarah Kahn", "Sara Khan") is not hidden. Compare by sound, or with
// the CV's email, if pilot CVs show either.
export function ownNamesFromCv(text: string, recordName: string | null): string[] {
  const names = namesFromCv(text);
  if (!recordName || ARABIC.test(recordName)) return names;
  const own = new Set(partsOf(recordName));
  // Initials only ("S. Q."): nothing to compare.
  if (own.size === 0) return names;
  return names.filter((name) => ARABIC.test(name) || partsOf(name).some((part) => own.has(part)));
}

const STARTS_IN_ARABIC = /^\P{L}*\p{Script=Arabic}/u;
// shortcut: under an Arabic name, a Latin one with an email or a phone after a single space, "Resume of" before it or an
// unspaced hyphen beside it is not found, and a short lower-case line beside the Arabic name is taken for one; widen
// from pilot CVs.
/** What parts a Latin name from the rest of a bilingual line: Arabic text, and whatever is not part of a word. */
const NOT_LATIN_NAME = /\s+[–—-]\s+|\t|\s{2,}|\p{Script=Arabic}+|[^\p{L}\p{M}\p{N}\s.'’-]/u;

/** The Latin names of one line: a line in English holds one at its start; a bilingual one is read piece by piece. */
function latinNamesIn(line: string, lowerCase: boolean, everyPiece = ARABIC.test(line)): string[] {
  const pieces = everyPiece ? line.replace(/\p{Cf}/gu, '').split(NOT_LATIN_NAME) : [line];
  return pieces.map((piece) => latinNameIn(piece, lowerCase)).filter((name) => name !== null);
}

const headerOf = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, NAME_LINES)
    // Longer is no name, and the patterns below must stay quick on a crafted file.
    .map((l) => l.slice(0, MAX_NAME_LINE));

function latinNameIn(raw: string, first: boolean): string | null {
  const l = beforeTitle(
    raw
      .replace(/^[#*\s]+|\*+$/gu, '')
      .replace(NAME_LABEL, '')
      .replace(BRACKETED, '')
      .trim()
      .split(AFTER_NAME)[0] ?? '',
  );
  // A line in lower case is taken only as the CV's first line ("huda al mansoori"): lower down it is more often a
  // sentence than a name (AIV-P1-172).
  const line = !first && l === l.toLowerCase() ? l : nameCase(l.split(/\s+/).join(' '));
  const words = line.split(/\s+/);
  const isName =
    words.length >= 2 &&
    words.length <= 5 &&
    !NOT_A_NAME.test(line) &&
    NAME_WORD.test(words[0] ?? '') &&
    NAME_WORD.test(words.at(-1) ?? '') &&
    words.every((w) => NAME_WORD.test(w) || PARTICLE.test(w));
  return isName ? line : null;
}

/** Why a note was raised: `detectUnusualContent`'s reasons and `hidden_text` (below). */
export const NOTE_REASONS = ['instruction', 'role_marker', 'tool_call', 'hidden_text'] as const;
export type NoteReason = UnusualContent['reason'];

/** The citation label of a CV source; an item's span reads "page N", so the screen shows "CV, page N". */
export const CV_LABEL = 'CV';
export const CV_LIMIT = 'CV statement only; nothing to inspect yet.';
/**
 * A skills-list token ("bilingual", "Azure OpenAI"): a skill mention, not a claim to prove (AIV-P1-172). It is kept on
 * the profile but never mapped to a competency (`isSkillMention`), so it never widens a claimed range or becomes an
 * evidence request item.
 */
// Stored discriminator: never reword. `isSkillMention` compares stored items' limit with it, so a new wording would map
// every skill stored before it again (domain/cv.test.ts pins it).
// shortcut: the skill and role flags are the limit text, not a column; add an item kind column if a third kind needs one.
export const CV_SKILL_LIMIT = 'Skill listed on the CV; a mention, not a claim to prove.';
/** True for a CV item that is a skills-list token: the mapping leaves it out (AIV-P1-172). */
export const isSkillMention = (item: { limit: string }) => item.limit === CV_SKILL_LIMIT;
/**
 * A work-history line (the role's own line; its dates are stored apart, AIV-P1-251): a claim to the role, still mapped,
 * but not work the candidate can show, so it never becomes an evidence request item (AIV-P1-173, `openClaims`). Stored
 * discriminator, as above.
 */
export const CV_ROLE_LIMIT = 'Role listed on the CV; a job held, not work to inspect.';

type Span = { offset: number; length: number };

/** The part of Document Intelligence's layout result this module reads (infrastructure zod-checks it). */
export type CvLayout = {
  /** The whole document's text; every offset below indexes it. */
  content: string;
  pages: {
    pageNumber: number;
    /** `inch` for PDF, `pixel` for images; Word documents have no polygons. */
    unit: string;
    /** Document Intelligence's page size, in `unit`; the free reader leaves it out. */
    width?: number | undefined;
    height?: number | undefined;
    spans: Span[];
    lines: { content: string; polygon: number[]; spans: Span[] }[];
  }[];
  /** Font styles (`features=styleFont`); colours are `#rrggbb`. */
  styles: { color: string | null; backgroundColor: string | null; spans: Span[] }[];
};

/** "Unusual content in this source" on a CV source: why, the CV text it quotes, and "page N". */
export type SourceNote = {
  id: string;
  workspaceId: string;
  sourceId: string;
  candidateId: string;
  reason: NoteReason;
  excerpt: string;
  excerptSpan: string | null;
  createdAt: Date;
};

export const end = (s: Span) => s.offset + s.length;
export const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  a.start < b.end && b.start < a.end;

/** The page the offset falls on, or null. */
export const pageAt = (layout: Pick<CvLayout, 'pages'>, offset: number): number | null =>
  layout.pages.find((p) => p.spans.some((s) => offset >= s.offset && offset < end(s)))?.pageNumber ?? null;

/** The item and note span, "page 2"; the screen prefixes the source label ("CV, page 2"). */
export const pageSpan = (layout: Pick<CvLayout, 'pages'>, offset: number): string | null => {
  const page = pageAt(layout, offset);
  return page === null ? null : `page ${page}`;
};

/** How each type a CV may be starts: a PDF, a Word document (a zip), a photo. */
const CV_STARTS: Record<string, string> = {
  'application/pdf': '%PDF-',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'PK\x03\x04',
  'image/jpeg': '\xff\xd8\xff',
  'image/png': '\x89PNG',
};

/** True when the bytes are what the content type says. */
export function looksLike(contentType: string, data: Uint8Array): boolean {
  const start = CV_STARTS[contentType];
  return start !== undefined && String.fromCharCode(...data.subarray(0, start.length)) === start;
}

// --- Hidden text ------------------------------------------------------------------------------------------------

/** Text shorter than 4 pt is not meant to be read. */
const MIN_TEXT_HEIGHT_INCH = 4 / 72;
const A4_WIDTH_INCH = 8.27;
/** RGB distance under which text is taken to be the background's colour (#f4f4f4 on white is 19). */
const NEAR_BACKGROUND = 48;

const rgb = (hex: string | null) => {
  const m = hex && /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? [m[1], m[2], m[3]].map((h) => parseInt(h ?? '0', 16)) : null;
};

function nearBackground(style: CvLayout['styles'][number]): boolean {
  const fg = rgb(style.color);
  // An unknown background is not assumed white: Document Intelligence rarely reports one for a PDF, and white text on a
  // two-column CV's coloured band is visible (AIV-P1-165). shortcut: white text on a white page with no reported
  // background goes unflagged (tiny text still is); read the page image's colour behind the line if a pilot CV hides
  // text that way.
  const bg = rgb(style.backgroundColor);
  if (!fg || !bg) return false;
  return Math.hypot(...fg.map((c, i) => c - (bg[i] ?? 0))) < NEAR_BACKGROUND;
}

/**
 * Lines a reader cannot see: font colour near a background Document Intelligence reports, or shorter than 4 pt. One `hidden_text` finding per line,
 * quoting the line. With `photoOfPage` a picture is taken to show one A4 page, so its pixels have a size too. The text itself stays in the CV text and is extracted like any other statement (a claim).
 */
export function hiddenText(layout: CvLayout, photoOfPage = false): UnusualContent[] {
  const faint = layout.styles
    .filter(nearBackground)
    .flatMap((s) => s.spans.map((x) => ({ start: x.offset, end: end(x) })));
  const found: UnusualContent[] = [];
  for (const page of layout.pages) {
    // shortcut: size is measured only in inches (PDF) or on a photo of a page; any other picture needs its DPI.
    const inch =
      page.unit === 'inch' ? 1 : photoOfPage ? Math.min(page.width ?? 0, page.height ?? 0) / A4_WIDTH_INCH : 0;
    for (const line of page.lines) {
      const first = line.spans[0];
      const last = line.spans.at(-1);
      if (!first || !last) continue;
      const span = { start: first.offset, end: end(last) };
      const ys = line.polygon.filter((_, i) => i % 2 === 1);
      const tiny = ys.length >= 2 && Math.max(...ys) - Math.min(...ys) < MIN_TEXT_HEIGHT_INCH * inch;
      if (tiny || faint.some((f) => overlaps(f, span)))
        found.push({ reason: 'hidden_text', excerpt: line.content, start: span.start, end: span.end });
    }
  }
  return found;
}

/** The notes to store: every hidden line, and each other finding that is not inside one (one note per text). */
export const mergeNotes = (found: readonly UnusualContent[], hidden: readonly UnusualContent[]): UnusualContent[] =>
  [...hidden, ...found.filter((f) => !hidden.some((h) => overlaps(f, h)))].toSorted((a, b) => a.start - b.start);

// --- Repair passes ----------------------------------------------------------------------------------------------

const MONTH =
  '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const HAS_MONTH = new RegExp(`\\b${MONTH}\\b`, 'i');
const MONTH_DATE = new RegExp(
  `\\b${MONTH}\\.?\\s+\\d{4}(?:\\s*[-–—]\\s*(?:${MONTH}\\.?\\s+\\d{4}|Present|Current|Now|Ongoing))?`,
  'gi',
);
/**
 * How far from the role's line a date may be and still be that role's: a few lines, with a two-column CV's other column
 * between them (AIV-P1-251).
 * shortcut: 200 characters; a long other column between a role and its dates puts them out of reach (no date stored),
 * widen it when pilot CVs show that.
 */
const DATE_WINDOW = 200;

/** "2020 - 2023", "2021 - current": the years and whether it runs to now, so differently written dates compare. */
function yearsKey(value: string): string {
  const years = value.match(/\d{4}/g) ?? [];
  const current = /\b(?:present|current|now|ongoing)\b/i.test(value);
  const unique = !current && years.length === 2 && years[0] === years[1] ? years.slice(0, 1) : years;
  return [...unique, ...(current ? ['current'] : [])].join(' - ');
}

type Located = { value: string; start: number; end: number };

/**
 * SAFETY: the one way a value enters an item: found verbatim in `text` between `from` and `to`, and returned as that
 * slice. A value the model reworded ("LangChain" citing "LangGraph") is not found and adds nothing (AGENTS.md 1.6).
 */
export function inSource(text: string, value: string, from: number, to: number): Located | null {
  const at = value ? text.indexOf(value, Math.max(0, from)) : -1;
  if (at < 0 || at + value.length > to) return null;
  return { value: text.slice(at, at + value.length), start: at, end: at + value.length };
}

/**
 * The role's dates as the CV writes them, near the role's line: the model's own dates when they are in the CV, or, when
 * the model wrote years only, the nearest month-inclusive date in the CV with the same years ("2020 - 2023" ->
 * "Jun 2020 - Aug 2023"); "Present" stays. Null when the CV has neither.
 */
export function restoreDate(text: string, dates: string | null, role: { start: number; end: number }): Located | null {
  if (!dates) return null;
  const from = role.start - DATE_WINDOW;
  const to = role.end + DATE_WINDOW;
  const own = inSource(text, dates, from, to);
  if (HAS_MONTH.test(dates)) return own;
  const key = yearsKey(dates);
  const near = [...text.matchAll(MONTH_DATE)]
    .filter((m) => m.index >= from && m.index + m[0].length <= to && key && yearsKey(m[0]) === key)
    // A role's dates follow its line on most CVs, so a date after the role wins over a nearer one before it.
    .toSorted(
      (a, b) =>
        Number(a.index < role.start) - Number(b.index < role.start) ||
        Math.abs(a.index - role.start) - Math.abs(b.index - role.start),
    )[0];
  return near ? inSource(text, near[0], near.index, near.index + near[0].length) : own;
}

const MIN_LIST_ITEMS = 3;
const MIN_ANCHORS = 2;
const MAX_ITEM_WORDS = 5;
const MAX_ITEM_CHARS = 40;
const MAX_LINE_ITEMS = 200;
const PROSE_WORDS = new Set(['with', 'for', 'to', 'the', 'of', 'in', 'on', 'using', 'by', 'from', 'at', 'into']);
const NAME_CONNECTORS = new Set(['on', 'of', 'the', 'in', 'for']);
const HEADING =
  /^(?:(?:technical|core|key|other)\s+)?(?:skills?|technologies|tools|frameworks?|platforms?|tech(?:nology)?\s+stack|stack)$/i;

/** "Built services with Python" is prose; "Ruby on Rails" is a name: every other word capitalised. */
function isProse(words: string[]): boolean {
  const fn = words.map((w) => w.toLowerCase()).filter((w) => PROSE_WORDS.has(w));
  if (!fn.length) return false;
  if (fn.some((w) => !NAME_CONNECTORS.has(w))) return true;
  return !words.filter((w) => !PROSE_WORDS.has(w.toLowerCase())).every((w) => !/^\p{L}/u.test(w) || /^\p{Lu}/u.test(w));
}

/** Splits `value` on `separator` (a global regex), each piece trimmed, with its offset in the CV text. */
function split(value: string, base: number, separator: RegExp): Located[] {
  const pieces: Located[] = [];
  let at = 0;
  for (const [from, to] of [
    ...[...value.matchAll(separator)].map((m) => [m.index, m.index + m[0].length]),
    [value.length, value.length],
  ]) {
    const part = value.slice(at, from);
    const lead = part.length - part.trimStart().length;
    const piece = part.trim();
    if (piece) pieces.push({ value: piece, start: base + at + lead, end: base + at + lead + piece.length });
    at = to ?? value.length;
  }
  return pieces;
}

/** The items of a list line of short items ("Skills: Python, TypeScript and Go"), or [] when the line is not one. */
export function listItems(line: string, base: number): Located[] {
  const label = /^\s*(?:[-*+●▪◦‣]|\d+[.)])?\s*(?:[^:,]{1,80}:\s*)?/.exec(line)?.[0].length ?? 0;
  // Spoken languages are not skills, even beside one ("Languages: English, Arabic, Python").
  if (/^\s*(?:spoken\s+)?languages?\s*:/i.test(line)) return [];
  if ((line.match(/[,|;•·]/g)?.length ?? 0) >= MAX_LINE_ITEMS) return [];
  let items = split(line.slice(label), base + label, /[,|;•·]/g).map((i) => {
    const value = i.value.replace(/\.$/, '').trimEnd(); // "Go." ends a line; ".NET" keeps its dot
    return { ...i, value, end: i.start + value.length };
  });
  if (items[0] && HEADING.test(items[0].value)) items = items.slice(1);
  // A conjunction left dangling means a sentence wrapped across lines, not a list.
  if (items.some((i) => /\s(?:and|or|&)$/i.test(i.value) || /^(?:and|or|&)$/i.test(i.value))) return [];
  const last = items.pop();
  if (last) {
    const opener = /^(?:and|or|&)\s+/i.exec(last.value)?.[0].length ?? 0;
    const rest = { value: last.value.slice(opener), start: last.start + opener, end: last.end };
    // "Rust and Go" closes a list with two skills; "Drag & Drop" stays one.
    items.push(...split(rest.value, rest.start, /(?<!\s)\s+(?:and|or)\s+/gi));
  }
  if (items.slice(0, -1).some((i) => /^(?:and|or|&)\s/i.test(i.value))) return [];
  if (items.length < MIN_LIST_ITEMS) return [];
  const ok = items.every((i) => {
    const words = i.value.split(/\s+/);
    return (
      i.value.length <= MAX_ITEM_CHARS && words.length <= MAX_ITEM_WORDS && !/@|:\/\//.test(i.value) && !isProse(words)
    );
  });
  return ok ? items : [];
}

/**
 * Skills the model dropped from a list line: a line that is a list of at least 3 short items, at least 2 of which the
 * model extracted, gives back its other items, in CV order, each a slice of the CV. Prose, locations and spoken
 * languages are never anchored by 2 extracted skills, so they stay untouched.
 */
export function restoreSkills(text: string, extracted: readonly string[]): Located[] {
  const anchors = new Set(extracted.map((s) => s.toLowerCase()));
  const known = new Set(anchors);
  const restored: Located[] = [];
  let base = 0;
  for (const line of text.split('\n')) {
    const items = listItems(line, base);
    base += line.length + 1;
    if (items.filter((i) => anchors.has(i.value.toLowerCase())).length < MIN_ANCHORS) continue;
    for (const item of items) {
      if (known.has(item.value.toLowerCase())) continue;
      known.add(item.value.toLowerCase());
      const found = inSource(text, item.value, item.start, item.end);
      if (found) restored.push(found);
    }
  }
  return restored;
}

// --- Languages ------------------------------------------------------------------------------------------------

const languageNames = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' });
const LETTERS = [...'abcdefghijklmnopqrstuvwxyz'];
/** Every language with a two-letter code, by its English name, and the names CVs use beside them. */
const LANGUAGES = [
  ...LETTERS.flatMap((a) => LETTERS.flatMap((b) => languageNames.of(a + b) ?? [])),
  'Mandarin',
  'Cantonese',
  'Tagalog',
  'Farsi',
  'Dari',
];
const anyOf = (words: readonly string[]) => String.raw`(?<!\p{L})(?:${words.join('|')})(?!\p{L})`;
/** In a "Languages" section a name may be in any case; elsewhere as written or in capitals, so "polish" is no language. */
const LANGUAGE = anyOf(LANGUAGES);
const NAMES_LANGUAGE = new RegExp(LANGUAGE, 'iu');
const LANGUAGES_LINE =
  /^\P{L}*(?:(?:spoken|other|skills?|and)[\s&/]+){0,3}languages?(?:\s+(?:skills|known|spoken|proficiency))?\s*(?:[:：]\s*|$)/iu;
const LEVEL =
  /\b(?:native|fluen(?:t|cy|tly)|bilingual|mother tongue|speaker|basic|beginner|elementary|intermediate|advanced|professional|working|proficien(?:t|cy)|limited|full|conversational|good|excellent|very|spoken|written|reading|writing|level|[abc][12])\b/giu;
// "Fluent in Arabic and English", "speaks Urdu", "ARABIC (NATIVE)": the words for speaking stand beside the language. Each
// word is spelled in its cases: this runs in the browser too, where the inline `(?i:)` fails the whole page on an older one.
const inCases = (words: readonly string[]) =>
  anyOf(words.flatMap((w) => [w, w.slice(0, 1).toUpperCase() + w.slice(1), w.toUpperCase()]));
const SPEAKING = ['native', 'fluent', 'fluently', 'bilingual', 'conversational', 'mother tongue', 'proficient'];
const JOINING = ['in', 'both', 'and', 'written', 'spoken', 'is', 'of', 'modern', 'standard', 'level', 'proficiency'];
const WRITTEN_LANGUAGE = anyOf([...LANGUAGES, ...LANGUAGES.map((name) => name.toUpperCase())]);
const LIST = String.raw`${WRITTEN_LANGUAGE}(?:(?:, and |, | and | AND | & | ?/ ?)${WRITTEN_LANGUAGE}){0,9}`;
const LEADING = inCases([...SPEAKING, 'speak', 'speaks', 'spoken', 'first language', 'proficiency', 'command']);
const SPOKEN = new RegExp(
  String.raw`${LEADING}[ :(]{1,3}(?:${inCases(JOINING)} ){0,4}${LIST}(?: ${inCases(['speaker', 'fluently'])}|\))?|${LIST} ?[(:–—-]? ?${inCases(SPEAKING)}(?: ${inCases(['speaker'])})?\)?`,
  'gu',
);
/** Words that deny what follows them. */
export const DENIED = /\b(?:no(?![.-])|not|never|nor|none|zero|except|without|lack(?:s|ing)?|unfamiliar)\b|n['’]t\b/iu;
/** What may follow a statement of a language: another word makes it about something else ("native Arabic speakers"). */
const GOES_ON =
  /^\s+(?!(?:and|or|but|with|for|in|at|to|from|as|since|well|based|living|languages?|\p{L}+ly)(?!\p{L}))\p{L}/iu;
const REFERENCES = /^\P{L}*(?:references?|referees?)\P{L}*$/iu;
const MAX_LANGUAGE_WORDS = 6;

/**
 * Every spoken language the CV states, in its own words (AIV-P1-800): the entries of its "Languages" section, and wherever
 * else a language stands beside a word for speaking it. Only those words: a line may also hold what is nobody's business
 * (a religion, a marital status). Read by code, because the CV prompt leaves languages out.
 */
// shortcut: English names and headings; an Arabic CV's "اللغات" is left to the model, add it with Arabic CVs
// (AIV-P5-007). Outside a section only the wordings of SPOKEN, or a line that is a language alone, are read: "grew up with
// Urdu" is left to the model. Widen them when a pilot CV shows another.
export function statedLanguages(text: string): Located[] {
  const found: Located[] = [];
  let base = 0;
  let inSection = false;
  let references = false;
  for (const line of text.split('\n')) {
    const heading = LANGUAGES_LINE.exec(line)?.[0].length;
    references = heading === undefined && (references || REFERENCES.test(line));
    const names = NAMES_LANGUAGE.test(line);
    if (heading !== undefined) inSection = names || heading >= line.trimEnd().length;
    // A level alone ("Native", "C1") stays in the section; any other words with no language are the next heading or text.
    else if (!names && /\p{L}/u.test(line.replace(LEVEL, ''))) inSection = false;
    const from = heading ?? 0;
    // Commas inside brackets belong to the entry: "Arabic (native, written and spoken)".
    const entries = inSection
      ? split(line.slice(from, from + MAX_LINE_ITEMS * 10), base + from, /(?:[,;|•·]|\sand\s)(?![^()]{0,80}\))/g)
      : [];
    const listed = entries.filter(
      ({ value }) =>
        NAMES_LANGUAGE.test(value) &&
        !DENIED.test(value.slice(0, value.search(NAMES_LANGUAGE))) &&
        value.replace(/\([^)]{0,80}\)/g, '').split(/\s+/).length <= MAX_LANGUAGE_WORDS,
    );
    found.push(...listed);
    if (listed.length === 0 && names && !REFEREE.test(line)) {
      // SAFETY: only the words of the language are stored, so what denies them or makes them someone else's is read first.
      const spoken = [...line.matchAll(SPOKEN)].filter(
        // Denied in its own clause only: "No visa needed. Fluent in Arabic" denies the visa.
        (m) =>
          !DENIED.test(
            line
              .slice(Math.max(0, m.index - 200), m.index)
              .split(/[.;|•·]/)
              .at(-1) ?? '',
          ) && !GOES_ON.test(line.slice(m.index + m[0].length, m.index + m[0].length + 40)),
      );
      // A line that is a language alone ("English"), as another column's lines can part it from its heading.
      const alone = spoken.length === 0 && !/\d/u.test(line) && isBareLanguage(line) ? line.matchAll(/\S.*\S/gu) : [];
      for (const m of [...spoken, ...alone])
        // Under "References" a line that opens with a person is about them.
        if (!references || !/\p{L}/u.test(line.slice(0, m.index)))
          found.push({ value: m[0], start: base + m.index, end: base + m.index + m[0].length });
    }
    base += line.length + 1;
  }
  return found;
}

/** Whether an excerpt says no more than a language and its level: nothing to ask evidence of before real work. */
export const isBareLanguage = (excerpt: string): boolean =>
  NAMES_LANGUAGE.test(excerpt) &&
  !/\p{L}/u.test(
    excerpt
      .replace(new RegExp(LANGUAGE, 'giu'), '')
      .replace(LEVEL, '')
      .replace(/\b(?:in|and|both|speaks?)\b/giu, ''),
  );

// --- Claims -----------------------------------------------------------------------------------------------------

type Cite = { start: number; end: number; quote: string };

/** The model's answer after the citation contract (`parseCvSchema` of @credalent/ai, checked). */
export type CvExtraction = {
  contact: { emails: string[]; phones: string[] };
  workHistory: { role: string; dates: { text: string; citations: Cite[] } | null; citations: Cite[] }[];
  skills: { skill: string; citations: Cite[] }[];
  statements: { text: string; citations: Cite[] }[];
};

/**
 * The claims a newer read of a CV adds to those stored (AIV-P1-703): one stored with the same words is not added again.
 * shortcut: compared by exact words, so a statement the model quotes a little longer or shorter is added beside the old
 * one; compare their places in the CV when held people's profiles show near-repeats.
 */
export const newClaims = <T extends { excerpt: string }>(found: readonly T[], stored: readonly string[]): T[] => {
  const held = new Set(stored.map((s) => s.toLowerCase()));
  return found.filter((claim) => !held.has(claim.excerpt.toLowerCase()));
};

/**
 * A finished read of a CV file (AIV-P1-754): its layout, and the checked extraction whose offsets index it, absent until
 * the model has parsed it (AIV-P2-251).
 */
export type KeptRead = { layout: CvLayout; extraction?: CvExtraction };

export type CvClaim = Pick<
  EvidenceItem,
  'excerpt' | 'excerptSpan' | 'provenance' | 'strength' | 'limit' | 'dateExcerpt' | 'dateExcerptSpan'
>;

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
// A phone in international (+971 50 ...) or local (050 123 4567) form; a local number has no dots, so a European date
// range (06.2020 - 08.2023) is not one.
const PHONE = /\+\s?\d[\d\s().-]{6,}\d|\b0\d{1,3}[\s-]?\d{3}[\s-]?\d{3,4}\b/;

/**
 * Every statement, role and skill as a claim, CV order, after the repair passes. Left out: anything inside text aimed at
 * the AI (`instructions`, from `detectUnusualContent`), and any excerpt holding contact details, which go to the
 * candidate record only (AGENTS.md 1.2). `contact` keeps only values the CV writes verbatim. A role carries its dates as
 * their own excerpt and span (`dateExcerpt`, `dateExcerptSpan`, AIV-P1-251), part of the role's claim, never an item.
 */
export function cvClaims(
  extraction: CvExtraction,
  layout: CvLayout,
  instructions: readonly { start: number; end: number }[],
): { claims: CvClaim[]; contact: { emails: string[]; phones: string[] } } {
  const text = layout.content;
  const contact = {
    emails: extraction.contact.emails.filter((e) => e && text.includes(e)),
    phones: extraction.contact.phones.filter((p) => p && text.includes(p)),
  };
  const contacts = [...contact.emails, ...contact.phones];
  const holdsContact = (value: string) =>
    EMAIL.test(value) || PHONE.test(value) || contacts.some((c) => value.includes(c));
  const found: (Located & { skill?: true; role?: true; date?: Located | undefined })[] = [];
  // A statement repeating the CV's own contact is dropped whole: contact goes to the candidate record only (AIV-P1-080).
  for (const s of extraction.statements.filter((statement) => !contacts.some((c) => statement.text.includes(c))))
    for (const c of s.citations.slice(0, 1)) found.push({ value: c.quote, ...c });
  for (const w of extraction.workHistory)
    for (const c of w.citations.slice(0, 1)) {
      // The role's own line, and its dates as their own span wherever restoreDate finds them near it (AIV-P1-251): on a
      // two-column CV read interleaved, the lines between a role and its dates are the other column's, so nothing
      // between them is stored with either. Dates on the role's own line are already in its excerpt.
      // shortcut: an employer on its own line below the role is no longer stored (a one-column CV's employer line and a
      // two-column CV's other-column line read alike in the text), and only the evidence profile shows `dateExcerpt`:
      // the scorecard, compare, assistant, pack summary, questions and the mapping read the role line alone. Cite the
      // employer as its own span, and show the dates there, when pilot recruiters ask for either.
      // The quote's own first line: a title the PDF broke inside a word is whole there, and its place in the text runs
      // over the break to the title's last letter.
      const title = c.quote.split('\n')[0] ?? '';
      let titleEnd = c.start;
      for (let left = title.replace(/\s/g, '').length; left > 0 && titleEnd < c.end; titleEnd++)
        if (!/\s/.test(text[titleEnd] ?? '')) left--;
      const role = { start: c.start, end: titleEnd };
      const near = restoreDate(text, w.dates?.text ?? null, role);
      const apart = near && !overlaps(near, role) && !instructions.some((i) => overlaps(i, near));
      const date = apart && !holdsContact(near.value) ? near : undefined;
      found.push({ value: title, ...role, role: true, date });
    }
  const skills = extraction.skills.flatMap((s) =>
    s.citations.slice(0, 1).flatMap((c) => inSource(text, s.skill, c.start, c.end) ?? []),
  );
  const mentions = [
    ...skills,
    ...restoreSkills(
      text,
      skills.map((s) => s.value),
    ),
  ].map((m) => ({ ...m, skill: true as const }));
  // SAFETY: a stated language is never dropped silently: unless a statement holds all of its words it is a claim of its
  // own, so the mapping reads it or the profile lists it as not scored. A skill of the same words is neither.
  const statements = found.filter((f) => !f.role);
  const spoken = statedLanguages(text).filter((l) => !statements.some((f) => f.start <= l.start && l.end <= f.end));
  found.push(...spoken, ...mentions);

  const seen = new Set<string>();
  // A skill is listed once, at its first place in the CV, however often the CV or the model names it (AIV-P1-159).
  const keyOf = (f: (typeof found)[number]) => (f.skill ? `skill:${f.value.toLowerCase()}` : `${f.start}:${f.value}`);
  const claims = found
    .filter((f) => !instructions.some((i) => overlaps(i, f)))
    .filter((f) => !holdsContact(f.value))
    .toSorted((a, b) => a.start - b.start)
    .filter((f) => !seen.has(keyOf(f)) && seen.add(keyOf(f)))
    .map((f): CvClaim => ({
      excerpt: f.value,
      excerptSpan: pageSpan(layout, f.start),
      provenance: 'claim',
      strength: 'claim',
      limit: f.skill ? CV_SKILL_LIMIT : f.role ? CV_ROLE_LIMIT : CV_LIMIT,
      dateExcerpt: f.date?.value ?? null,
      dateExcerptSpan: f.date ? pageSpan(layout, f.date.start) : null,
    }));
  return { claims, contact };
}

const GITHUB_LINK = /(?<![\w.@-])(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}/gi;

/**
 * The GitHub repository links the CV writes, as https://github.com/<owner>/<repo>, once each, CV order; a link inside
 * text aimed at the AI or hidden in the file (`excluded`) is left out, so an injected or invisible "verify at
 * github.com/..." queues nothing.
 */
export function repositoryLinks(text: string, excluded: readonly { start: number; end: number }[]): string[] {
  const links = [...text.matchAll(GITHUB_LINK)]
    .filter((m) => !excluded.some((i) => overlaps(i, { start: m.index, end: m.index + m[0].length })))
    .flatMap((m) => {
      const repo = parseRepositoryUrl(
        `https://${m[0]
          .replace(/^https?:\/\//i, '')
          .replace(/^www\./i, '')
          .replace(/\.$/, '')}`,
      );
      return repo ? [`https://github.com/${repo.owner}/${repo.name}`] : [];
    });
  return [...new Set(links)];
}

// A login followed by nothing that makes it a repository path: `github.com/<login>`, a trailing slash, a query or a fragment.
const GITHUB_PROFILE =
  /(?<![\w.@-])(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]{1,39})\/?(?![A-Za-z0-9_/-]|\.[\w-])/gi;
// GitHub's own pages under github.com/<word>, which are not people.
const GITHUB_SITE_PATHS = new Set([
  'orgs',
  'features',
  'topics',
  'marketplace',
  'sponsors',
  'settings',
  'about',
  'pricing',
  'explore',
  'collections',
  'enterprise',
  'apps',
  'login',
  'site',
  'security',
]);
/** The most profile links one CV expands: its own few, never a list a CV could pad to spend GitHub's rate limit. */
const MAX_PROFILE_LINKS = 2;

/**
 * The GitHub profile logins the CV writes (lower case), once each, CV order, at most 2; a link inside text aimed at the
 * AI or hidden in the file (`excluded`) is left out, as for `repositoryLinks`.
 */
export function profileLogins(text: string, excluded: readonly { start: number; end: number }[]): string[] {
  const logins = [...text.matchAll(GITHUB_PROFILE)]
    .filter((m) => !excluded.some((i) => overlaps(i, { start: m.index, end: m.index + m[0].length })))
    .map((m) => (m[1] ?? '').toLowerCase())
    .filter((login) => isGitHubLogin(login) && !GITHUB_SITE_PATHS.has(login));
  return [...new Set(logins)].slice(0, MAX_PROFILE_LINKS);
}

/** The most other work links one CV has read (AIV-P1-470): its own few, never a list a CV could pad to spend reads. */
const MAX_CV_WORK_LINKS = 5;

// An https link up to whitespace or a bracket or quote around it; trailing sentence punctuation is cut below.
// shortcut: a link with "(" in its path (a Wikipedia-style page) is cut there and read as its shorter path; match
// balanced brackets if pilot CVs carry such links.
const HTTPS_LINK = /https:\/\/[^\s<>"'()[\]{}]+/gi;
// Profiles, not work: LinkedIn, X (and its old name) and Instagram, on any of their subdomains.
const SOCIAL = /(^|\.)(linkedin\.com|x\.com|twitter\.com|instagram\.com)$/i;

/**
 * The CV's other https work links (AIV-P1-470): portfolio pages, case studies, published documents, GitLab or Bitbucket
 * repositories, once each, CV order, at most MAX_CV_WORK_LINKS; `notRead` counts the ones past it. A link longer than
 * MAX_LINK_LENGTH is not one (as for an application's links). GitHub (read by
 * `repositoryLinks` and `profileLogins`), social profiles, mail links and anything not https are not work links; a link
 * inside text aimed at the AI or hidden in the file (`excluded`) is left out, as for `repositoryLinks`.
 */
export function cvWorkLinks(
  text: string,
  excluded: readonly { start: number; end: number }[],
): { links: string[]; notRead: number } {
  const all = [...text.matchAll(HTTPS_LINK)]
    .filter((m) => !excluded.some((i) => overlaps(i, { start: m.index, end: m.index + m[0].length })))
    .map((m) => m[0].replace(/[.,;:!?]+$/, ''))
    .filter((link) => {
      const host = URL.parse(link)?.hostname.toLowerCase();
      return host !== undefined && !SOCIAL.test(host) && host !== 'github.com' && !host.endsWith('.github.com');
    });
  const work = [...new Set(all)];
  // SAFETY: a link longer than the link reader keeps is never queued (queueing it would throw and fail the parse); it
  // counts among the links not read, as those past the cap do.
  const links = work.filter((link) => link.length <= MAX_LINK_LENGTH).slice(0, MAX_CV_WORK_LINKS);
  return { links, notRead: work.length - links.length };
}
