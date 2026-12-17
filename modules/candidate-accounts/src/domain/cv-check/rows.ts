// The four rows of the CCheck artboard over the checks, and Credalent's own "consistent and in order" date rule
// (AIV-P3-010), which is not from Resume-Matcher.
import { parseChecks } from './checks.ts';
import { HEADINGS, headingLine, isHeading, normalize } from './headings.ts';
import type { CheckId, CvCheck, CvCheckResult, CvExtraction, CvRow, CvRowId } from './types.ts';

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const POINT = String.raw`(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*|(0?[1-9]|1[0-2])\s*[/.]\s*)?((?:19|20)\d{2})`;
const RANGE = new RegExp(String.raw`\b${POINT}\s*(?:-|–|—|\bto\b)\s*(?:${POINT}|present|current|now|date)`, 'g');

const month = (name?: string, number?: string) => (name ? MONTHS.indexOf(name) + 1 : Number(number ?? 0));

/**
 * False when a range ends before it starts, or a section's entries are neither newest first nor oldest first.
 * shortcut: month names are English and a section is what lies between two headings, so a file read column by column in
 * an odd order can warn; calibrate on real layouts when the round trip arrives (#1638).
 */
export function datesInOrder(text: string): boolean {
  const names = Object.values(HEADINGS).flat();
  const sections: string[][] = [[]];
  for (const line of normalize(text).split('\n')) {
    const heading = headingLine(line);
    if (heading !== null && isHeading(heading, names)) sections.push([]);
    sections.at(-1)?.push(line);
  }
  return sections.every((lines) => {
    const starts: number[] = [];
    for (const m of lines.join('\n').matchAll(RANGE)) {
      const from = { year: Number(m[3]), month: month(m[1], m[2]) };
      const to = m[6] ? { year: Number(m[6]), month: month(m[4], m[5]) } : null;
      if (to && (to.year < from.year || (to.year === from.year && to.month && to.month < from.month))) return false;
      starts.push(from.year * 12 + from.month);
    }
    const sorted = starts.toSorted((a, b) => a - b).join();
    return starts.join() === sorted || starts.toReversed().join() === sorted;
  });
}

const ROWS: Record<CvRowId, CheckId[]> = {
  contact: ['contact_info', 'section_headings'],
  dates: ['dates', 'date_order'],
  images: ['text_layer', 'garbled_glyphs', 'text_coverage', 'images'],
  order: ['multi_column', 'tables', 'text_boxes', 'header_footer_content', 'page_count'],
};

const SEVERITY = { high: 0, medium: 1, low: 2 };

/** A row passes when each of its checks passes or does not apply; its fix is the worst: fail first, then severity. */
function rowsOf(checks: CvCheck[]): CvRow[] {
  return (Object.keys(ROWS) as CvRowId[]).map((id) => {
    const [worst] = checks
      .filter((c) => ROWS[id].includes(c.id) && c.status !== 'pass')
      .toSorted(
        (a, b) =>
          Number(a.status !== 'fail') - Number(b.status !== 'fail') || SEVERITY[a.severity] - SEVERITY[b.severity],
      );
    return { id, fix: worst && worst.status !== 'pass' ? { id: worst.id, status: worst.status } : null };
  });
}

export function checkExtraction(doc: CvExtraction): CvCheckResult {
  const checks: CvCheck[] = [
    ...parseChecks(doc),
    {
      id: 'date_order',
      category: 'content',
      severity: 'low',
      status: datesInOrder(doc.text) ? 'pass' : 'warn',
      params: {},
    },
  ];
  const rows = rowsOf(checks);
  return { checks, rows, passed: rows.filter((row) => !row.fix).length };
}
