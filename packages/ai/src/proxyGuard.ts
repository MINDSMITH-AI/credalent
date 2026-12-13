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
  { kind: 'renamed'; from: string; to: string } | { kind: 'left_out'; line: string; reason: 'pedigree' | 'years' };

/** "GCC payments experience" is "GCC payments": the area is the competency, the word "experience" asks for time spent. */
const renamed = (name: string) => {
  const to = name
    .replace(/\s*[-:,]?\s*experience\W*$/i, '')
    .replace(/\s+\/\s+/g, ' and ')
    .trim();
  return to && to !== name ? to : null;
};

/**
 * An item whose own words state a proxy, or null; else the item with each proxy citation removed, or null if none is
 * left. `note` says what changed: the item renamed, or the first proxy line it cited (the line it was dropped for).
 */
function withoutProxy<I extends Item>(item: I, description: string): { item: I | null; note?: GuardNote } {
  const words = [item.name, item.evidenceExpected, item.why ?? ''];
  const proxyCitations = item.citations.filter((c) => pedigree(c.quote) || yearsOnly(c.quote, item.name));
  const dropped = (): { item: null; note?: GuardNote } => {
    const line = quoted(description, proxyCitations[0]?.quote ?? null);
    const reason = pedigree(proxyCitations[0]?.quote ?? '') || words.some(pedigree) ? 'pedigree' : 'years';
    return line ? { item: null, note: { kind: 'left_out', line, reason } } : { item: null };
  };
  if (words.some((w) => pedigree(w) || years(w))) return dropped();
  // An area's "experience" is renamed, not dropped: the work is still asked for, only the name measured time.
  const to = matchesFolded(EXPERIENCE_NAME, item.name) ? renamed(item.name) : null;
  if (matchesFolded(EXPERIENCE_NAME, item.name) && !to) return dropped();
  const notProxy = item.citations.filter((c) => !proxyCitations.includes(c));
  // A years line may give the skill it names when nothing else does; beside a work line, the work line backs it.
  const work = notProxy.filter((c) => !years(c.quote));
  const citations = work.length ? work : notProxy;
  if (!citations.length) return dropped();
  const next = { ...item, ...(to && { name: to }), ...(citations.length < item.citations.length && { citations }) };
  return { item: next, ...(to && { note: { kind: 'renamed' as const, from: item.name, to } }) };
}
const screened = <I extends Item>(items: I[], description: string) => {
  const results = items.map((i) => withoutProxy(i, description));
  return { items: results.flatMap((r) => (r.item ? [r.item] : [])), notes: results.flatMap((r) => r.note ?? []) };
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
  const notes = [...competencyNotes, ...suggestionNotes].filter((n, i, all) =>
    n.kind === 'renamed'
      ? all.findIndex((m) => m.kind === 'renamed' && m.from === n.from) === i
      : n.line !== modelLine && all.findIndex((m) => m.kind === 'left_out' && m.line === n.line) === i,
  );
  // A removed citation quotes a proxy line, which the description then holds.
  const refused = draft.refused || dropped > 0 || pedigree(description) || years(description);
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
