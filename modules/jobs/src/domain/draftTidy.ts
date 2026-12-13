import type { Citation } from '@credalent/ai';

// What code settles after the model drafts (AIV-P1-485): British spelling, and one competency for one line.

// shortcut: a short list of the words the model writes in American spelling, not a dictionary; add a word when a
// draft shows one.
const BRITISH: readonly [RegExp, string][] = [
  [/\b(organi)z(ation|ations|ational|e|es|ed|ing)\b/gi, '$1s$2'],
  [/\b(authori)z(ation|ations|e|es|ed|ing)\b/gi, '$1s$2'],
  [/\b(prioriti)z(ation|e|es|ed|ing)\b/gi, '$1s$2'],
];

/** `text` in British spelling for the listed words, keeping each word's capital. */
export const britishSpelling = (text: string) => BRITISH.reduce((out, [word, to]) => out.replace(word, to), text);

type Tidy = {
  name: string;
  evidenceExpected: string;
  weight: number;
  level: number;
  type: string;
  citations: Citation[];
};

const sameSpan = (a: Citation, b: Citation) => a.start === b.start && a.end === b.end;
const words = (name: string) => new Set(name.toLowerCase().match(/\p{L}{4,}/gu));

/**
 * Items citing the same line with a word of their names in common are one need counted twice: the later joins the
 * earlier (weights added to 100 at most, the higher level, mandatory if either, both citations). Returns the items and
 * how many joined. shortcut: names with no word in common are never joined, so "SLOs" and "Postmortems" from one line
 * stay two; the prompt asks the model to give one competency a need, tighten this when a live draft shows it.
 */
export function oneCompetencyPerLine<T extends Tidy>(items: T[]): { items: T[]; merged: number } {
  const out: T[] = [];
  let merged = 0;
  for (const item of items) {
    const into = out.findIndex(
      (kept) =>
        kept.citations.some((c) => item.citations.some((d) => sameSpan(c, d))) &&
        [...words(kept.name)].some((w) => words(item.name).has(w)),
    );
    const kept = out[into];
    if (!kept) {
      out.push(item);
      continue;
    }
    merged++;
    out[into] = {
      ...kept,
      weight: Math.min(100, kept.weight + item.weight),
      level: Math.max(kept.level, item.level),
      type: kept.type === 'mandatory' || item.type === 'mandatory' ? 'mandatory' : kept.type,
      citations: [...kept.citations, ...item.citations.filter((c) => !kept.citations.some((k) => sameSpan(k, c)))],
    };
  }
  return { items: out, merged };
}
