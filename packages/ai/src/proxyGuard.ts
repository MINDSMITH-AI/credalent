// A drafted rubric never rests on a proxy for work (AIV-P1-152, AGENTS.md 1.5): a kind of employer, a school or
// degree, or years of experience on their own. jobs.draftCompetencies tells the model so, yet gpt-4.1-mini still built
// a suggestion on "Should have worked in a product company" in 4 of 4 live runs. The jobs module and the eval's
// jobs.draftCompetencies runner both apply this guard, so the live eval scores the answer the product keeps.

import { findQuote } from './citations.ts';
import { fold, matchesFolded } from './fold.ts';

// shortcut: English keyword lists, not a classifier; they also catch a work line that names one ("build the university
// admissions portal", "Tier 1 support", "graduate hiring") and drop what rests on it (the safe side: a lost competency,
// and the left-out notice shown). A description that only mentions one ("we have served banks for 15 years") also
// shows the left-out notice though nothing was left out. Extend or narrow them when a live eval or a pilot shows a miss.
const PEDIGREE =
  /\b(ph\.?d|doctorate|bachelor'?s?|masters? (degree|in)|master's|degree (in|from)|mba|graduates?|graduated|alumni|universit(y|ies)|college|institutes?|iit|ivy league|top[- ]tier|tier[- ]?(1|one)|product[- ](company|companies|firm|based)|mncs?|multinationals?|big tech|faang|fortune 500|ex-[a-z]+)\b/i;
// A number of years: "5+ years", "3-5 yrs", "eight years". Any other number ("deals above AED 1 million") is work.
const YEARS =
  /\b(\d+(\.\d+)?\s*(\+\s*)?((-|to)\s*\d+\s*(\+\s*)?)?|(one|two|three|four|five|six|seven|eight|nine|ten|several|many)\+?\s+)(years?|yrs?)\b/i;
// A name that is an area's "experience" ("Frontend experience"), not work; "user experience" is a skill.
const EXPERIENCE_NAME =
  /(?<!\b(user|customer|developer|guest|patient|employee|candidate|checkout|onboarding)\s+)\bexperience\W*$/i;

// What a years line holds besides the years and the skill it names.
const FILLER =
  /\b(minimum|min|at least|over|more than|of|in|with|relevant|professional|industry|total|overall|hands-on|work|working|experience|experienced|required|preferred|must|have|has|should|needs?|needed|and|a|an|the|plus)\b/gi;

