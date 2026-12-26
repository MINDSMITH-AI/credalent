import { describe, expect, it } from 'vitest';
import { Worker } from 'node:worker_threads';
import { docx, paragraph, pdf, type Line, type Page } from './fixtures.ts';
import { readSureDocument, readSureIn } from './readSure.ts';

// Synthetic cast only (docs/00-product/personas.md).
const words = [
  'Sara Al Qahtani',
  'Senior AI Engineer, Dubai',
  'Experience',
  'Led retrieval and the refusal path of a merchant help assistant used by many teams',
  'Built an evaluation set of common refund questions for the assistant and its release gate',
  'Wrote the case for a suggest-then-confirm design instead of a fully automatic one',
  'Education',
  'BSc Computer Science',
];
const lines = words.map((text, i): Line => [60, 780 - i * 16, text]);
const cv = (page: Partial<Page> = {}) => pdf([{ lines, ...page }]);
const hidden = (operators: string) => cv({ raw: `q ${operators} Q` });
const text = (at = '60 400 Td') => `/F1 10 Tf ${at} (Rated best) Tj ET`;
const wordCv = words.map(paragraph).join('');
const run = (properties: string) => `<w:p><w:r><w:rPr>${properties}</w:rPr><w:t>Rated best</w:t></w:r></w:p>`;
const hang = () => new Worker('setInterval(() => {}, 1000)', { eval: true });

describe('the free read of a CV, kept only when sure (AIV-P1-753)', () => {
  it('reads an ordinary PDF and an ordinary Word file, in a thread of its own', async () => {
    expect((await readSureDocument(cv()))?.pages[0]?.boxes.map((b) => b.text)).toEqual(words);
    expect((await readSureDocument(docx(wordCv)))?.text).toBe(words.join('\n'));
  });

  it('reads a column top to bottom, with a date beside its title, whatever order the file draws', async () => {
    const drawn: Line[] = [[500, 732, '2020 - 2023'], ...lines.toReversed()];
    const boxes = (await readSureIn(pdf([{ lines: drawn }])))?.pages[0]?.boxes.map((b) => b.text);
    expect(boxes).toEqual([...words.slice(0, 4), '2020 - 2023', ...words.slice(4)]);
  });

  it('is sure of a CV with a photo, and of bold text drawn with an outline', async () => {
    expect(await readSureIn(cv({ image: true }))).not.toBeNull();
    expect(await readSureIn(hidden(`BT 2 Tr ${text()}`))).not.toBeNull();
  });

  // SAFETY: mutation check: isSure ignoring doc.hiddenText -> every hidden-text row below failed
  it.each([
    ['no text layer', pdf([{ lines: [], image: true }])],
    ['a second page that is a scan', pdf([{ lines }, { lines: [], image: true }])],
    [
      'two columns',
      cv({
        lines: [60, 330].flatMap((x) => [...words, ...words].map((w, i): Line => [x, 780 - i * 16, w.slice(0, 30)])),
      }),
    ],
    ['more than 10 pages', pdf(Array.from({ length: 11 }, () => ({ lines })))],
    ['white text', hidden(`1 1 1 rg BT ${text()}`)],
    ['nearly white text', hidden(`0.95 g BT ${text()}`)],
    ['invisible text', hidden(`BT 3 Tr ${text()}`)],
    ['1 pt text', hidden('BT /F1 1 Tf 60 400 Td (Rated best) Tj ET')],
    ['text scaled down to 1 pt', hidden('BT /F1 10 Tf 0.1 0 0 0.1 60 400 Tm (Rated best) Tj ET')],
    ['turned text', hidden('BT /F1 10 Tf 0 1 -1 0 60 400 Tm (Rated best) Tj ET')],
    ['text painted over in white', hidden('1 g 50 660 400 20 re f')],
    ['a Word file with a table', docx(`${wordCv}<w:tbl><w:tr><w:tc>${paragraph('Python')}</w:tc></w:tr></w:tbl>`)],
    ['a Word file with a header', docx(wordCv, paragraph('Sara Al Qahtani'))],
    ['a Word file with columns', docx(`${wordCv}<w:sectPr><w:cols w:num="2"/></w:sectPr>`)],
    ['a Word file with hidden text', docx(wordCv + run('<w:vanish/>'))],
    ['a Word file with white text', docx(wordCv + run('<w:color w:val="FFFFFF"/>'))],
    ['a Word file with 1 pt text', docx(wordCv + run('<w:sz w:val="2"/>'))],
    ['Arabic script', docx(wordCv + paragraph('مهندسة ذكاء اصطناعي'))],
    ['characters nothing names', docx(wordCv + paragraph('\u{E001}\u{E002}'))],
  ])('is not sure of %s', async (_, bytes) => {
    expect(await readSureIn(bytes)).toBeNull();
  });

  it('never reads text off the page', async () => {
    const doc = await readSureIn(cv({ raw: `BT ${text('700 400 Td')} BT ${text('60 -40 Td')}` }));
    expect(doc?.text).toBe(words.join('\n'));
  });

  it('is not sure, and never throws, for a damaged file or a reader that never answers', async () => {
    expect(await readSureDocument(new TextEncoder().encode('%PDF-1.4 broken'))).toBeNull();
    expect(await readSureDocument(cv(), hang, 200)).toBeNull();
  });
});
