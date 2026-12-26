// Whether a reader of the page sees the same text this reader gets (AIV-P1-753). A CV read here becomes evidence, so
// only what is understood is trusted: an operator, a Word element or a geometry not named here is a doubt, and the file
// goes to a paid reader. A doubt says nothing about the candidate: a coloured band or a tracked change is one.
// shortcut: strict on purpose, so some honest layouts are paid for; loosen one rule at a time from the measured share.
import type { TextBox } from './readDocument.ts';

/** Text shorter than 4 pt is not meant to be read. */
const MIN_TEXT_POINTS = 4;
/** How far each colour channel may be from 255 and still pass for the white of the page. */
const NEAR_WHITE = 48;
/** The narrowest a run may be, as a share of its height for each character: "l" in Helvetica is 0.22. */
const MIN_CHARACTER_WIDTH = 0.15;
/** More filled shapes than bullets and rules need: text drawn as outlines. */
const MAX_FILLS = 100;
/** A larger image can hold text: a photo of a person is smaller. */
const MAX_IMAGE_SHARE = 0.25;
const MAX_LINE_POINTS = 3;

type Matrix = [number, number, number, number, number, number];
type Box = Omit<TextBox, 'text'>;
export type PdfPage = {
  fnArray: number[];
  argsArray: unknown[];
  items: { str: string; width: number; height: number; transform: number[] }[];
  /** The page's text runs, in points from its top left. */
  boxes: TextBox[];
  width: number;
  height: number;
  toPage: (x: number, y: number) => number[];
  annotations: { subtype?: unknown }[];
};

const nearWhite = (hex: unknown) =>
  typeof hex === 'string' && [1, 3, 5].every((i) => 255 - parseInt(hex.slice(i, i + 2), 16) < NEAR_WHITE);

/** `n` applied before `m`, as a PDF's cm operator does. */
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

const overlap = (a: Box, b: Box, by = 0) =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > by && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0);

/** The middle of a run: an underline or a neighbouring line may touch its edges. */
const core = (b: Box): Box => ({ x0: b.x0, x1: b.x1, y0: b.y0 + (b.y1 - b.y0) * 0.2, y1: b.y1 - (b.y1 - b.y0) * 0.2 });

// Operators that neither paint nor change what is seen. Text placement and squeezing are checked on the runs themselves.
const HARMLESS = new Set(
  (
    'dependency setLineCap setLineJoin setMiterLimit setDash setRenderingIntent setFlatness beginText endText ' +
    'setCharSpacing setWordSpacing setHScale setLeading setFont setTextRise moveText setLeadingMoveText setTextMatrix ' +
    'nextLine setStrokeRGBColor setStrokeColorN markPoint markPointProps beginMarkedContent endMarkedContent ' +
    'beginCompat endCompat'
  ).split(' '),
);
const IMAGES = ['paintImageXObject', 'paintInlineImageXObject', 'paintImageMaskXObject'];
const STROKES = ['stroke', 'closeStroke'];

