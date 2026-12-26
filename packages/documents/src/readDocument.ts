// Reads a file's own text and layout from a PDF or DOCX in memory: nothing is written anywhere, and no error carries
// the file's text. Shared by the free CV check (AIV-P3-010) and Add a job's job description (AIV-P1-670); one set of caps
// for both. What it reads follows Resume-Matcher's extract.py (Apache-2.0), over unpdf, fflate and fast-xml-parser
// instead of pdfminer and python-docx, and modified. See THIRD_PARTY_NOTICES.md.
import { XMLParser } from 'fast-xml-parser';
import { strFromU8, unzipSync } from 'fflate';
import { getDocumentProxy, getResolvedPDFJS } from 'unpdf';
import { hasColumns } from './columns.ts';

/** One run of text on a PDF page, in points from the page's top left. */
export type TextBox = { x0: number; x1: number; y0: number; y1: number; text: string };

export type PageLayout = { width: number; height: number; boxes: TextBox[]; images: number; columns: boolean };

export type DocumentExtraction = {
  kind: 'pdf' | 'docx';
  /** The file's own text in its own order: no OCR. */
  text: string;
  /** PDF only: the pages read. */
  pages: PageLayout[];
  /** PDF only: all pages, read or not. */
  pageCount: number | null;
  truncated: boolean;
  images: number;
  /** DOCX only, as are the three below. */
  columns: number;
  tables: number;
  textBoxText: string;
  /** Header and footer text. */
  marginText: string;
  /** Some text a reader may not see: white, transparent, invisible, painted over in white, under 4 pt or turned. Off-page text is never read. */
  hiddenText: boolean;
};

/** Not a PDF or Word file we can read, or one too large to read safely. Says nothing about the content. */
export class DocumentUnreadable extends Error {
  override name = 'DocumentUnreadable';
  /** Why, as a fixed code: `unsupported` is not PDF or Word, `too_large` a zip that inflates past the cap, else `corrupt`. */
  readonly reason: 'unsupported' | 'too_large' | 'corrupt';
  constructor(reason: DocumentUnreadable['reason'] = 'corrupt') {
    super(`Document unreadable: ${reason}`);
    this.reason = reason;
  }
}

// These caps bound an ordinary large file's cost; the CV check's cvThread.ts bounds a hostile one's time and memory.
const MAX_PAGES = 10;
// The column check grows with the square of the boxes; a real CV page has a few hundred.
const MAX_ITEMS_PER_PAGE = 2_000;
const MAX_UNZIPPED_BYTES = 5 * 1024 * 1024;
const MAX_TEXT_CHARACTERS = 100_000;

/** Text shorter than 4 pt is not meant to be read. */
const MIN_TEXT_POINTS = 4;
/** How far each colour channel may be from 255 and still pass for the white of the page. */
const NEAR_WHITE = 48;

type Item = { str: string; transform: number[]; width: number; height: number };

/** Runs on one baseline with no wide gap are one box, in the order the file draws them; a column gap starts another. */
function boxesOf(items: Item[], toPage: (x: number, y: number) => number[]): TextBox[] {
  const boxes: TextBox[] = [];
  let spaced = false;
  for (const item of items) {
    const text = item.str.trim();
    if (!text) {
      spaced = true;
      continue;
    }
    const [x = 0, y = 0] = toPage(item.transform[4] ?? 0, item.transform[5] ?? 0);
    const size = item.height || Math.hypot(item.transform[2] ?? 0, item.transform[3] ?? 0);
    const last = boxes.at(-1);
    const gap = last ? x - last.x1 : 0;
    if (last && Math.abs(y - last.y1) < size / 2 && gap > -size && gap < size) {
      last.text += (spaced || item.str.startsWith(' ') || gap > size / 5 ? ' ' : '') + text;
      last.x1 = x + item.width;
      last.y0 = Math.min(last.y0, y - size);
    } else boxes.push({ x0: x, x1: x + item.width, y0: y - size, y1: y, text });
    spaced = item.str.endsWith(' ');
  }
  return boxes;
}

const nearWhite = (hex: unknown) =>
  typeof hex === 'string' && [1, 3, 5].every((i) => 255 - parseInt(hex.slice(i, i + 2), 16) < NEAR_WHITE);

