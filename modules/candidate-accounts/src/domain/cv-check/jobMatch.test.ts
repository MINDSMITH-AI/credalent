import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dateConsistency, matchJob, titleMatch, weighted, WEIGHTS } from './jobMatch.ts';
import { extractKeywords, keywordInText, missingKeywords } from './keywords.ts';
import { outline } from './outline.ts';
import type { CvExtraction, CvJob } from './types.ts';
import { checkWriting, MAX_FINDINGS } from './writing.ts';

const doc = (lines: string[]): CvExtraction => ({
  kind: 'pdf',
  text: lines.join('\n'),
  pages: [],
  pageCount: 1,
  truncated: false,
  images: 0,
  columns: 1,
  tables: 0,
  textBoxText: '',
  marginText: '',
  doubt: false,
});

const job: CvJob = {
  title: 'Senior AI Engineer',
  competencies: [{ name: 'Retrieval' }, { name: 'Python' }, { name: 'Payments evaluation' }],
};

const sara = [
  'Sara Al Qahtani',
  'Senior AI Engineer',
  'sara@example.com | +44 7700 900123',
  'Summary',
  'Engineer who ships assistants.',
  'Experience',
  'Senior AI Engineer, Example Retail',
  '2023 - Present',
  '• Responsible for the retrieval service in Python',
  '• Cut cost per request by 40%',
  'AI Engineer, Northwind',
  '2020 - 2023',
  '• Built the queue for refunds',
  '• Built the cache for answers',
  '• Built the dashboard for the',
  'support team',
  'Education',
  'BSc Computer Science, 2016 - 2020',
  'Skills',
  'Python, TypeScript',
];

describe('whole-term keywords (AIV-P3-011)', () => {
  it.each([
    ['Java', 'Built tools in JavaScript', false],
    ['Java', 'Java and Kotlin services', true],
    ['C++', 'Low-latency C++ engine', true],
    ['C', 'Low-latency C++ engine', true],
    ['C#', 'Services in C#.', true],
    ['.NET', 'Moved the .NET service', true],
    ['Node.js', 'A Node.js worker', true],
    ['CI/CD', 'Owned the CI/CD pipeline', true],
    ['AI', 'Shipped AI features', true],
    ['AI', 'Maintained the ledger', false],
    ['機械学習', '機械学習モデルを本番運用', true],
    ['Python', 'Python开发', true],
  ])('%s in "%s": %s', (keyword, cv, matched) => {
    expect(keywordInText(keyword, cv)).toBe(matched);
  });

  it('takes a job text its words in order: acronyms and pairs kept, long slashes split, filler and numbers out', () => {
    expect(
      extractKeywords('We need AI, C#, .NET, CI/CD and Python/Django. 5 years of experience in an AI team.'),
    ).toEqual(['ai', 'c#', '.net', 'ci/cd', 'python', 'django']);
  });

  it('lists at most ten missing words, in the order the job states them', () => {
    const words = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima'.split(' ');
    expect(missingKeywords(words, (w) => keywordInText(w, 'Bravo'))).toEqual(
      words.filter((w) => w !== 'bravo').slice(0, 10),
    );
  });
});

const rules = (bullets: string[]) => checkWriting([bullets]).map((f) => f.rule);

describe('writing findings (AIV-P3-011)', () => {
  it('flags a weak opener and a line with no number, quoting at most 120 characters', () => {
    expect(rules(['Responsible for the 3 payments APIs'])).toEqual(['weak_opener']);
    expect(rules(['Improved checkout reliability'])).toEqual(['no_outcome']);
    expect(rules(['Cut cost per request by 40%'])).toEqual([]);
    expect(checkWriting([[`Improved ${'x'.repeat(200)}`]])[0]?.excerpt).toHaveLength(120);
  });

  it.each([
    ['Cut month-end close from two days to three hours', []],
    ['Trained nine new joiners', []],
    ['Rolled out the till system to four branches', []],
    ['Hired twenty-five engineers', []],
    ['Was one of the reviewers', ['no_outcome']],
    ['Maintained the network', ['no_outcome']],
  ])('takes a number word as a number: "%s" (AIV-P1-802)', (line, found) => {
    expect(rules([line])).toEqual(found);
  });

  it('flags every repeat after the first from three in one entry, and none for two or across entries', () => {
    const three = checkWriting([['Built 1 queue', 'Built 2 caches', 'Built 3 dashboards']]);
    expect(three).toEqual([
      { rule: 'repeated_opener', excerpt: 'Built 2 caches', word: 'Built', count: 3 },
      { rule: 'repeated_opener', excerpt: 'Built 3 dashboards', word: 'Built', count: 3 },
    ]);
    expect(rules(['Built 1 queue', 'Built 2 caches'])).toEqual([]);
    expect(checkWriting([['Built 1 queue', 'Built 2 caches'], ['Built 3 dashboards']])).toEqual([]);
  });

  it('takes "Built." and "Built" as one opener', () => {
    expect(rules(['Built. 1 queue', 'Built 2 caches', 'Built 3 dashboards'])).toHaveLength(2);
  });

  it('stops at thirty findings', () => {
    expect(checkWriting([Array.from({ length: 50 }, () => 'Improved reliability')])).toHaveLength(MAX_FINDINGS);
  });
});