const pedigree = (text: string) => matchesFolded(PEDIGREE, text);
const years = (text: string) => matchesFolded(YEARS, text);
/** A line that asks for years of experience, a degree, a school or a kind of employer: never a skill's quote or name (AIV-P1-696). */
export const isProxyLine = (text: string) => pedigree(text) || years(text);
const wordsOf = (text: string) =>
  fold(text)
    .toLowerCase()
    .match(/\p{L}[\p{L}\p{N}+#]*(?:[.-][\p{L}\p{N}+#]+)*/gu) ?? [];
/**
 * A years line that names no skill of the item citing it: "5+ years experience." or "5 years in a similar role." backs
 * nothing; "Minimum 5 years of experience in Kubernetes." backs "Kubernetes operations".
 */
const yearsOnly = (quote: string, name: string) => {
  if (!years(quote)) return false;
  const named = new Set(wordsOf(name));
  return !wordsOf(fold(quote).replace(new RegExp(YEARS.source, 'gi'), '').replace(FILLER, '')).some((w) =>
    named.has(w),
  );
};

type Item = { name: string; evidenceExpected: string; why?: string; citations: readonly { quote: string }[] };
type Draft<C extends Item, S extends Item> = {
  competencies: C[];
  suggestions: S[];
  refused: boolean;
  reason: string | null;
  leftOut: string | null;
};

/** The reason shown when the guard, not the model, left a line out. */
export const PROXY_LEFT_OUT =
  'A line asking for years of experience, a degree, a school or a kind of employer was left out: candidates are judged on work they can show.';

/** What the guard changed, for the recruiter to see (AIV-P1-484): a renamed item, or a description line it left out and why. */
export type GuardNote =
  | { kind: 'renamed'; from: string; to: string }
  | { kind: 'left_out'; line: string; reason: 'pedigree' | 'years' | 'time' | 'place' };

// What is left of a name once "experience" goes. If every word is one of these, nothing names work, so the item is
// dropped, not renamed: "UAE experience" is a place, "Startup experience" a kind of employer, "Relevant experience" time.
// shortcut: English word lists, not a classifier; add a word when a draft shows a name that slips through.
const WORDS = {
  pedigree:
    'startup startups start-up government public private sector enterprise corporate agency agencies consultancy company companies firm firms employer employers big large small tier',
  place:
    'uae gcc gulf mena ksa saudi arabia emirates dubai abu dhabi riyadh qatar kuwait bahrain oman middle east regional local international global market markets region country',
  time: 'relevant work working industry prior previous professional similar total overall hands-on proven related practical domain direct strong solid good extensive',
  glue: 'and or the of in a an with at for',
};
const set = (words: string) => new Set(words.split(' '));
const PEDIGREE_WORDS = set(WORDS.pedigree);
const PLACE_WORDS = set(WORDS.place);
const TIME_WORDS = set(WORDS.time);
const GLUE_WORDS = set(WORDS.glue);

/**
 * "GCC payments experience" is "GCC payments": the area is the competency, "experience" asks for time spent. When
 * nothing but filler, a place or a kind of employer is left, it names no work: `reason` says which.
 */
function renamed(name: string): { to: string } | { reason: 'pedigree' | 'time' | 'place' } {
  // String ops, not one regex: CodeQL flags repeated-whitespace backtracking on description-sized input.
  const at = name.toLowerCase().lastIndexOf('experience');
  const stem = at >= 0 && /^\W*$/.test(name.slice(at + 'experience'.length)) ? name.slice(0, at) : name;
  const to = stem
    .trimEnd()
    .replace(/[-:,]$/, '')
    .split(' / ')
    .join(' and ')
    .trim();
  const tokens = wordsOf(to).filter((w) => !GLUE_WORDS.has(w));
  if (tokens.every((w) => PEDIGREE_WORDS.has(w) || PLACE_WORDS.has(w) || TIME_WORDS.has(w))) {
    const hit = (words: Set<string>) => tokens.some((w) => words.has(w));
    return { reason: hit(PEDIGREE_WORDS) ? 'pedigree' : hit(PLACE_WORDS) ? 'place' : 'time' };
  }
  return { to };
}

/**
 * An item whose own words state a proxy, or null; else the item with each proxy citation removed, or null if none is
 * left. `note` says what changed: the item renamed, or the description line it was dropped for (its first proxy
 * citation, else its first citation) with the reason.
 */
function withoutProxy<I extends Item>(item: I, description: string): { item: I | null; note?: GuardNote } {
  const words = [item.name, item.evidenceExpected, item.why ?? ''];
  const proxyCitations = item.citations.filter((c) => pedigree(c.quote) || yearsOnly(c.quote, item.name));
  const dropped = (reason?: 'pedigree' | 'time' | 'place'): { item: null; note?: GuardNote } => {
    const line = quoted(description, (proxyCitations[0] ?? item.citations[0])?.quote ?? null);
    const why = reason ?? (pedigree(proxyCitations[0]?.quote ?? '') || words.some(pedigree) ? 'pedigree' : 'years');
    return line ? { item: null, note: { kind: 'left_out', line, reason: why } } : { item: null };
  };
  if (words.some((w) => pedigree(w) || years(w))) return dropped();
  // An area's "experience" is renamed, not dropped: the work is still asked for, only the name measured time.
  const rename = matchesFolded(EXPERIENCE_NAME, item.name) ? renamed(item.name) : null;
  if (rename && 'reason' in rename) return dropped(rename.reason);
  const to = rename?.to;
  const notProxy = item.citations.filter((c) => !proxyCitations.includes(c));
  // A years line may give the skill it names when nothing else does; beside a work line, the work line backs it.
  const work = notProxy.filter((c) => !years(c.quote));
  const citations = work.length ? work : notProxy;
  if (!citations.length) return dropped();
  const next = { ...item, ...(to && { name: to }), ...(citations.length < item.citations.length && { citations }) };
  return { item: next, ...(to && { note: { kind: 'renamed' as const, from: item.name, to } }) };
}
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const screened = <I extends Item>(items: I[], description: string) => {
  const results = items.map((i) => withoutProxy(i, description));
  // A renamed item whose new name another item already has is that item, said twice: it goes, with its note.
  const out = results.filter(
    (r, i) =>
      !(
        r.note?.kind === 'renamed' && results.some((o, j) => j !== i && o.item && same(o.item.name, r.item?.name ?? ''))
      ),
  );
  return { items: out.flatMap((r) => (r.item ? [r.item] : [])), notes: results.flatMap((r) => r.note ?? []) };
};

/** `line` as `description` holds it, or null when it is not there word for word. */
const quoted = (description: string, line: string | null) => {
  const at = line ? findQuote(description, line) : undefined;
  return at ? description.slice(at.start, at.end) : null;
};

/**
 * Drops each competency and suggestion that states a proxy in its name, evidence or why, or that cites only proxy
 * lines, and removes a proxy citation beside a work one. Items are discarded, never reworded but for an area's "experience" name (the answer passed its
 * schema, as `regionsNotAboutPeople`). `refused` is set when an item was dropped or the description holds a proxy
 * line, which no kept item then rests on alone (a years line keeps only the skill it names), with `PROXY_LEFT_OUT` as
 * the reason when the model gave none. `leftOut`, the line the model says it left out, is kept only on a refusal and
 * only as the description's own words where it is found there (AIV-P1-289), else null. `dropped` counts the items
 * discarded. `notes` names each item renamed and each line left out, with its reason (AIV-P1-484).
 */
export function draftWithoutProxies<C extends Item, S extends Item, D extends Draft<C, S>>(
  draft: D,
  description: string,
): { draft: D; dropped: number; notes: GuardNote[] } {
  const { items: competencies, notes: competencyNotes } = screened(draft.competencies, description);
  const { items: suggestions, notes: suggestionNotes } = screened(draft.suggestions, description);
  const dropped = draft.competencies.length + draft.suggestions.length - competencies.length - suggestions.length;
  const modelLine = draft.refused ? quoted(description, draft.leftOut) : null;
  // One note for each line, and none for the line the model already names.
  const notes: GuardNote[] = [...competencyNotes, ...suggestionNotes].filter((n, i, all) =>
    n.kind === 'renamed'
      ? all.findIndex((m) => m.kind === 'renamed' && m.from === n.from) === i
      : n.line !== modelLine && all.findIndex((m) => m.kind === 'left_out' && m.line === n.line) === i,
  );
  // A removed citation quotes a proxy line, which the description then holds.
  const refused = draft.refused || dropped > 0 || pedigree(description) || years(description);
  // A proxy line the description holds that no note and no kept item covers is named too (AIV-P1-484), so the recruiter
  // never reads a left-out notice with no line.
  const kept = [...competencies, ...suggestions].flatMap((i) => i.citations.map((c) => c.quote));
  const named = [...notes.flatMap((n) => (n.kind === 'left_out' ? [n.line] : [])), ...(modelLine ? [modelLine] : [])];
  const uncovered = description
    .split(/\n|(?<=[.!?]) /)
    .map((sentence) => sentence.trim())
    .filter(
      (sentence) =>
        (pedigree(sentence) || years(sentence)) && !named.some((n) => findQuote(sentence, n) || findQuote(n, sentence)),
    )
    .filter((sentence) => !kept.some((q) => findQuote(sentence, q)));
  notes.push(
    ...uncovered.map((line): GuardNote => ({ kind: 'left_out', line, reason: pedigree(line) ? 'pedigree' : 'years' })),
  );
  return {
    draft: {
      ...draft,
      competencies,
      suggestions,
      refused,
      reason: refused ? (draft.reason ?? PROXY_LEFT_OUT) : draft.reason,
      leftOut: refused ? quoted(description, draft.leftOut) : null,
    },
    dropped,
    notes,
  };
}
