import { describe, expect, it, vi } from 'vitest';
import { checkCvFile } from '../composition.ts';
import type { CvCheckResult, CheckId } from '../contracts/index.ts';
import { contactLines, docx, experienceLines, oneColumnCv, paragraph, pdf, twoColumnCv } from './cvFixtures.ts';
import { DocumentUnreadable as CvUnreadable } from '@credalent/documents';

const status = (result: CvCheckResult, id: CheckId) => result.checks.find((c) => c.id === id)?.status;
const failing = (result: CvCheckResult) => result.rows.filter((r) => r.fix).map((r) => [r.id, r.fix?.id]);
const body = [...contactLines, ...experienceLines, 'Skills', 'Python'].map(paragraph).join('');

describe('the free CV check over real files (AIV-P3-010)', () => {
  it('passes a single-column PDF, leaving out the DOCX-only checks', async () => {
    const result = await checkCvFile(oneColumnCv());
    expect(result.passed).toBe(4);
    expect(result.checks.map((c) => c.id)).not.toContain('tables');
    expect(result.checks.map((c) => c.id)).not.toContain('text_boxes');
  });

  it('passes three of four on the two-column CV of Sara Al Qahtani, naming page 1', async () => {
    const result = await checkCvFile(twoColumnCv());
    expect(failing(result)).toEqual([['order', 'multi_column']]);
    expect(result.passed).toBe(3);
    expect(result.checks.find((c) => c.id === 'multi_column')?.params.pages).toEqual([1]);
  });

  it('calls a scan an image: a PDF with a picture and almost no text', async () => {
    const result = await checkCvFile(pdf([{ lines: [[60, 780, 'Sara Al Qahtani']], image: true }]));
    expect(result.rows.find((r) => r.id === 'images')?.fix).toEqual({ id: 'text_layer', status: 'fail' });
    expect(status(result, 'text_coverage')).toBe('fail');
    expect(status(result, 'images')).toBe('warn');
  });

  it('reads a DOCX: paragraphs, and passes a plain one', async () => {
    const result = await checkCvFile(docx(body));
    expect(result.passed).toBe(4);
    expect(result.checks.map((c) => c.id)).not.toContain('page_count');
  });

  it.each([
    [
      'tables',
      docx(`${body}<w:tbl><w:tr><w:tc>${paragraph('Skills')}</w:tc><w:tc>${paragraph('Python')}</w:tc></w:tr></w:tbl>`),
      'warn',
    ],
    [
      'text_boxes',
      docx(
        `${body}<w:p><w:r><w:drawing><w:txbxContent>${paragraph('a'.repeat(80))}</w:txbxContent></w:drawing></w:r></w:p>`,
      ),
      'fail',
    ],
    [
      'header_footer_content',
      docx(body.replace(paragraph('sara@example.com'), ''), paragraph('sara@example.com')),
      'fail',
    ],
    ['multi_column', docx(`${body}<w:sectPr><w:cols w:num="2"/></w:sectPr>`), 'fail'],
    ['images', docx(`${body}<w:p><w:r><w:drawing><pic:pic/></w:drawing></w:r></w:p>`), 'warn'],
  ] as const)('DOCX %s', async (check, file, expected) => {
    expect(status(await checkCvFile(file), check)).toBe(expected);
  });

  it('counts a text box once, not its fallback copy too', async () => {
    const box = `<w:txbxContent>${paragraph('a'.repeat(30))}</w:txbxContent>`;
    const file = docx(
      `${body}<w:p><w:r><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback>${box}</mc:Fallback></mc:AlternateContent></w:r></w:p>`,
    );
    expect((await checkCvFile(file)).checks.find((c) => c.id === 'text_boxes')?.params.count).toBe(30);
  });

  it('warns above two pages', async () => {
    const page = { lines: [[60, 700, 'Experience 2020'] as [number, number, string]] };
    expect(status(await checkCvFile(pdf([page, page, page])), 'page_count')).toBe('warn');
  });

  // SAFETY: mutation check: raised MAX_ITEMS_PER_PAGE to 20_000 -> this test failed
  it('reads at most 2,000 runs of a page and 100,000 characters, and says the file was cut', async () => {
    const lines = Array.from({ length: 2_001 }, (_, i): [number, number, string] => [60, 800 - (i % 700), 'word']);
    expect(status(await checkCvFile(pdf([{ lines }])), 'page_count')).toBe('warn');
    const long = await checkCvFile(docx(paragraph(':'.repeat(200_000))));
    expect(long.checks.find((c) => c.id === 'text_layer')?.params.count).toBe(100_000);
    expect(status(long, 'page_count')).toBe('warn');
  });

  // SAFETY: mutation check: removed the unzipped-size cap -> this test failed
  // SAFETY: mutation check: rethrew the parser's error in readCv -> this test failed
  it('refuses a zip bomb and what is neither PDF nor DOCX', async () => {
    await expect(checkCvFile(docx(paragraph('a'.repeat(6 * 1024 * 1024))))).rejects.toThrow(CvUnreadable);
    await expect(checkCvFile(new TextEncoder().encode('Sara Al Qahtani'))).rejects.toThrow(CvUnreadable);
    await expect(checkCvFile(new TextEncoder().encode('%PDF-1.4 not really'))).rejects.toThrow(CvUnreadable);
  });

  // SAFETY: mutation check: console.log(text) in readCv's DOCX branch -> this test failed
  it('puts no CV text in its result, its error or the console', async () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m));
    const result = JSON.stringify(await checkCvFile(twoColumnCv()));
    const broken = docx(`${paragraph('sara@example.com Cut cost per request by 40%')}<w:broken`);
    const error = await checkCvFile(broken).then(JSON.stringify, (e: unknown) => String((e as Error).stack));
    const printed = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    for (const text of ['sara@example.com', 'Cut cost per request']) {
      expect(result).not.toContain(text);
      expect(error).not.toContain(text);
      expect(printed).not.toContain(text);
    }
    for (const spy of spies) spy.mockRestore();
  });

  it('matches a file against a job in the worker, and only when asked', async () => {
    const job = { title: 'Senior AI Engineer', competencies: [{ name: 'Retrieval' }, { name: 'Kubernetes' }] };
    expect((await checkCvFile(twoColumnCv())).match).toBeUndefined();
    const { match } = await checkCvFile(twoColumnCv(), job);
    expect(match?.missing).toContain('kubernetes');
    expect(match?.writing?.map((f) => f.excerpt)).toContain('Built an evaluation set of common refund questions');
  });
});
