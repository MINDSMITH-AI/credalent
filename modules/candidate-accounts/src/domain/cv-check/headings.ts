// Adapted from Resume-Matcher (Apache-2.0), apps/backend/app/services/ats_parse/headings.py, checks.py (`is_heading`) and
// normalize.py, and modified: rewritten in TypeScript, English synonyms only (Arabic joins when Arabic ships).
// See THIRD_PARTY_NOTICES.md.

export const HEADINGS = {
  summary: ['summary', 'profile', 'professional summary', 'about me', 'objective'],
  experience: [
    'experience',
    'work experience',
    'professional experience',
    'employment history',
    'work history',
    'employment',
    'appointments',
    'academic appointments',
    'professional appointments',
    'academic positions',
    'academic experience',
    'research experience',
    'teaching experience',
  ],
  education: ['education', 'academic background', 'qualifications'],
  skills: ['skills', 'technical skills', 'core competencies', 'competencies'],
  projects: ['projects', 'personal projects'],
} as const;

export const REQUIRED_SECTIONS = ['experience', 'education', 'skills'] as const;

// What may follow a synonym: punctuation ("&", ":") or a joining word. Prose that merely starts with one is no heading.
const JOINER = /^(?:[^\p{L}\p{N}_\s]|and\s)/u;

/** "S U M M A R Y" is rejoined; five letters at least, so "a b c" stays. */
const joinLetters = (line: string) =>
  line.replace(/(?<!\S)\p{L}(?: \p{L})+(?!\S)/gu, (run) => (run.length >= 5 ? run.replaceAll(' ', '') : run));

export const normalize = (text: string): string =>
  text
    .normalize('NFKC')
    .replace(/(\w)-\n\s*(\w)/g, '$1-$2')
    .split('\n')
    .map(joinLetters)
    .join('\n')
    .replace(/[ \t]+/g, ' ')
    .toLowerCase()
    .trim();

export function isHeading(line: string, names: readonly string[]): boolean {
  return names.some((name) => {
    if (!line.startsWith(name)) return false;
    const rest = line.slice(name.length).trimStart();
    return rest === '' || names.includes(rest) || JOINER.test(rest);
  });
}

/** The text's short lines, as heading candidates. */
export const headingLine = (line: string): string | null => {
  // Length first: the trim's regex is quadratic on a long run of ":" or "|".
  if (line.length > 60) return null;
  const words = line.split(' ').filter(Boolean).length;
  return words > 0 && words <= 6 ? line.replace(/^[ :•|]+|[ :•|]+$/g, '') : null;
};

export function findSections(text: string): (typeof REQUIRED_SECTIONS)[number][] {
  const lines = normalize(text)
    .split('\n')
    .map(headingLine)
    .filter((line) => line !== null);
  return REQUIRED_SECTIONS.filter((kind) => lines.some((line) => isHeading(line, HEADINGS[kind])));
}
