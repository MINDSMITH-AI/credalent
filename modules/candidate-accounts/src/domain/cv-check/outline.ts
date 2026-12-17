// The parts of a CV the job check reads, taken from the text layer alone (AIV-P3-011). Credalent's own, not ported.
// shortcut: no AI parse, so this goes by English headings and line shape: a file read column by column in an odd order,
// an unknown heading or a job title written like a sentence can be misread; use the structured parse when #1638 adds it.
import { HEADINGS, headingLine, isHeading, normalize } from './headings.ts';

type Section = keyof typeof HEADINGS | 'other';

const SECTIONS: [Section, readonly string[]][] = [
  ...(Object.entries(HEADINGS) as [Section, readonly string[]][]),
  // Headings that end a work section, so what follows them is not read as work.
  ['other', ['certifications', 'certificates', 'awards', 'languages', 'interests', 'publications', 'references']],
];

const MARKER = /^(?:[•‣▪●◦·■➢✓]|[-–—*](?=\s|$))\s*/u;
const DATE_RANGE = /(?:19|20)\d{2}\s*(?:-|–|—|\bto\b)\s*(?:\p{L}+\.?\s*)?(?:(?:19|20)\d{2}|present|current|now|date)/iu;
const CONTACT = /@|https?:|www\.|linkedin|github|\d[\d\s().-]{6,}\d/i;

/** Without a marker, a line of work reads as a sentence: most words after the first are lower case. */
function isSentence(line: string): boolean {
  const [first = '', ...rest] = line.split(/\s+/);
  const words = rest.filter((word) => /^\p{L}/u.test(word));
  return (
    rest.length >= 2 && /^\p{Lu}/u.test(first) && words.filter((w) => /^\p{Ll}/u.test(w)).length * 2 >= words.length
  );
}

/** The bullets of one work or projects section, one group for each entry: any other line starts the next. */
function entriesOf(lines: string[]): string[][] {
  const marked = lines.some((line) => MARKER.test(line));
  const entries: string[][] = [[]];
  let pending = false;
  for (const line of lines) {
    const text = line.replace(MARKER, '');
    const entry = entries.at(-1) as string[];
    // A PDF can draw the marker as its own run, on the line before its words.
    if (!text) pending = true;
    else if (pending || (marked ? MARKER.test(line) : isSentence(text) && !DATE_RANGE.test(text))) {
      entry.push(text);
      pending = false;
    } else if (entry.length && /^\p{Ll}/u.test(text)) entry.push(`${entry.pop()} ${text}`);
    else if (entry.length) entries.push([]);
  }
  return entries.filter((entry) => entry.length);
}

export type CvOutline = {
  found: Set<Section>;
  /** The lines under the name, before the first heading, that are not contact details. */
  headline: string;
  summary: string;
  /** Experience, education and projects: where dates are read. */
  dated: string;
  entries: string[][];
};

export function outline(text: string): CvOutline {
  const blocks: { section: Section | 'header'; lines: string[] }[] = [{ section: 'header', lines: [] }];
  for (const raw of text.normalize('NFKC').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const heading = headingLine(normalize(line));
    const section = heading === null ? undefined : SECTIONS.find(([, names]) => isHeading(heading, names))?.[0];
    if (section) blocks.push({ section, lines: [] });
    else blocks.at(-1)?.lines.push(line);
  }
  const lines = (...sections: (Section | 'header')[]) =>
    blocks.filter((b) => sections.includes(b.section)).flatMap((b) => b.lines);
  return {
    found: new Set(blocks.flatMap((b) => (b.section === 'header' ? [] : [b.section]))),
    // A file with no heading has no headline to tell apart.
    headline:
      blocks.length > 1
        ? lines('header')
            .slice(1)
            .filter((line) => !CONTACT.test(line))
            .join('\n')
        : '',
    summary: lines('summary').join(' '),
    dated: lines('experience', 'education', 'projects').join('\n'),
    entries: blocks
      .filter((b) => b.section === 'experience' || b.section === 'projects')
      .flatMap((b) => entriesOf(b.lines)),
  };
}
