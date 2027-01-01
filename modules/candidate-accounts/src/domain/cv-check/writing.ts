// Adapted from Resume-Matcher (Apache-2.0), apps/backend/app/services/writing_quality.py (`check_writing`), and
// modified: rewritten in TypeScript, only the weak opener, no metric and repeated opener rules, no writing score.
// See THIRD_PARTY_NOTICES.md.
import type { WritingFinding } from './types.ts';

const WEAK_OPENER =
  /^\W*(?:responsible for|helped with|helped to|helped|assisted with|assisted in|assisted|involved in|participated in|worked on|tasked with|duties included|in charge of)\b/i;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}_+#./&-]*/u;
// A digit, or an English number word ("one of" is not a count).
const NUMBER =
  /\d|\b(?:zero|one(?![- ](?:of|off)\b)|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundreds?|thousands?|millions?|billions?|dozens?)\b/i;
const REPEATED_LIMIT = 3;
const EXCERPT = 120;
export const MAX_FINDINGS = 30;

// "Built." and "Built" open a line the same way.
const opener = (bullet: string) => WORD.exec(bullet)?.[0].replace(/[./&-]+$/, '');

const excerpt = (text: string) => {
  const line = text.split(/\s+/).join(' ').trim();
  return line.length <= EXCERPT ? line : `${line.slice(0, EXCERPT - 1).trimEnd()}…`;
};

/** `entries` are the work and project bullets, grouped by entry. */
export function checkWriting(entries: readonly (readonly string[])[]): WritingFinding[] {
  const findings: WritingFinding[] = [];
  for (const bullets of entries) {
    const openers = new Map<string, string[]>();
    for (const bullet of bullets) {
      if (WEAK_OPENER.test(bullet)) findings.push({ rule: 'weak_opener', excerpt: excerpt(bullet) });
      if (!NUMBER.test(bullet)) findings.push({ rule: 'no_outcome', excerpt: excerpt(bullet) });
      const word = opener(bullet)?.toLowerCase();
      if (!word) continue;
      const same = openers.get(word);
      if (same) same.push(bullet);
      else openers.set(word, [bullet]);
    }
    for (const same of openers.values()) {
      if (same.length < REPEATED_LIMIT) continue;
      const word = opener(same[0] as string) as string;
      for (const bullet of same.slice(1))
        findings.push({ rule: 'repeated_opener', excerpt: excerpt(bullet), word, count: same.length });
    }
  }
  // shortcut: the first thirty only, so one long file cannot fill the page; page them if a real CV reaches it.
  return findings.slice(0, MAX_FINDINGS);
}
