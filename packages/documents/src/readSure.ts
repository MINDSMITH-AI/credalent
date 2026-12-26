// The free read of a CV, kept only when nothing about the file casts doubt on it (AIV-P1-753). Anything else goes to a
// paid reader, so every rule here errs towards "not sure": a wrong read would put wrong words in someone's evidence.
import { Worker } from 'node:worker_threads';
import { readDocument, type DocumentExtraction, type TextBox } from './readDocument.ts';
import { inThread, THREAD_MAX_HEAP_MB, THREAD_TIMEOUT_MS } from './thread.ts';

/** A CV holds more; less is a scan with a stray line of text. */
const MIN_TEXT = 200;
/** Glyphs with no known character: replaced, private use, or a control character. */
const GARBLED = /\(cid:\d+\)|\u{FFFD}|[\u{E000}-\u{F8FF}]|(?![\t\n])\p{Cc}/u;
// shortcut: right-to-left text is not trusted, its order in a PDF is the file's own; read it here once Arabic CVs prove it.
const RIGHT_TO_LEFT = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;

const visible = (text: string) => text.replace(/\s/g, '').length;

export function isSure(doc: DocumentExtraction): boolean {
  if (doc.truncated || doc.hiddenText || GARBLED.test(doc.text) || RIGHT_TO_LEFT.test(doc.text)) return false;
  if (visible(doc.text) < MIN_TEXT) return false;
  if (doc.kind === 'docx') return doc.columns === 1 && !doc.tables && !doc.textBoxText && !doc.marginText;
  return doc.pages.every(
    (page) => !page.columns && !(page.images && visible(page.boxes.map((b) => b.text).join('')) < MIN_TEXT),
  );
}

/** One column reads top to bottom, then left to right, whatever order the file draws it in. */
export function inReadingOrder(boxes: readonly TextBox[]): TextBox[] {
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

/**
 * The file's own text and layout, or null when a better reader must read it. Never throws: a bad file, a timeout, too
 * much memory or a crash is null too. `start` and `timeoutMs` are for the tests.
 */
export async function readSureDocument(
  bytes: Uint8Array,
  start: (bytes: Uint8Array) => Worker = (data) =>
    new Worker(new URL('./sureWorker.ts', import.meta.url), {
      workerData: { bytes: data },
      resourceLimits: { maxOldGenerationSizeMb: THREAD_MAX_HEAP_MB },
    }),
  timeoutMs = THREAD_TIMEOUT_MS,
): Promise<DocumentExtraction | null> {
  try {
    return await inThread<DocumentExtraction>(start(bytes), timeoutMs);
  } catch {
    return null;
  }
}
