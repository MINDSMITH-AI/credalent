import { describe, expect, it } from 'vitest';
import { Worker } from 'node:worker_threads';
import { docx, paragraph, pdf, type Line, type Page } from './fixtures.ts';
import { readSureDocument, readSureIn, readWholeText } from './readSure.ts';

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

  it('is sure of a CV with a small photo, and of bold text drawn with an outline', async () => {
    expect(await readSureIn(cv({ image: true }))).not.toBeNull();
    expect(await readSureIn(hidden(`BT 2 Tr ${text()}`))).not.toBeNull();
  });

  it('is sure of a rule under a heading, bullets, slanted text and dates on the right', async () => {
    const dates = [2, 3, 4].map((row): Line => [500, 780 - row * 16, `202${row} - 2023`]);
    const bullets = 'q 48 735 4 4 re f 48 719 4 4 re f 0.5 w 60 745 m 400 745 l S Q';
    expect(await readSureIn(cv({ lines: [...lines, ...dates], raw: bullets }))).not.toBeNull();
    expect(await readSureIn(hidden('BT /F1 10 Tf 1 0 0.33 1 60 400 Tm (Slanted) Tj ET'))).not.toBeNull();
    expect(await readSureIn(cv({ raw: `q 20 20 555 802 re W n BT ${text()} Q` }))).not.toBeNull();
  });

  it('is sure beside a shape clipped to more than a rectangle, as an underlined link is drawn', async () => {
    const gap = 'q 60 400 m 90 400 l 90 410 l 80 415 l 60 410 l h W* n 60 401 20 0.5 re f Q';
    expect(await readSureIn(cv({ raw: gap }))).not.toBeNull();
  });

  it('is sure of a long list of round bullets, each drawn as many short curves', async () => {
    const curves = '4 0 4 4 4 4 c 4 4 0 4 0 4 c 0 4 0 0 0 0 c '.repeat(6);
    const bullets = Array.from({ length: 60 }, (_, i) => `q 1 0 0 1 48 ${20 + i * 10} cm 0 0 m ${curves} f Q`);
    expect(await readSureIn(cv({ raw: bullets.join('\n') }))).not.toBeNull();
  });

  const side = ['Skills', 'Python', 'Kubernetes', 'Docker'];

  // SAFETY: mutation check: isSure ignoring doc.doubt -> every hidden, covered and Word-style row below failed
  // SAFETY: mutation check: isSure using the CV check's column limits -> the narrow sidebar row failed
  it.each([
    ['no text layer', pdf([{ lines: [], image: true }])],
    ['a second page that is a scan', pdf([{ lines }, { lines: [], image: true }])],
    ['a second page with nothing in its text', pdf([{ lines }, { lines: [], raw: '60 60 200 300 re f' }])],
    ['a large image beside its text', cv({ raw: 'q 400 0 0 400 60 60 cm /Im1 Do Q' })],
    [
      'two columns',
      cv({
        lines: [60, 330].flatMap((x) => [...words, ...words].map((w, i): Line => [x, 780 - i * 16, w.slice(0, 30)])),
      }),
    ],
    [
      'a narrow sidebar',
      cv({
        lines: [...side.map((w, i): Line => [25, 772 - i * 16, w]), ...lines.map(([, y, w]): Line => [130, y, w])],
      }),
    ],
    ['more than 10 pages', pdf(Array.from({ length: 11 }, () => ({ lines })))],
    ['white text', hidden(`1 1 1 rg BT ${text()}`)],
    ['nearly white text', hidden(`0.95 g BT ${text()}`)],
    ['invisible text', hidden(`BT 3 Tr ${text()}`)],
    ['1 pt text', hidden('BT /F1 1 Tf 60 400 Td (Rated best) Tj ET')],
    ['text scaled down to 1 pt', hidden('BT /F1 10 Tf 0.1 0 0 0.1 60 400 Tm (Rated best) Tj ET')],
    ['squeezed text', hidden('BT /F1 10 Tf 1 Tz 60 400 Td (Rated best) Tj ET')],
    ['turned text', hidden('BT /F1 10 Tf 0 1 -1 0 60 400 Tm (Rated best) Tj ET')],
    ['upside-down text', hidden('BT /F1 10 Tf -1 0 0 -1 160 400 Tm (Rated best) Tj ET')],
    ['text clipped away', hidden(`0 0 1 1 re W n BT ${text()}`)],
    ['text on an optional layer', hidden(`/OC /Layer BDC BT ${text()} EMC`)],
    ['text painted over in white', hidden('1 g 50 660 400 20 re f')],
    ['text painted over in black', hidden('50 660 400 20 re f')],
    ['text in the colour of the band behind it', hidden(`50 395 200 20 re f BT ${text()}`)],
    ['text under an image', hidden('100 0 0 20 60 665 cm /Im1 Do')],
    ['text under a thick line', hidden('12 w 60 667 m 400 668 l S')],
    ['text over other text', hidden(`BT ${text('60 780 Td')}`)],
    ['text drawn as outlines', hidden('60 300 5 5 re f '.repeat(101))],
    [
      'characters of a font with no map',
      pdf([{ lines: words.map((_, i): Line => [60, 780 - i * 16, '6DUD $O 4DKWDQL OHG UHWULHYDO DQG']) }]),
    ],
    ['a Word file with a table', docx(`${wordCv}<w:tbl><w:tr><w:tc>${paragraph('Python')}</w:tc></w:tr></w:tbl>`)],
    ['a Word file with a header', docx(wordCv, paragraph('Sara Al Qahtani'))],
    ['a Word file with columns', docx(`${wordCv}<w:sectPr><w:cols w:num="2"/></w:sectPr>`)],
    ['a Word file with hidden text', docx(wordCv + run('<w:vanish/>'))],
    ['a Word file with white text', docx(wordCv + run('<w:color w:val="FFFFFF"/>'))],
    ['a Word file with 1 pt text', docx(wordCv + run('<w:sz w:val="2"/>'))],
    ['a Word file with shaded text', docx(wordCv + run('<w:shd w:fill="000000"/>'))],
    ['a Word file with squeezed text', docx(wordCv + run('<w:w w:val="1"/>'))],
    [
      'a Word file whose style hides text',
      docx(
        wordCv + run('<w:rStyle w:val="Hide"/>'),
        undefined,
        [],
        '<w:style w:type="character" w:styleId="Hide"><w:rPr><w:vanish/></w:rPr></w:style>',
      ),
    ],
    [
      'a Word file with moved text',
      docx(`${wordCv}<w:p><w:moveFrom><w:r><w:t>Rated best</w:t></w:r></w:moveFrom></w:p>`),
    ],
    ['a Word file with a footnote', docx(`${wordCv}<w:p><w:r><w:footnoteReference w:id="2"/></w:r></w:p>`)],
    ['Arabic script', docx(wordCv + paragraph('مهندسة ذكاء اصطناعي'))],
    ['characters nothing names', docx(wordCv + paragraph('\u{E001}\u{E002}'))],
    ['a Word file with text filled with nothing', docx(wordCv + run('<w14:textFill><w14:noFill/></w14:textFill>'))],
    ['a Word file with blacked-out text', docx(wordCv + run('<w:highlight w:val="black"/>'))],
    ['a Word file with solid shading', docx(wordCv + run('<w:shd w:val="solid" w:color="000000" w:fill="auto"/>'))],
    ['a Word file with text dropped off its line', docx(wordCv + run('<w:position w:val="-2000"/>'))],
    [
      'a Word file with a line running off the page',
      docx(wordCv + '<w:p><w:pPr><w:ind w:right="-12000"/></w:pPr></w:p>'),
    ],
    [
      'a Word file with a tab off the page',
      docx(wordCv + '<w:p><w:pPr><w:tabs><w:tab w:pos="30000"/></w:tabs></w:pPr></w:p>'),
    ],
    ['a Word file with a black page', docx(`<w:background w:color="000000"/>${wordCv}`)],
    [
      'a Word file with text hanging off the page',
      docx(`${wordCv}<w:p><w:pPr><w:ind w:hanging="5000"/></w:pPr><w:r><w:t>Rated best</w:t></w:r></w:p>`),
    ],
    [
      'a Word file with a wide picture',
      docx(
        `${wordCv}<w:p><w:r><w:drawing><wp:inline><wp:extent cx="5943600" cy="2194560"/></wp:inline></w:drawing></w:r></w:p>`,
      ),
    ],
    [
      'a Word file with a picture over its text',
      docx(
        `${wordCv}<w:p><w:r><w:drawing><wp:anchor><wp:extent cx="900" cy="900"/><wp:wrapNone/></wp:anchor></w:drawing></w:r></w:p>`,
      ),
    ],
    // "Led the tests of a service" is 111 points wide.
    [
      'two columns 8 points apart',
      cv({
        lines: words.flatMap((_, i): Line[] => [
          [60, 780 - i * 16, 'Led the tests of a service'],
          [179, 780 - i * 16, 'and the plan for the team of the bank'],
        ]),
      }),
    ],
    [
      'two columns 11 points apart',
      cv({
        lines: words.flatMap((_, i): Line[] => [
          [60, 780 - i * 16, 'Led the tests of a service'],
          [182, 780 - i * 16, i % 2 ? 'and the plan for the team of the bank' : 'and the plan'],
        ]),
      }),
    ],
    ['text outside a diamond clip', hidden(`300 0 m 595 421 l 300 842 l 0 421 l h W n BT ${text()}`)],
    [
      'one shape that draws many letters',
      pdf([
        { lines },
        { lines: [[60, 60, 'Page 2']], raw: `${'60 300 m 65 300 l 65 305 l 60 305 l h '.repeat(400)} f` },
      ]),
    ],
  ])('is not sure of %s', async (_, bytes) => {
    expect(await readSureIn(bytes)).toBeNull();
  });

  it('is sure of a Word file whose styles only name fonts, and of a hiding property switched off', async () => {
    const styles =
      '<w:style w:type="paragraph"><w:rPr><w:sz w:val="22"/><w:vanish w:val="0"/><w:strike w:val="false"/><w:highlight w:val="none"/></w:rPr></w:style>';
    expect(await readSureIn(docx(wordCv, undefined, [], styles))).not.toBeNull();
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

describe('every word of an untrusted file (AIV-P1-782)', () => {
  it('reads what the sure reader refuses: columns, headers and hidden text, and a Word file', async () => {
    const twoColumns = pdf([{ lines: [...lines, [400, 700, 'arjun.menon@example.com']] }]);
    expect((await readWholeText(twoColumns))?.body).toContain('arjun.menon@example.com');
    expect((await readWholeText(docx(wordCv, paragraph('arjun.menon@example.com'))))?.margin).toContain(
      'arjun.menon@example.com',
    );
  });

  it('is null for a file it cannot read whole, never a throw', async () => {
    expect(await readWholeText(new Uint8Array([1, 2, 3]))).toBeNull();
    expect(await readWholeText(docx(paragraph('word '.repeat(30_000))))).toBeNull();
    // A header cut at the same length: an address past the cut would go unseen.
    expect(await readWholeText(docx(wordCv, paragraph('word '.repeat(30_000))))).toBeNull();
    // SAFETY: mutation check: did not pass `timeoutMs` to inThread -> this test failed (the text was read)
    expect(await readWholeText(docx(wordCv), 0)).toBeNull();
  });
});
