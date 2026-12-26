// The free read of a CV as the layout Document Intelligence would give (AIV-P1-753): the same offsets, lines and inches,
// so the claims, notes and links read either one alike. It holds no styles: a file with text to hide is never read here.
import { readSureDocument } from '@credalent/documents';
import type { CvLayout } from '../domain/cv.ts';

const POINTS_PER_INCH = 72;

/** Null when the reader is not sure of the file. A Word file has no pages: its claims are cited without one. */
export async function readLocally(data: Uint8Array): Promise<CvLayout | null> {
  const doc = await readSureDocument(data);
  if (!doc) return null;
  if (doc.kind === 'docx') return { content: doc.text, pages: [], styles: [] };
  let content = '';
  const pages = doc.pages.map((page, i) => {
    const start = content.length;
    const lines = page.boxes.map(({ text, ...box }) => {
      const span = { offset: content.length, length: text.length };
      content += `${text}\n`;
      const [x0, y0, x1, y1] = [box.x0, box.y0, box.x1, box.y1].map((v) => v / POINTS_PER_INCH) as [
        number,
        number,
        number,
        number,
      ];
      return { content: text, polygon: [x0, y0, x1, y0, x1, y1, x0, y1], spans: [span] };
    });
    return { pageNumber: i + 1, unit: 'inch', spans: [{ offset: start, length: content.length - start }], lines };
  });
  return { content, pages, styles: [] };
}
