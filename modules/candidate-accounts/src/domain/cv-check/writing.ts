// Adapted from Resume-Matcher (Apache-2.0), apps/backend/app/services/writing_quality.py (`check_writing`), and
// modified: rewritten in TypeScript, only the weak opener, no metric and repeated opener rules, no writing score.
// See THIRD_PARTY_NOTICES.md.
import type { WritingFinding } from './types.ts';

const WEAK_OPENER =
  /^\W*(?:responsible for|helped with|helped to|helped|assisted with|assisted in|assisted|involved in|participated in|worked on|tasked with|duties included|in charge of)\b/i;
const WORD = /[\p{L}\p{N}][\p{L}\p{N}_+#./&-]*/u;
const REPEATED_LIMIT = 3;
const EXCERPT = 120;
export const MAX_FINDINGS = 30;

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
      if (!/\d/.test(bullet)) findings.push({ rule: 'no_outcome', excerpt: excerpt(bullet) });
      const word = WORD.exec(bullet)?.[0];
      if (word) openers.set(word.toLowerCase(), [...(openers.get(word.toLowerCase()) ?? []), bullet]);
    }
    for (const same of openers.values()) {
      if (same.length < REPEATED_LIMIT) continue;
      const word = WORD.exec(same[0] as string)?.[0] as string;
      for (const bullet of same.slice(1))
        findings.push({ rule: 'repeated_opener', excerpt: excerpt(bullet), word, count: same.length });
    }
  }
  // shortcut: the first thirty only, so one long file cannot fill the page; page them if a real CV reaches it.
  return findings.slice(0, MAX_FINDINGS);
}
