import { describe, expect, it } from 'vitest';
import { browserName, buildContext, helperName, pagePath, searchAnswers, standing } from './help.ts';

// AIV-P2-185, AIV-P2-186. Synthetic cast only (personas.md).
const JOB = '0190d4a2-0000-7000-8000-00000000c001';
const CHROME_ON_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36';

describe('the context sent with a request (ADR-028 point 5)', () => {
  const seen = { userAgent: CHROME_ON_MAC, now: new Date('2026-11-24T06:00:00Z'), errorReference: null };

  // SAFETY: mutation check: removed the query-string split in pagePath -> this test failed (the name was in the context)
  it('keeps the page path only: a name typed into a search never goes', () => {
    const context = buildContext({ ...seen, page: `/app/jobs/${JOB}/evidence?q=Sara+Al+Qahtani#Sara` });
    expect(JSON.stringify(context)).not.toMatch(/Sara|[?#]/);
    expect(context).toEqual({
      page: '/app/jobs/[id]/evidence',
      jobId: JOB,
      browser: 'Chrome on Mac',
      time: '2026-11-24T06:00:00.000Z',
    });
  });

  // SAFETY: mutation check: removed routeTemplate from buildContext -> this test failed
  it('never keeps a candidate’s id', () => {
    const context = buildContext({ ...seen, page: `/app/candidates/${JOB}` });
    expect(context.page).toBe('/app/candidates/[id]');
    expect(JSON.stringify(context)).not.toContain(JOB);
  });

  // SAFETY: mutation check: removed the /app/upload/ line in pagePath -> this test failed
  it('never keeps the signed link of the upload page', () => {
    expect(pagePath('/app/upload/eyJzeW50aGV0aWM.c2ln')).toBe('/app/upload');
  });

  it('holds no page from outside the app or from help itself, and only a well-formed error reference', () => {
    expect(['/sign-in', '/appx', '/app/help/new', 'https://else.example/app'].map(pagePath)).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect(buildContext({ ...seen, page: null, errorReference: '3141592653' }).errorReference).toBe('3141592653');
    expect(buildContext({ ...seen, page: null, errorReference: 'Sara Al Qahtani' }).errorReference).toBeUndefined();
  });

  it('names the browser and system, never the whole user agent', () => {
    expect(browserName('Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/144.0')).toBe('Firefox on Windows');
    expect(browserName('curl/8')).toBe('Other browser');
  });
});

describe('what the pages show', () => {
  it('finds answers holding every typed word', () => {
    const answers = [
      { title: 'An email did not arrive', body: 'Send again.' },
      { title: 'Change a weight', body: 'A new version.' },
    ];
    expect(searchAnswers(answers, '  WEIGHT version ')).toEqual([answers[1]]);
    expect(searchAnswers(answers, '')).toEqual(answers);
    expect(searchAnswers(answers, 'payroll')).toEqual([]);
  });

  it('says "waiting" only for a request being worked on that the team answered', () => {
    expect(standing({ status: 'working', waiting: true })).toBe('waiting');
    expect(standing({ status: 'fixed', waiting: false })).toBe('fixed');
  });

  // SAFETY: mutation check: dropped the '@' check in helperName -> this test failed
  it('names a helper by first name and last initial, never an email (ADR-028 point 4)', () => {
    expect(helperName('Rania Al Khoury')).toBe('Rania K');
    expect(helperName('Rania')).toBe('Rania');
    expect(helperName('rania@example.com')).toBeNull();
    expect(helperName('  ')).toBeNull();
  });
});
