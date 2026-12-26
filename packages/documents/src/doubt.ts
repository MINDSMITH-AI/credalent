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
/** More filled shapes, or numbers to draw them, than bullets and rules need: text drawn as outlines. */
const MAX_FILLS = 100;
const MAX_FILL_NUMBERS = 4000;
/** A bullet is as wide as it is high and no larger than this; a page of them is one shape again and again. */
const MAX_BULLET_POINTS = 6;
/** More shapes than this are not compared with the text. */
const MAX_PAINTED = 1000;
/** A larger image can hold text: a photo of a person is smaller. In points: 2.5 by 2.5 inches. */
const MAX_IMAGE_AREA = 180 * 180;
const MAX_LINE_POINTS = 3;

type Matrix = [number, number, number, number, number, number];
type Box = Omit<TextBox, 'text'>;
export type PdfPage = {
  fnArray: number[];
  argsArray: unknown[];
  items: { str: string; width: number; height: number; transform: number[] }[];
  /** The page's text runs, in points from its top left. */
  boxes: TextBox[];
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
  const { fnArray, argsArray, items, boxes, toPage, annotations } = page;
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

  if (fusedColumns(items)) return true;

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
  let drawn = 0;
  const bullets = new Set<string>();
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
        if (key === 'LW') state = { ...state, line: Number(value) };
        if (key === 'ca') state = { ...state, faint: Number(value) < 0.5 };
      }
    } else if (name === 'clip' || name === 'eoClip') clipping = true;
    else if (name === 'constructPath') {
      const bounds = args[2] as ArrayLike<number> & Iterable<number>;
      if (!bounds) return true;
      const box = boxOf(bounds);
      if (clipping) {
        // A shape's bounds say what it clips only when it is a rectangle; any other holds no text for certain.
        const upright = state.ctm[1] === 0 && state.ctm[2] === 0;
        const clip = upright && isRectangle((args[1] as ArrayLike<number>[])[0], bounds) ? box : NOTHING;
        state = { ...state, clips: [...state.clips, clip] };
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
      const numbers = (args[1] as ArrayLike<number>[])[0]?.length ?? 0;
      const [wide, high] = [box.x1 - box.x0, box.y1 - box.y0];
      const bullet = `${numbers} ${wide.toFixed(1)}`;
      if (!bullets.has(bullet)) drawn += numbers;
      if (wide <= MAX_BULLET_POINTS && Math.abs(wide - high) < 0.1) bullets.add(bullet);
      if (++fills > MAX_FILLS || drawn > MAX_FILL_NUMBERS) return true;
      // White laid down before any text is the page's own background.
      if (shown || !state.white) painted.push(box);
    } else if (IMAGES.includes(name)) {
      const box = boxOf([0, 0, 1, 1]);
      if ((box.x1 - box.x0) * (box.y1 - box.y0) > MAX_IMAGE_AREA) return true;
      painted.push(box);
    } else if (name === 'showText' || name === 'showSpacedText') {
      // The odd modes do not fill the glyphs: outlined, invisible or clipping only.
      if (state.white || state.faint || state.mode % 2 === 1) return true;
      // Which run this is, is not known here, so a clip in force must hold all of the page's text.
      if (state.clips.some((clip) => cores.some((b) => !within(b, clip)))) return true;
      shown = true;
    } else return true;
  }
  return painted.length > MAX_PAINTED || painted.some((shape) => cores.some((b) => overlap(shape, b)));
}

const NOTHING: Box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };

/** Four corners, each on the bounds and each sharing one side with the next, then a close. */
function isRectangle(path: ArrayLike<number> | undefined, bounds: ArrayLike<number>): boolean {
  if (path?.length !== 13) return false;
  const corners = [1, 4, 7, 10].map((i) => [path[i], path[i + 1]] as const);
  return corners.every(([x, y], i) => {
    const [nextX, nextY] = corners[(i + 1) % 4] ?? [];
    return (
      (x === bounds[0] || x === bounds[2]) && (y === bounds[1] || y === bounds[3]) && (x === nextX) !== (y === nextY)
    );
  });
}

/** Wider than a typewriter's space (0.6), as a share of the text's height. */
const FUSED_GAP = 0.65;

/** Two columns so close that their lines join: three lines with a wide gap between words, ending at one place. */
function fusedColumns(items: PdfPage['items']): boolean {
  const starts: number[] = [];
  let last: { end: number; y: number; words: boolean } | undefined;
  for (const { str, width, height: size, transform } of items) {
    if (!str.trim()) continue;
    const [x = 0, y = 0] = transform.slice(4);
    // A bullet or a list number has the same gap after it on every line.
    if (last?.words && Math.abs(y - last.y) < size / 2 && x - last.end > FUSED_GAP * size && x - last.end < size)
      starts.push(x);
    last = { end: x + width, y, words: /[\p{L}\p{N}]{2}/u.test(str) };
  }
  starts.sort((a, b) => a - b);
  // A gap wider than a line is high is a column gap already (columns.ts), where dates on the right are allowed.
  return starts.some((x, i) => (starts[i + 2] ?? Infinity) - x < 1);
}

