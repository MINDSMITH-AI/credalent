import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasColumns, hasPhone, parseChecks } from './checks.ts';
import { findSections } from './headings.ts';
import { checkExtraction, datesInOrder } from './rows.ts';
import type { CheckId, CheckStatus, CvExtraction, TextBox } from './types.ts';

const text = (lines: string[]) => lines.join('\n');
const cv = text([
  'Sara Al Qahtani',
  'sara@example.com +44 7700 900123',
  'Experience',
  'AI Engineer 2020 - 2023',
  'Built an evaluation set of common refund questions for the assistant and its release gate',
  'Education',
  'BSc Computer Science 2016 - 2020',
  'Skills',
  'Python',
]);
const box = (x0: number, x1: number, y0: number, t = 'line'): TextBox => ({ x0, x1, y0, y1: y0 + 10, text: t });
const doc = (over: Partial<CvExtraction> = {}): CvExtraction => ({
  kind: 'pdf',
  text: cv,
  pages: [],
  pageCount: 1,
  truncated: false,
  images: 0,
  columns: 1,
  tables: 0,
  textBoxText: '',
  marginText: '',
  ...over,
});
const status = (over: Partial<CvExtraction>, id: CheckId) => parseChecks(doc(over)).find((c) => c.id === id)?.status;
const page = (images: number, boxes: TextBox[] = []) => ({ width: 600, height: 800, boxes, images });

describe('the parse checks at their thresholds (AIV-P3-010)', () => {
  it.each([
    ['49 visible characters', 'text_layer', { text: 'a'.repeat(49) }, 'fail'],
    ['50 visible characters', 'text_layer', { text: 'a '.repeat(50) }, 'pass'],
    ['0.5 % garbled', 'garbled_glyphs', { text: `${'a'.repeat(199)}\u{FFFD}` }, 'pass'],
    ['1 % (cid:N)', 'garbled_glyphs', { text: `${'a'.repeat(93)}(cid:12)` }, 'warn'],
    ['1 % private use', 'garbled_glyphs', { text: `${'a'.repeat(99)}\u{E001}` }, 'warn'],
    ['6 % garbled', 'garbled_glyphs', { text: `${'a'.repeat(94)}${'\u{FFFD}'.repeat(6)}` }, 'fail'],
    [
      'one sparse image page of two',
      'text_coverage',
      { pages: [page(0), page(1, [box(0, 10, 0, 'a'.repeat(120))])] },
      'warn',
    ],
    [
      'an image page with 200 characters',
      'text_coverage',
      { pages: [page(1, [box(0, 10, 0, 'a'.repeat(200))])] },
      'pass',
    ],
    ['one DOCX column', 'multi_column', { kind: 'docx' }, 'pass'],
    ['text box of 49', 'text_boxes', { kind: 'docx', textBoxText: 'a'.repeat(49) }, 'warn'],
    ['other header text', 'header_footer_content', { kind: 'docx', marginText: 'Page 1' }, 'warn'],
    ['a truncated file', 'page_count', { truncated: true }, 'warn'],
    ['two pages', 'page_count', { pageCount: 2 }, 'pass'],
    ['no email', 'contact_info', { text: '+44 7700 900123' }, 'fail'],
    ['no phone', 'contact_info', { text: 'sara@example.com 2019 - 2022' }, 'warn'],
    [
      'email past the first quarter',
      'contact_info',
      { text: `+44 7700 900123 ${'a '.repeat(100)}sara@example.com` },
      'warn',
    ],
    ['email and phone first', 'contact_info', {}, 'pass'],
    ['no Education heading', 'section_headings', { text: cv.replace('Education\n', '') }, 'warn'],
    ['no Experience heading', 'section_headings', { text: cv.replace('Experience\n', '') }, 'fail'],
    [
      'Experience only as prose',
      'section_headings',
      { text: cv.replace('Experience\n', 'Experience in product engineering\n') },
      'fail',
    ],
    ['no year', 'dates', { text: 'Sara Al Qahtani' }, 'warn'],
  ] satisfies [string, CheckId, Partial<CvExtraction>, CheckStatus][])('%s: %s is %s', (_, id, over, expected) => {
    expect(status(over, id)).toBe(expected);
  });

  it('warns on a line repeated at the top of two pages', () => {
    const head = box(40, 200, 10, 'Sara Al Qahtani CV');
    expect(status({ pages: [page(0, [head]), page(0, [head])] }, 'header_footer_content')).toBe('warn');
    expect(status({ pages: [page(0, [head]), page(0)] }, 'header_footer_content')).toBe('pass');
  });

  it('finds a gutter between two columns, but not dates aligned on the right', () => {
    const left = [box(40, 200, 100), box(40, 180, 130), box(40, 190, 160), box(40, 150, 190)];
    const sidebar = [box(320, 500, 100), box(320, 420, 130), box(320, 470, 160), box(320, 440, 190)];
    const dates = [box(500, 560, 100), box(510, 560, 130), box(505, 559, 160)];
    expect(hasColumns(page(0, [...left, ...sidebar]))).toBe(true);
    expect(hasColumns(page(0, [...left, ...dates]))).toBe(false);
    expect(hasColumns(page(0, [...left, box(40, 560, 220), ...sidebar.slice(0, 2)]))).toBe(false);
  });

  it('does not take date parts for a phone number', () => {
    expect(hasPhone('2019 - 2022')).toBe(false);
    expect(hasPhone('03.2019 - 04.2022')).toBe(false);
    expect(hasPhone('555-1234 ext')).toBe(true);
  });

  it('takes a joined heading, not prose that starts with one', () => {
    expect(findSections('WORK EXPERIENCE\nS K I L L S\nEducation & awards')).toEqual([
      'experience',
      'education',
      'skills',
    ]);
    expect(findSections('Skills and awards')).toEqual(['skills']);
    expect(findSections('Experience in product engineering')).toEqual([]);
  });
});

describe('dates consistent and in order', () => {
  it.each([
    ['newest first', 'Experience\n2023 - Present\n2020 - 2023', true],
    ['oldest first', 'Experience\nJan 2018 - Mar 2020\n04/2020 - 2023', true],
    ['each section on its own', 'Experience\n2023 - Present\n2020 - 2022\nEducation\n2016 - 2020', true],
    ['ends before it starts', 'Experience\n2023 - 2020', false],
    ['ends a month before it starts', 'Experience\nMay 2023 - Feb 2023', false],
    ['shuffled', 'Experience\n2020 - 2021\n2023 - 2024\n2018 - 2019', false],
  ])('%s', (_, value, expected) => {
    expect(datesInOrder(value)).toBe(expected);
  });
});

describe('the four rows', () => {
  it('counts rows, and shows the worst failing check: a fail before a warn, then the severity', () => {
    const result = checkExtraction(doc({ text: 'x', images: 1 }));
    expect(result.rows.map((r) => r.fix?.id ?? 'pass')).toEqual(['contact_info', 'dates', 'text_layer', 'pass']);
    expect(result.passed).toBe(1);
  });
});

it('every ported file says it is adapted and modified, and the notice is at the root', () => {
  for (const name of readdirSync(import.meta.dirname).filter((n) => ['checks.ts', 'headings.ts'].includes(n)))
    expect(readFileSync(join(import.meta.dirname, name), 'utf8')).toMatch(
      /Adapted from Resume-Matcher \(Apache-2\.0\)[\s\S]*modified/,
    );
  const notices = readFileSync(join(import.meta.dirname, '../../../../../THIRD_PARTY_NOTICES.md'), 'utf8');
  expect(notices).toContain('modules/candidate-accounts/src/domain/cv-check/checks.ts');
});
