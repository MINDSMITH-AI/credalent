// The free read of a CV, kept only when nothing about the file casts doubt on it (AIV-P1-753). Anything else goes to a
// paid reader, so every rule here errs towards "not sure": a wrong read would put wrong words in someone's evidence.
import { Worker } from 'node:worker_threads';
import { ANY_COLUMN, hasColumns } from './columns.ts';
import { MAX_TEXT_CHARACTERS, readDocument, type DocumentExtraction, type TextBox } from './readDocument.ts';
import { inThread, THREAD_MAX_HEAP_MB, THREAD_TIMEOUT_MS } from './thread.ts';

/** A CV holds more; less is a scan with a stray line of text. */
const MIN_TEXT = 200;
/** Glyphs with no known character: replaced, private use, or a control character. */
const GARBLED = /\(cid:\d+\)|\u{FFFD}|[\u{E000}-\u{F8FF}]|(?![\t\n])\p{Cc}/u;
// shortcut: right-to-left text is not trusted, its order in a PDF is the file's own; read it here once Arabic CVs prove it.
const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;

/** Common words of English prose: a font with no character map reads as letters, but not as these. */
// shortcut: a CV in another language, or in capitals, goes to the paid reader.
const ENGLISH = /\b(?:a|and|by|for|from|in|of|on|the|to|with)\b/g;
const MIN_ENGLISH = 3;

const visible = (text: string) => text.replace(/\s/g, '').length;
/** Not a bullet or a list number, which stand apart from their text without being a column. */
const isWords = (box: TextBox) => /[\p{L}\p{N}]{2}/u.test(box.text);

function isSure(doc: DocumentExtraction): boolean {
  if (doc.truncated || doc.doubt || GARBLED.test(doc.text) || RIGHT_TO_LEFT.test(doc.text)) return false;
  if (visible(doc.text) < MIN_TEXT || (doc.text.match(ENGLISH)?.length ?? 0) < MIN_ENGLISH) return false;
  if (doc.kind === 'docx') return doc.columns === 1 && !doc.tables && !doc.textBoxText && !doc.marginText;
  return doc.pages.every((page) => {
    const text = visible(page.boxes.map((b) => b.text).join(''));
    // A last page may hold a line or two, but not nothing, nor an image with a line of text.
    return (
      text > 0 &&
      !(page.images && text < MIN_TEXT) &&
      !hasColumns({ ...page, boxes: page.boxes.filter(isWords) }, ANY_COLUMN)
    );
  });
}

/** One column reads top to bottom, then left to right, whatever order the file draws it in. */
function inReadingOrder(boxes: readonly TextBox[]): TextBox[] {
  const rows: TextBox[][] = [];
  for (const box of boxes.toSorted((a, b) => a.y1 - b.y1)) {
    const first = rows.at(-1)?.[0];
    if (first && box.y1 - first.y1 < (box.y1 - box.y0) / 2) rows.at(-1)?.push(box);
    else rows.push([box]);
  }
  return rows.flatMap((row) => row.toSorted((a, b) => a.x0 - b.x0));
}

/** Runs in the reader's worker thread: null when not sure. */
export async function readSureIn(bytes: Uint8Array): Promise<DocumentExtraction | null> {
  const doc = await readDocument(bytes);
  if (!isSure(doc)) return null;
  return { ...doc, pages: doc.pages.map((page) => ({ ...page, boxes: inReadingOrder(page.boxes) })) };
}

const reader = (bytes: Uint8Array, sure: boolean) =>
  new Worker(new URL('./sureWorker.ts', import.meta.url), {
    workerData: { bytes, sure },
    resourceLimits: { maxOldGenerationSizeMb: THREAD_MAX_HEAP_MB },
  });

/** A file's words: its body, its text boxes, and its headers and footers. */
export type WholeText = { body: string; boxes: string; margin: string };

/**
 * Every word of an untrusted file (AIV-P1-782), however its layout reads: for finding something in it, never for
 * evidence. Null when it cannot be read whole: not a PDF or Word file, too long, or past the thread's limits.
 */
export async function readWholeText(bytes: Uint8Array, timeoutMs = THREAD_TIMEOUT_MS): Promise<WholeText | null> {
  try {
    const doc = await inThread<DocumentExtraction>(reader(bytes, false), timeoutMs);
    const whole = { body: doc.text, boxes: doc.textBoxText, margin: doc.marginText };
    // `truncated` is about the body: the other two are cut at the same length without a word.
    return doc.truncated || Object.values(whole).some((part) => part.length >= MAX_TEXT_CHARACTERS) ? null : whole;
  } catch {
    return null;
  }
}

/**
 * The file's own text and layout, or null when a better reader must read it. Never throws: a bad file, a timeout, too
 * much memory or a crash is null too. `start` and `timeoutMs` are for the tests.
 */
export async function readSureDocument(
  bytes: Uint8Array,
  start: (bytes: Uint8Array) => Worker = (data) => reader(data, true),
  timeoutMs = THREAD_TIMEOUT_MS,
): Promise<DocumentExtraction | null> {
  try {
    return await inThread<DocumentExtraction>(start(bytes), timeoutMs);
  } catch {
    return null;
  }
}
