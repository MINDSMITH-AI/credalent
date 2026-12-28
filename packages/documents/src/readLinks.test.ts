import { Worker } from 'node:worker_threads';
import { describe, expect, it } from 'vitest';
import { docx, pdf } from './fixtures.ts';
import { readDocumentLinks } from './readLinks.ts';

// Synthetic files only: the cast of docs/00-product/personas.md.
const REPO = 'https://github.com/fatima-example/payments-api';

const link = (id: string, props: string, text: string) =>
  `<w:p><w:hyperlink r:id="${id}"><w:r><w:rPr>${props}</w:rPr><w:t>${text}</w:t></w:r></w:hyperlink></w:p>`;

const hang = () => new Worker('for (;;);', { eval: true });
const hog = () =>
  new Worker('const a = []; while (a.length < 10) a.push(new Uint8Array(64 << 20).fill(1)); for (;;);', { eval: true });
const crash = () => new Worker('process.exit(1)', { eval: true });

describe('readDocumentLinks', () => {
  it('reads PDF link annotations in page order with their boxes, and marks an empty or off-page box hidden', async () => {
    const links = await readDocumentLinks(
      pdf([
        {
          lines: [[50, 780, 'GitHub']],
          links: [
            [50, 778, 90, 792, REPO],
            [10, 10, 10, 10, 'https://a.credalent.example/x'],
          ],
        },
        { lines: [[50, 780, 'Portfolio']], links: [[900, 900, 950, 950, 'https://b.credalent.example/y']] },
      ]),
    );
    expect(links?.map((l) => [l.url, l.page, l.hidden])).toEqual([
      [REPO, 1, false],
      ['https://a.credalent.example/x', 1, true],
      ['https://b.credalent.example/y', 2, true],
    ]);
    // 842 pt page: a box at y 778..792 from the bottom is 50..64 from the top.
    expect(links?.[0]?.box).toEqual({ x0: 50, y0: 50, x1: 90, y1: 64 });
  });

  it('reads DOCX hyperlink relationships with their words, and marks vanished, white or tiny text hidden', async () => {
    const links = await readDocumentLinks(
      docx(
        link('rId1', '', 'Portfolio') +
          link('rId2', '<w:vanish/>', 'x') +
          link('rId3', '<w:color w:val="FFFFFF"/>', 'y') +
          link('rId4', '<w:sz w:val="2"/>', 'z'),
        undefined,
        [
          ['rId1', REPO],
          ['rId2', 'https://a.credalent.example'],
          ['rId3', 'https://b.credalent.example'],
          ['rId4', 'https://c.credalent.example'],
          ['rId9', 'https://unused.credalent.example'],
        ],
      ),
    );
    expect(links?.map((l) => [l.url, l.text, l.hidden])).toEqual([
      [REPO, 'Portfolio', false],
      ['https://a.credalent.example', 'x', true],
      ['https://b.credalent.example', 'y', true],
      ['https://c.credalent.example', 'z', true],
    ]);
  });

  it('a file with no links, or of a kind that holds none, has none', async () => {
    expect(await readDocumentLinks(pdf([{ lines: [[50, 780, 'Plain']] }]))).toEqual([]);
    expect(
      await readDocumentLinks(docx('<w:p><w:r><w:t>Plain</w:t></w:r></w:p>', undefined, [['rId1', REPO]])),
    ).toEqual([]);
    expect(await readDocumentLinks(new Uint8Array([0xff, 0xd8, 0xff]))).toEqual([]);
  });

  // SAFETY: mutation check: readDocumentLinks answered [] on a failure -> every row here failed (a failed read passed for none)
  it.each([
    ['a damaged PDF', () => readDocumentLinks(new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Annots [ broken'))],
    ['a damaged Word file', () => readDocumentLinks(new TextEncoder().encode('PK\x03\x04 broken'))],
    ['a worker that never answers, within the timeout', () => readDocumentLinks(new Uint8Array(), hang, 200)],
    ['a worker that fills memory outside the heap', () => readDocumentLinks(new Uint8Array(), hog, 5_000)],
    ['a worker that crashes', () => readDocumentLinks(new Uint8Array(), crash, 5_000)],
  ])('says the read failed, without throwing, for %s', async (_what, read) => {
    expect(await read()).toBeNull();
  });
});
