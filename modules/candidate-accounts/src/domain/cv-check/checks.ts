// Adapted from Resume-Matcher (Apache-2.0), apps/backend/app/services/ats_parse/checks.py, and modified: rewritten in
// TypeScript, thresholds kept, results mapped to Credalent's four rows (rows.ts); template expectations, the academic CV
// mode and the parse score are left out. See THIRD_PARTY_NOTICES.md.
import { findSections, normalize, REQUIRED_SECTIONS } from './headings.ts';
import type { CheckStatus, CvCheck, CvExtraction, PageLayout, TextBox } from './types.ts';

const MIN_TEXT_CHARACTERS = 50;
const SPARSE_PAGE_CHARACTERS = 200;
const COLUMN_MIN_COVERAGE = 0.05;
const COLUMN_MIN_BOXES = 3;
// Dates and places right-aligned beside entry titles: narrow boxes ending at one edge.
const RIGHT_BAND_MAX_WIDTH = 0.3;
const RIGHT_BAND_EDGE_TOLERANCE = 2;
const RIGHT_BAND_MIN_FLUSH = 0.8;
const MAX_COMFORTABLE_PAGES = 2;

// The local part is bounded, so a long "a.a.a..." run without "@" stays linear.
export const EMAIL = /[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)+/;
// Seven characters at least; hasPhone then needs seven digits that are not all date parts.
const PHONE = /\+?\d[\d\s().-]{5,}\d/g;
const DATE_PART = /^(?:(?:19|20)\d{2}|0?[1-9]|1[0-2])$/;
const YEAR = /\b(?:19|20)\d{2}\b/;
const GARBLED = /\(cid:\d+\)|\u{FFFD}|[\u{E000}-\u{F8FF}]/gu;

const visible = (text: string) => text.replace(/\s/g, '').length;

type Outcome = [CheckStatus, CvCheck['params']?] | null;

function textLayer(doc: CvExtraction): Outcome {
  const count = visible(doc.text);
  return [count >= MIN_TEXT_CHARACTERS ? 'pass' : 'fail', { count }];
}

function garbledGlyphs(doc: CvExtraction): Outcome {
  const count = doc.text.match(GARBLED)?.length ?? 0;
  const ratio = count / Math.max(1, visible(doc.text));
  return [ratio > 0.05 ? 'fail' : ratio > 0.005 ? 'warn' : 'pass', { count }];
}

function textCoverage(doc: CvExtraction): Outcome {
  if (doc.kind !== 'pdf' || doc.pages.length === 0) return null;
  const pages = doc.pages.flatMap((page, i) =>
    page.images && visible(page.boxes.map((b) => b.text).join('')) < SPARSE_PAGE_CHARACTERS ? [i + 1] : [],
  );
  return [pages.length === 0 ? 'pass' : pages.length === doc.pages.length ? 'fail' : 'warn', { pages }];
}

function unionLength(intervals: [number, number][]): number {
  let total = 0;
  let end = -Infinity;
  for (const [lo, hi] of intervals.toSorted((a, b) => a[0] - b[0])) {
    if (hi > end) {
      total += hi - Math.max(lo, end);
      end = hi;
    }
  }
  return total;
}

/** The vertical bands no box crossing the gutter covers. */
function freeBands(blocked: TextBox[], height: number): [number, number][] {
  const bands: [number, number][] = [];
  let cursor = 0;
  for (const { y0, y1 } of blocked.toSorted((a, b) => a.y0 - b.y0)) {
    if (y0 > cursor) bands.push([cursor, y0]);
    cursor = Math.max(cursor, y1);
  }
  if (cursor < height) bands.push([cursor, height]);
  return bands;
}

/** A sidebar is ragged on the right; dates beside titles all end at one edge and would otherwise read as a column. */
function isRightAlignedBand(boxes: TextBox[], pageWidth: number): boolean {
  const edge = Math.max(...boxes.map((b) => b.x1));
  const flush = boxes.filter((b) => edge - b.x1 <= RIGHT_BAND_EDGE_TOLERANCE).length;
  const widest = Math.max(...boxes.map((b) => b.x1 - b.x0));
  return flush >= RIGHT_BAND_MIN_FLUSH * boxes.length && widest < RIGHT_BAND_MAX_WIDTH * pageWidth;
}

/** True when a vertical gutter separates two text columns over a large span. */
export function hasColumns({ width, height, boxes }: PageLayout): boolean {
  if (height <= 0 || boxes.length < 4) return false;
  for (let step = 25; step <= 75; step += 2) {
    const gutter = (width * step) / 100;
    for (const [lo, hi] of freeBands(
      boxes.filter((b) => b.x0 < gutter && gutter < b.x1),
      height,
    )) {
      const inBand = boxes.filter((b) => b.y1 > lo && b.y0 < hi);
      const left = inBand.filter((b) => b.x1 <= gutter);
      const right = inBand.filter((b) => b.x0 >= gutter);
      if (Math.min(left.length, right.length) < COLUMN_MIN_BOXES || isRightAlignedBand(right, width)) continue;
      const clip = (side: TextBox[]) => side.map((b): [number, number] => [Math.max(b.y0, lo), Math.min(b.y1, hi)]);
      if (Math.min(unionLength(clip(left)), unionLength(clip(right))) / height >= COLUMN_MIN_COVERAGE) return true;
    }
  }
  return false;
}