/** True when the page may show something other than its text runs, or hides one of them. */
export function pdfDoubt(OPS: Record<string, number>, page: PdfPage): boolean {
  const { fnArray, argsArray, items, boxes, width, height, toPage, annotations } = page;
  // A note, a form field or a stamp shows text the page's own runs do not hold.
  if (annotations.some((a) => a.subtype !== 'Link')) return true;
  const unseen = items.some(({ str, width: w, height: size, transform: [a = 0, b = 0, c = 0, d = 0] }) => {
    const length = str.trim().length;
    // A slant (c) is fake italics; a turn or a mirror has b, or a negative a or d.
    const upright = a > 0 && d > 0 && b === 0 && Math.abs(c) < d / 2;
    return length > 0 && (!upright || size < MIN_TEXT_POINTS || w < MIN_CHARACTER_WIDTH * size * length);
  });
  if (unseen) return true;
  const cores = boxes.map(core);
  if (cores.some((a, i) => cores.slice(i + 1).some((b) => overlap(a, b, 1)))) return true;

  const names = new Map(Object.entries(OPS).map(([name, op]) => [op, name]));
  const is = (op: unknown, ...of: string[]) => of.includes(names.get(Number(op)) ?? '');
  let state = { ctm: [1, 0, 0, 1, 0, 0] as Matrix, clips: [] as Box[], line: 1, white: false, faint: false, mode: 0 };
  const stack: (typeof state)[] = [];
  /** The unit square, or a path's bounds, in points from the page's top left. */
  const boxOf = ([x0, y0, x1, y1]: ArrayLike<number> & Iterable<number>): Box => {
    const corners = [
      [x0, y0],
      [x1, y0],
      [x0, y1],
      [x1, y1],
    ].map(([x, y]) => {
      const [, , , , e, f] = times(state.ctm, [1, 0, 0, 1, x ?? 0, y ?? 0]);
      return toPage(e, f) as [number, number];
    });
    const xs = corners.map(([x]) => x);
    const ys = corners.map(([, y]) => y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const painted: Box[] = [];
  let shown = false;
  let clipping = false;
  let fills = 0;
  for (const [i, fn] of fnArray.entries()) {
    const args = (argsArray[i] ?? []) as unknown[];
    const name = names.get(fn) ?? '';
    if (HARMLESS.has(name)) continue;
    if (name === 'save') stack.push(state);
    else if (name === 'restore') state = stack.pop() ?? state;
    else if (name === 'transform') state = { ...state, ctm: times(state.ctm, args as Matrix) };
    else if (name === 'setLineWidth') state = { ...state, line: Number(args[0]) };
    else if (name === 'setFillRGBColor') state = { ...state, white: nearWhite(args[0]) };
    else if (name === 'setTextRenderingMode') state = { ...state, mode: Number(args[0]) };
    else if (name === 'beginMarkedContentProps') {
      // An optional layer can be off.
      if (args[0] === 'OC') return true;
    } else if (name === 'setGState') {
      for (const [key, value] of args[0] as [string, unknown][]) {
        if (key === 'SMask' && value) return true;
        if (key === 'BM' && value !== 'source-over') return true;
        if (key === 'ca') state = { ...state, faint: Number(value) < 0.5 };
      }
    } else if (name === 'clip' || name === 'eoClip') clipping = true;
    else if (name === 'constructPath') {
      const bounds = args[2] as ArrayLike<number> & Iterable<number>;
      if (!bounds) return true;
      const box = boxOf(bounds);
      if (clipping) {
        // Four corners and a close: a shape's bounds say what it clips only when it is a rectangle.
        if ((args[1] as ArrayLike<number>[])[0]?.length !== 13) return true;
        state = { ...state, clips: [...state.clips, box] };
        clipping = false;
      }
      if (is(args[0], 'endPath')) continue;
      if (is(args[0], ...STROKES)) {
        const wide = state.line * Math.hypot(state.ctm[0], state.ctm[1]);
        // A thin frame goes round its text; a straight line, or a thick one, can go over it.
        if (wide > MAX_LINE_POINTS || Math.min(box.x1 - box.x0, box.y1 - box.y0) <= MAX_LINE_POINTS)
          painted.push({
            x0: box.x0 - wide / 2,
            x1: box.x1 + wide / 2,
            y0: box.y0 - wide / 2,
            y1: box.y1 + wide / 2,
          });
        continue;
      }
      if (++fills > MAX_FILLS) return true;
      // White laid down before any text is the page's own background.
      if (shown || !state.white) painted.push(box);
    } else if (IMAGES.includes(name)) {
      const box = boxOf([0, 0, 1, 1]);
      if ((box.x1 - box.x0) * (box.y1 - box.y0) > MAX_IMAGE_SHARE * width * height) return true;
      painted.push(box);
    } else if (name === 'showText' || name === 'showSpacedText') {
      // The odd modes do not fill the glyphs: outlined, invisible or clipping only.
      if (state.white || state.faint || state.mode % 2 === 1) return true;
      // Which run this is, is not known here, so a clip in force must hold all of the page's text.
      if (state.clips.some((clip) => cores.some((b) => !within(b, clip)))) return true;
      shown = true;
    } else return true;
  }
  return painted.some((shape) => cores.some((b) => overlap(shape, b)));
}

/** A run may pass a clip's edge by a point: a trailing space or an accent. */
const within = (b: Box, clip: Box) =>
  b.x0 >= clip.x0 - 1 && b.x1 <= clip.x1 + 1 && b.y0 >= clip.y0 - 1 && b.y1 <= clip.y1 + 1;

export type WordNode = Record<string, unknown>;

// Tracked changes, text kept in another part, symbols, objects, legacy shapes, equations and a form's prompt.
const DOUBTFUL_ELEMENTS = new Set(
  (
    'w:ins w:del w:moveFrom w:moveTo w:altChunk w:footnoteReference w:endnoteReference w:sym w:object w:pict ' +
    'w:framePr w:showingPlcHdr m:oMath m:oMathPara'
  ).split(' '),
);
/** 2.5 inches in Word's units. */
const MAX_PICTURE_SIDE = 2_286_000;

/** True when the part (the document, or its styles) may show something other than its text, or hide some of it. */
export function wordDoubt(nodes: WordNode[]): boolean {
  return nodes.some((node) => {
    const tag = Object.keys(node).find((key) => key !== ':@') ?? '';
    const attributes = (node[':@'] ?? {}) as Record<string, string>;
    const at = (name: string) => attributes[`@_w:${name}`];
    const number = (name: string) => Number(at(name) ?? Number.NaN);
    if (DOUBTFUL_ELEMENTS.has(tag)) return true;
    // A table's style applies to tables only, and a document with one is not read here.
    if (tag === 'w:style' && at('type') === 'table') return false;
    if ((tag === 'w:vanish' || tag === 'w:webHidden') && !['0', 'false', 'off'].includes(at('val') ?? '')) return true;
    if (tag === 'w:color' && (nearWhite(`#${at('val')}`) || /^(?:background|light)/.test(at('themeColor') ?? '')))
      return true;
    if (tag === 'w:shd' && !['auto', 'FFFFFF', undefined].includes(at('fill'))) return true;
    if (tag === 'w:sz' && number('val') < 2 * MIN_TEXT_POINTS) return true;
    if (tag === 'w:w' && number('val') < 50) return true;
    // Letters drawn together, lines too close to read, and text moved off the page (twentieths of a point).
    if (tag === 'w:spacing' && (number('val') < -20 || (at('lineRule') === 'exact' && number('line') < 80)))
      return true;
    if (tag === 'w:ind' && Object.values(attributes).some((v) => Number(v) > 6_000 || Number(v) < -1_500)) return true;
    if (tag === 'wp:extent' && ['@_cx', '@_cy'].every((side) => Number(attributes[side]) > MAX_PICTURE_SIDE))
      return true;
    // A chart, a diagram or a text box.
    if (tag === 'a:graphicData' && !attributes['@_uri']?.endsWith('/picture')) return true;
    const children = node[tag];
    return Array.isArray(children) && wordDoubt(children as WordNode[]);
  });
}