describe('the outline of the text layer (AIV-P3-011)', () => {
  it('finds the headline, the summary and each entry its bullets, marked or not, joining a wrapped line', () => {
    const cv = outline(sara.join('\n'));
    expect(cv.headline).toBe('Senior AI Engineer');
    expect(cv.summary).toBe('Engineer who ships assistants.');
    expect(cv.entries).toEqual([
      ['Responsible for the retrieval service in Python', 'Cut cost per request by 40%'],
      ['Built the queue for refunds', 'Built the cache for answers', 'Built the dashboard for the support team'],
    ]);
  });

  it('takes marked bullets only when a section marks any, else the lines that read as sentences', () => {
    expect(
      outline(
        ['Experience', 'Engineer, Northwind', '•', 'Led the search move', 'Projects', 'Built the queue'].join('\n'),
      ).entries,
    ).toEqual([['Led the search move'], ['Built the queue']]);
    expect(
      outline(['Experience', 'AI Engineer, Northwind Trading', '2020 - 2023', 'Built the queue'].join('\n')).entries,
    ).toEqual([['Built the queue']]);
  });
});

describe('the match aid (AIV-P3-011)', () => {
  const none = { keywords: null, skills: null, title: null, sections: null, dates: null };

  it('weighs 40, 20, 15, 15 and 10, sharing an unscored part its weight across the rest', () => {
    expect(WEIGHTS).toEqual({ keywords: 40, skills: 20, title: 15, sections: 15, dates: 10 });
    expect(weighted({ keywords: 100, skills: 0, title: 0, sections: 0, dates: 0 })).toBe(40);
    expect(weighted({ ...none, keywords: 50, sections: 100 })).toBe(64);
  });

  it('scores the title 100 in the headline, 75 in the summary, to 50 for shared words, and not without a headline', () => {
    const title = 'Senior AI Engineer';
    expect(titleMatch(title, { headline: 'Senior AI Engineer', summary: '' })).toBe(100);
    expect(titleMatch(title, { headline: 'Builder', summary: 'A Senior AI Engineer.' })).toBe(75);
    expect(titleMatch(title, { headline: 'AI Engineer', summary: '' })).toBeCloseTo(33.3, 1);
    expect(titleMatch(title, { headline: '', summary: '' })).toBeNull();
  });

  it('scores dates by the common format, and not under two', () => {
    expect(dateConsistency('2020 - 2023, 2016 - 2020')).toBe(100);
    expect(dateConsistency('Jan 2020 - Mar 2023, 2019')).toBeCloseTo(66.7, 1);
    expect(dateConsistency('2020 - present')).toBeNull();
  });

  it('reads a whole CV against a job', () => {
    const match = matchJob(doc(sara), job);
    expect(match.missing).toEqual(['payments', 'evaluation']);
    expect(match.aid).toBeGreaterThan(40);
    expect(match.aid).toBeLessThanOrEqual(100);
    expect(match.writing?.map((f) => f.rule)).toContain('weak_opener');
  });

  it('takes the missing words from the skills, not the title or the advert (AIV-P1-802)', () => {
    const advert = {
      title: 'Senior Platform Engineer',
      description: 'Senior role, hybrid, DIFC office, full time, AED 30,000 a month, applications close on 31 January',
      competencies: [{ name: 'Kubernetes' }, { name: 'Payment reconciliation' }],
    };
    expect(matchJob(doc(['Sara Al Qahtani']), advert).missing).toEqual(['kubernetes', 'payment', 'reconciliation']);
  });

  // SAFETY: mutation check: removed the cut after NFKC -> this test failed
  it('matches no more than the cap, however far NFKC expands the text', () => {
    // U+FDFA is one character that normalises to eighteen.
    const match = matchJob(doc(['\uFDFA'.repeat(6_000), 'kubernetes']), {
      ...job,
      competencies: [{ name: 'Kubernetes' }],
    });
    expect(match.missing).toContain('kubernetes');
  });

  it('gives no writing notes for a CV that is not mostly Latin letters, or with no line of work', () => {
    expect(matchJob(doc(['Experience', '• 機械学習モデルを本番運用']), job).writing).toBeNull();
    expect(matchJob(doc(['Sara Al Qahtani']), job).writing).toBeNull();
  });
});

describe('licence', () => {
  // The ported files say they were modified, and the notice names them.
  it('keeps the Apache-2.0 notice on each ported file', () => {
    const notices = readFileSync(join(import.meta.dirname, '../../../../../THIRD_PARTY_NOTICES.md'), 'utf8');
    for (const file of ['keywords.ts', 'writing.ts', 'jobMatch.ts']) {
      const head = readFileSync(join(import.meta.dirname, file), 'utf8').slice(0, 600);
      expect(head).toContain('Resume-Matcher');
      expect(head).toContain('Apache-2.0');
      expect(head).toContain('modified');
      expect(notices).toContain(`cv-check/${file}`);
    }
  });
});