/** True when the page draws text in white, transparent or invisible, or paints white over text already drawn. */
// shortcut: text in the colour of a band behind it, or under an image or a coloured shape, is not noticed; compare each
// text run with what is painted around it if a CV hides text that way.
function drawsHiddenText(OPS: Record<string, number>, fnArray: number[], argsArray: unknown[]): boolean {
  const fills = new Set([OPS['fill'], OPS['eoFill'], OPS['fillStroke'], OPS['eoFillStroke']]);
  const saves = new Set([OPS['save'], OPS['paintFormXObjectBegin'], OPS['beginGroup']]);
  const restores = new Set([OPS['restore'], OPS['paintFormXObjectEnd'], OPS['endGroup']]);
  const shows = new Set([OPS['showText'], OPS['showSpacedText']]);
  let state = { white: false, faint: false, mode: 0 };
  const stack: (typeof state)[] = [];
  let drawn = false;
  for (const [i, fn] of fnArray.entries()) {
    const args = argsArray[i] as unknown[] | null;
    if (saves.has(fn)) stack.push(state);
    else if (restores.has(fn)) state = stack.pop() ?? state;
    else if (fn === OPS['setFillRGBColor']) state = { ...state, white: nearWhite(args?.[0]) };
    // A pattern or no colour at all: what it looks like is not known here, so it counts as unseen.
    else if (fn === OPS['setFillColorN'] || fn === OPS['setFillTransparent']) state = { ...state, white: true };
    else if (fn === OPS['setTextRenderingMode']) state = { ...state, mode: Number(args?.[0]) };
    else if (fn === OPS['setGState']) {
      const alpha = (args?.[0] as [string, unknown][] | undefined)?.find(([key]) => key === 'ca');
      if (alpha) state = { ...state, faint: Number(alpha[1]) < 0.5 };
    } else if (shows.has(fn)) {
      // The odd modes do not fill the glyphs: outlined, invisible or clipping only.
      if (state.white || state.faint || state.mode % 2 === 1) return true;
      drawn = true;
    } else if (drawn && fn === OPS['constructPath'] && state.white && fills.has(Number(args?.[0]))) return true;
  }
  return false;
}

async function readPdf(bytes: Uint8Array): Promise<DocumentExtraction> {
  const { OPS } = await getResolvedPDFJS();
  const paint = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  // verbosity 0: pdf.js warnings can name what is inside the file.
  const pdf = await getDocumentProxy(bytes, { verbosity: 0, maxImageSize: 4096 * 4096 });
  try {
    const pages: PageLayout[] = [];
    let truncated = pdf.numPages > MAX_PAGES;
    let hiddenText = false;
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n += 1) {
      const page = await pdf.getPage(n);
      const view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = content.items.filter((item) => 'str' in item);
      truncated ||= items.length > MAX_ITEMS_PER_PAGE;
      const { fnArray, argsArray } = await page.getOperatorList();
      const { width, height } = view;
      const boxes = boxesOf(items.slice(0, MAX_ITEMS_PER_PAGE), (x, y) => view.convertToViewportPoint(x, y));
      hiddenText ||=
        drawsHiddenText(OPS, fnArray, argsArray) ||
        items.some(
          ({ str, height: size, transform: [, b, c] }) => str.trim() && (size < MIN_TEXT_POINTS || b !== 0 || c !== 0),
        );
      pages.push({
        width,
        height,
        boxes,
        images: fnArray.filter((fn) => paint.has(fn)).length,
        columns: hasColumns({ width, height, boxes }),
      });
    }
    return {
      kind: 'pdf',
      text: pages.map((page) => page.boxes.map((box) => box.text).join('\n')).join('\n\n'),
      pages,
      pageCount: pdf.numPages,
      truncated,
      images: pages.reduce((sum, page) => sum + page.images, 0),
      columns: 1,
      tables: 0,
      textBoxText: '',
      marginText: '',
      hiddenText,
    };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

type Node = Record<string, unknown>;

const xml = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  parseTagValue: false,
  trimValues: false,
  maxNestedTags: 500,
});

type Found = { tables: number; images: number; columns: number; textBoxText: string; hiddenText: boolean };

