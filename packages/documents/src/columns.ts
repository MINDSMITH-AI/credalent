// Adapted from Resume-Matcher (Apache-2.0), apps/backend/app/services/ats_parse/checks.py, and modified: rewritten in
// TypeScript, thresholds kept (AIV-P3-010; moved here from the CV check in AIV-P1-753). See THIRD_PARTY_NOTICES.md.
import type { TextBox } from './readDocument.ts';

/** The CV check's own limits: where a gutter may be (% of the width), and how much text stands on each side of it. */
const CV_CHECK = { from: 25, to: 75, by: 2, minBoxes: 3, minCoverage: 0.05 };
/** For a read that must not mix two columns (readSure.ts): any gutter, a narrow sidebar's too, and any two lines. */
export const ANY_COLUMN = { from: 5, to: 95, by: 0.25, minBoxes: 2, minCoverage: 0 };
// Dates and places right-aligned beside entry titles: narrow boxes ending at one edge.
const RIGHT_BAND_MAX_WIDTH = 0.3;
const RIGHT_BAND_EDGE_TOLERANCE = 2;
const RIGHT_BAND_MIN_FLUSH = 0.8;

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
export function hasColumns(
  { width, height, boxes }: { width: number; height: number; boxes: TextBox[] },
  { from, to, by, minBoxes, minCoverage } = CV_CHECK,
): boolean {
  if (height <= 0 || boxes.length < 4) return false;
  for (let step = from; step <= to; step += by) {
    const gutter = (width * step) / 100;
    for (const [lo, hi] of freeBands(
      boxes.filter((b) => b.x0 < gutter && gutter < b.x1),
      height,
    )) {
      const inBand = boxes.filter((b) => b.y1 > lo && b.y0 < hi);
      const left = inBand.filter((b) => b.x1 <= gutter);
      const right = inBand.filter((b) => b.x0 >= gutter);
      if (Math.min(left.length, right.length) < minBoxes || isRightAlignedBand(right, width)) continue;
      const clip = (side: TextBox[]) => side.map((b): [number, number] => [Math.max(b.y0, lo), Math.min(b.y1, hi)]);
      if (Math.min(unionLength(clip(left)), unionLength(clip(right))) / height >= minCoverage) return true;
    }
  }
  return false;
}