/** A run may pass a clip's edge by a point: a trailing space or an accent. */
const within = (b: Box, clip: Box) =>
  b.x0 >= clip.x0 - 1 && b.x1 <= clip.x1 + 1 && b.y0 >= clip.y0 - 1 && b.y1 <= clip.y1 + 1;

export type WordNode = Record<string, unknown>;

// Tracked changes, text kept in another part, symbols, objects, legacy shapes, equations, a form's prompt, a page
// colour, and a picture that may lie over the text.
const DOUBTFUL_ELEMENTS = new Set(
  (
    'w:ins w:del w:moveFrom w:moveTo w:altChunk w:footnoteReference w:endnoteReference w:sym w:object w:pict ' +
    'w:framePr w:showingPlcHdr m:oMath m:oMathPara w:background wp:wrapNone'
  ).split(' '),
);
// Every property a run may have; another one (a highlight, a Word 2010 text fill) may hide its text.
const RUN_PROPERTIES = new Set(
  (
    'w:rStyle w:rFonts w:b w:bCs w:i w:iCs w:caps w:smallCaps w:noProof w:snapToGrid w:vanish w:webHidden w:color ' +
    'w:spacing w:w w:kern w:position w:sz w:szCs w:sz-cs w:u w:shd w:bdr w:vertAlign w:rtl w:cs w:lang w:eastAsianLayout ' +
    'w14:ligatures w14:numForm w14:numSpacing w14:stylisticSets w14:cntxtAlts'
  ).split(' '),
);
/** 2.5 by 2.5 inches in Word's units. */
const MAX_PICTURE_AREA = 2_286_000 ** 2;
/** A property switched off, as Google Docs and LibreOffice write every one they do not use. */
const OFF = ['0', 'false', 'off', 'none'];

/** True when a property hides its text: the white of the page, tiny, squeezed, shaded, or moved away. */
function hides(tag: string, attributes: Record<string, string>): boolean {
  const at = (name: string) => attributes[`@_w:${name}`];
  // Twentieths of a point, or half points for a size and a position; missing is 0.
  const number = (name: string) => Number(at(name) ?? 0);
  switch (tag) {
    case 'w:vanish':
    case 'w:webHidden':
      return !OFF.includes(at('val') ?? '');
    case 'w:color':
      return nearWhite(`#${at('val')}`) || /^(?:background|light)/.test(at('themeColor') ?? '');
    case 'w:shd':
      return !['clear', 'nil'].includes(at('val') ?? 'clear') || !['auto', 'FFFFFF'].includes(at('fill') ?? 'auto');
    case 'w:sz':
      return number('val') < 2 * MIN_TEXT_POINTS;
    case 'w:w':
      return number('val') < 50;
    case 'w:position':
      return Math.abs(number('val')) > 12;
    case 'w:spacing':
      return number('val') < -20 || (at('lineRule') === 'exact' && number('line') < 80);
    case 'w:ind': {
      const left = number('left') + number('start');
      const right = number('right') + number('end');
      // The margin is an inch; a first line hangs out of the paragraph by `hanging`.
      return (
        left > 6000 || right > 6000 || right < -1000 || number('firstLine') > 6000 || left - number('hanging') < -1000
      );
    }
    case 'w:tab':
      // A stop past the page's right edge; dates stop near 10,000.
      return number('pos') > 12_000;
    default:
      return false;
  }
}

/** True when the part (the document, or its styles) may show something other than its text, or hide some of it. */
export function wordDoubt(nodes: WordNode[], inRun = false): boolean {
  return nodes.some((node) => {
    const tag = Object.keys(node).find((key) => key !== ':@') ?? '';
    const attributes = (node[':@'] ?? {}) as Record<string, string>;
    if (
      DOUBTFUL_ELEMENTS.has(tag) ||
      (inRun && !RUN_PROPERTIES.has(tag) && !OFF.includes(attributes['@_w:val'] ?? '')) ||
      hides(tag, attributes)
    )
      return true;
    // A table's style applies to tables only, and a document with one is not read here.
    if (tag === 'w:style' && attributes['@_w:type'] === 'table') return false;
    if (tag === 'wp:extent' && Number(attributes['@_cx']) * Number(attributes['@_cy']) > MAX_PICTURE_AREA) return true;
    // A chart, a diagram or a text box.
    if (tag === 'a:graphicData' && !attributes['@_uri']?.endsWith('/picture')) return true;
    const children = node[tag];
    return Array.isArray(children) && wordDoubt(children as WordNode[], tag === 'w:rPr');
  });
}