/** A Word XML tree as plain text, one line a paragraph and a table row's cells joined by " | ". */
function textOf(nodes: Node[], found: Found): string {
  let out = '';
  for (const node of nodes) {
    const tag = Object.keys(node).find((key) => key !== ':@') ?? '';
    const children = Array.isArray(node[tag]) ? (node[tag] as Node[]) : [];
    // Fallback repeats what Choice already holds; tabs are stop definitions, not text; deleted and field code text.
    if (['mc:Fallback', 'w:tabs', 'w:instrText', 'w:delText'].includes(tag)) continue;
    // Only w:t holds text; anything else between elements is the XML's own.
    if (tag === 'w:t') out += children.map((c) => (typeof c['#text'] === 'string' ? c['#text'] : '')).join('');
    else if (tag === 'w:tab') out += '\t';
    else if (tag === 'w:br' || tag === 'w:cr') out += '\n';
    else if (tag === 'w:txbxContent') found.textBoxText += textOf(children, found);
    else if (tag === 'w:tr') {
      const cells = children.filter((c) => 'w:tc' in c).map((c) => textOf([c], found).trim());
      out += `${cells.filter(Boolean).join(' | ')}\n`;
    } else {
      if (tag === 'w:tbl') found.tables += 1;
      // As drawsHiddenText, from the run's own properties. shortcut: a style that hides text (w:rStyle) is not followed.
      const value = (node[':@'] as Record<string, string> | undefined)?.['@_w:val'] ?? '';
      if (
        tag === 'w:vanish' ||
        (tag === 'w:color' && nearWhite(`#${value}`)) ||
        (tag === 'w:sz' && Number(value) < 2 * MIN_TEXT_POINTS)
      )
        found.hiddenText = true;
      if (tag === 'pic:pic' || tag === 'v:imagedata') found.images += 1;
      if (tag === 'w:cols') {
        const attributes = node[':@'] as Record<string, string> | undefined;
        found.columns = Math.max(found.columns, Number(attributes?.['@_w:num'] ?? 1) || 1);
      }
      out += textOf(children, found);
      if (tag === 'w:p') out += '\n';
    }
  }
  return out;
}

const DOCX_PARTS = /^word\/(document|header\d*|footer\d*)\.xml$/;

function readDocx(bytes: Uint8Array): DocumentExtraction {
  let unzipped = 0;
  // A part is inflated into a buffer of its declared size, so the sum bounds what a zip bomb can take.
  const files = unzipSync(bytes, {
    filter: (file) => {
      if (!DOCX_PARTS.test(file.name)) return false;
      unzipped += file.originalSize;
      if (unzipped > MAX_UNZIPPED_BYTES) throw new DocumentUnreadable('too_large');
      return true;
    },
  });
  if (!files['word/document.xml']) throw new DocumentUnreadable();
  const found: Found = { tables: 0, images: 0, columns: 1, textBoxText: '', hiddenText: false };
  const read = (name: string) => {
    const source = strFromU8(files[name] ?? new Uint8Array());
    // Word writes no DTD; one could define entities that expand without end.
    if (source.includes('<!DOCTYPE')) throw new DocumentUnreadable();
    return textOf(xml.parse(source) as Node[], found);
  };
  const text = read('word/document.xml');
  const body = { ...found };
  const marginText = Object.keys(files)
    .filter((name) => name !== 'word/document.xml')
    .map(read)
    .join('\n')
    .trim();
  return {
    kind: 'docx',
    text: text.replace(/\n{2,}/g, '\n').trim(),
    pages: [],
    pageCount: null,
    truncated: false,
    images: found.images,
    columns: body.columns,
    tables: body.tables,
    textBoxText: body.textBoxText,
    marginText,
    hiddenText: found.hiddenText,
  };
}

/** No check reads more text than any document holds; what is cut warns as truncated. */
function bounded(doc: DocumentExtraction): DocumentExtraction {
  const cut = (text: string) => text.slice(0, MAX_TEXT_CHARACTERS);
  return {
    ...doc,
    text: cut(doc.text),
    textBoxText: cut(doc.textBoxText),
    marginText: cut(doc.marginText),
    truncated: doc.truncated || doc.text.length > MAX_TEXT_CHARACTERS,
  };
}

/** The kind comes from the file's first bytes, never from a name or a type the browser sends. */
export async function readDocument(bytes: Uint8Array): Promise<DocumentExtraction> {
  const head = strFromU8(bytes.subarray(0, 1024), true);
  try {
    if (head.includes('%PDF-')) return bounded(await readPdf(bytes));
    if (head.startsWith('PK\x03\x04')) return bounded(readDocx(bytes));
  } catch (error) {
    // A parser's message can quote the file: nothing of it leaves here, only our own fixed reason.
    if (error instanceof DocumentUnreadable && error.reason === 'too_large') throw error;
    throw new DocumentUnreadable();
  }
  throw new DocumentUnreadable('unsupported');
}