function multiColumn(doc: CvExtraction): Outcome {
  const pages =
    doc.kind === 'docx'
      ? doc.columns > 1
        ? [1]
        : []
      : doc.pages.flatMap((page, i) => (hasColumns(page) ? [i + 1] : []));
  return [pages.length ? 'fail' : 'pass', { pages }];
}

function tables(doc: CvExtraction): Outcome {
  return doc.kind === 'docx' ? [doc.tables ? 'warn' : 'pass', { count: doc.tables }] : null;
}

function textBoxes(doc: CvExtraction): Outcome {
  if (doc.kind !== 'docx') return null;
  const count = visible(doc.textBoxText);
  return [count >= MIN_TEXT_CHARACTERS ? 'fail' : count ? 'warn' : 'pass', { count }];
}

/** Lines repeated in the top or bottom 8 % of two or more pages. */
function repeatedMarginLines(pages: PageLayout[]): number {
  const seenOn = new Map<string, number>();
  for (const page of pages) {
    const lines = new Set(
      page.boxes
        .filter((b) => b.y0 > page.height * 0.92 || b.y1 < page.height * 0.08)
        .map((b) => normalize(b.text))
        .filter(Boolean),
    );
    for (const line of lines) seenOn.set(line, (seenOn.get(line) ?? 0) + 1);
  }
  return [...seenOn.values()].filter((n) => n >= 2).length;
}

function headerFooter(doc: CvExtraction): Outcome {
  if (doc.kind === 'docx')
    return [EMAIL.test(doc.marginText) && !EMAIL.test(doc.text) ? 'fail' : doc.marginText.trim() ? 'warn' : 'pass'];
  if (doc.pages.length < 2) return null;
  const count = repeatedMarginLines(doc.pages);
  return [count ? 'warn' : 'pass', { count }];
}

const images = (doc: CvExtraction): Outcome => [doc.images ? 'warn' : 'pass', { count: doc.images }];

function pageCount(doc: CvExtraction): Outcome {
  // A DOCX has no page count, so it is listed only when it was cut.
  if (doc.pageCount === null) return doc.truncated ? ['warn'] : null;
  return [doc.truncated || doc.pageCount > MAX_COMFORTABLE_PAGES ? 'warn' : 'pass', { count: doc.pageCount }];
}

/** A phone-shaped digit run: at least 7 digits that are not all date parts. */
export function hasPhone(text: string): boolean {
  return (text.match(PHONE) ?? []).some((match) => {
    const groups = match.match(/\d+/g) ?? [];
    return groups.join('').length >= 7 && !groups.every((group) => DATE_PART.test(group));
  });
}

function contactInfo(doc: CvExtraction): Outcome {
  const email = EMAIL.exec(doc.text);
  if (!email) return ['fail'];
  return [!hasPhone(doc.text) || email.index / doc.text.length > 0.25 ? 'warn' : 'pass'];
}

function sectionHeadings(doc: CvExtraction): Outcome {
  const found = findSections(doc.text);
  const missing = REQUIRED_SECTIONS.filter((kind) => !found.includes(kind));
  const status = !missing.length ? 'pass' : missing.includes('experience') || missing.length > 1 ? 'fail' : 'warn';
  return [status, { count: missing.length }];
}

const dates = (doc: CvExtraction): Outcome => [YEAR.test(doc.text) ? 'pass' : 'warn'];

/** In the order "Show all checks" lists them. A check that does not apply to the file returns null. */
const CHECKS = [
  ['text_layer', 'extraction', 'high', textLayer],
  ['garbled_glyphs', 'extraction', 'high', garbledGlyphs],
  ['text_coverage', 'extraction', 'medium', textCoverage],
  ['multi_column', 'layout', 'medium', multiColumn],
  ['tables', 'layout', 'medium', tables],
  ['text_boxes', 'layout', 'medium', textBoxes],
  ['header_footer_content', 'layout', 'medium', headerFooter],
  ['images', 'layout', 'low', images],
  ['page_count', 'layout', 'low', pageCount],
  ['contact_info', 'content', 'high', contactInfo],
  ['section_headings', 'content', 'medium', sectionHeadings],
  ['dates', 'content', 'low', dates],
] as const;

export function parseChecks(doc: CvExtraction): CvCheck[] {
  return CHECKS.flatMap(([id, category, severity, run]) => {
    const outcome = run(doc);
    return outcome ? [{ id, category, severity, status: outcome[0], params: outcome[1] ?? {} }] : [];
  });
}
