// The links behind a CV's words (AIV-P1-704): PDF /URI link annotations and DOCX hyperlink relationships. Reads only
// where each link points and where it sits; whether it may be followed is the caller's guarded logic. A file that
// cannot be read yields no links (the text parse stands alone); no error carries the file's content.
import { XMLParser } from 'fast-xml-parser';
import { strFromU8, unzipSync } from 'fflate';
import { getDocumentProxy } from 'unpdf';

/** Box in points from the page's top left. */
export type LinkBox = { x0: number; y0: number; x1: number; y1: number };

export type DocumentLink = {
  url: string;
  /** PDF: the page and the link's box; DOCX: both null (no layout). */
  page: number | null;
  box: LinkBox | null;
  /** DOCX: the linked words. */
  text: string | null;
  /** An empty or off-page annotation box, or linked text a reader cannot see (hidden, white, under 4 pt). */
  hidden: boolean;
};

// Bounds on a hostile file, as for readDocument.
const MAX_PAGES = 10;
const MAX_LINKS = 200;
const MAX_UNZIPPED_BYTES = 5 * 1024 * 1024;
/** Half-points: text under 4 pt is not meant to be read (as `hiddenText` in the evidence module). */
const MIN_HALF_POINTS = 8;

async function pdfLinks(bytes: Uint8Array): Promise<DocumentLink[]> {
  const pdf = await getDocumentProxy(bytes, { verbosity: 0 });
  try {
    const links: DocumentLink[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n += 1) {
      const page = await pdf.getPage(n);
      const view = page.getViewport({ scale: 1 });
      for (const a of await page.getAnnotations()) {
        const url: unknown = a.url ?? a.unsafeUrl;
        if (a.subtype !== 'Link' || typeof url !== 'string' || !Array.isArray(a.rect)) continue;
        const [rx0 = 0, ry0 = 0, rx1 = 0, ry1 = 0] = a.rect as number[];
        const [ax = 0, ay = 0] = view.convertToViewportPoint(rx0, ry0);
        const [bx = 0, by = 0] = view.convertToViewportPoint(rx1, ry1);
        const box = { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) };
        const empty = box.x1 - box.x0 <= 0 || box.y1 - box.y0 <= 0;
        const off = box.x1 <= 0 || box.y1 <= 0 || box.x0 >= view.width || box.y0 >= view.height;
        links.push({ url, page: n, box, text: null, hidden: empty || off });
      }
    }
    return links;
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
const tagOf = (node: Node) => Object.keys(node).find((key) => key !== ':@') ?? '';
const kids = (node: Node): Node[] => (Array.isArray(node[tagOf(node)]) ? (node[tagOf(node)] as Node[]) : []);
const attr = (node: Node, name: string) => (node[':@'] as Record<string, string> | undefined)?.[`@_${name}`];

/** Every descendant of `nodes`, in document order. */
const descend = (nodes: Node[]): Node[] => nodes.flatMap((node) => [node, ...descend(kids(node))]);

const parse = (data: Uint8Array | undefined): Node[] => {
  const source = strFromU8(data ?? new Uint8Array());
  // Word writes no DTD; one could define entities that expand without end.
  if (source.includes('<!DOCTYPE')) throw new Error('doctype');
  return xml.parse(source) as Node[];
};

function docxLinks(bytes: Uint8Array): DocumentLink[] {
  let unzipped = 0;
  const files = unzipSync(bytes, {
    filter: (file) => {
      if (file.name !== 'word/document.xml' && file.name !== 'word/_rels/document.xml.rels') return false;
      unzipped += file.originalSize;
      if (unzipped > MAX_UNZIPPED_BYTES) throw new Error('too_large');
      return true;
    },
  });
  const targets = new Map(
    descend(parse(files['word/_rels/document.xml.rels']))
      .filter((n) => tagOf(n) === 'Relationship' && attr(n, 'TargetMode') === 'External')
      .map((n) => [attr(n, 'Id') ?? '', attr(n, 'Target') ?? ''] as const),
  );
  // A relationship no w:hyperlink uses is not a link on the page, so only anchored ones are read.
  return descend(parse(files['word/document.xml']))
    .filter((n) => tagOf(n) === 'w:hyperlink' && targets.has(attr(n, 'r:id') ?? ''))
    .map((n): DocumentLink => {
      const inside = descend(kids(n));
      const text = inside
        .filter((c) => tagOf(c) === 'w:t')
        .map((c) =>
          kids(c)
            .map((t) => (typeof t['#text'] === 'string' ? t['#text'] : ''))
            .join(''),
        )
        .join('');
      const hidden = inside.some(
        (c) =>
          tagOf(c) === 'w:vanish' ||
          (tagOf(c) === 'w:color' && /^f{6}$/i.test(attr(c, 'w:val') ?? '')) ||
          (tagOf(c) === 'w:sz' && Number(attr(c, 'w:val')) < MIN_HALF_POINTS),
      );
      return { url: targets.get(attr(n, 'r:id') ?? '') ?? '', page: null, box: null, text, hidden };
    });
}

/** The file's links, in page (or document) order; none when the file cannot be read. */
export async function readDocumentLinks(bytes: Uint8Array): Promise<DocumentLink[]> {
  try {
    const head = strFromU8(bytes.subarray(0, 1024), true);
    if (head.includes('%PDF-')) return (await pdfLinks(bytes)).slice(0, MAX_LINKS);
    if (head.startsWith('PK\x03\x04')) return docxLinks(bytes).slice(0, MAX_LINKS);
  } catch {
    // A parser's message can quote the file: nothing of it leaves here.
  }
  return [];
}
