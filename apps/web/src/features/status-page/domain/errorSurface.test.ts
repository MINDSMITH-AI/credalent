import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { intlConfig } from '@credalent/i18n';
import { clientErrorReport } from './clientErrorReport.ts';
import { CRASH_STRINGS, errorDigest } from './errorSurface.ts';
import { ROUTE_SEGMENTS, routeTemplate } from './routeTemplate.ts';

const ok = (route: string) => clientErrorReport.safeParse({ surface: 'site', route }).success;

describe('the browser error report', () => {
  // SAFETY: mutation check: z.object instead of z.strictObject -> this test failed (a message field passed)
  it('carries only a digest and a surface: any other field is refused', () => {
    expect(
      clientErrorReport.safeParse({ digest: 'a1b2c3', surface: 'candidate', route: '/candidates/me' }).success,
    ).toBe(true);
    for (const extra of [{ message: 'sara@example.com' }, { url: '/candidates/me?x=1' }, { stack: 'at x' }])
      expect(clientErrorReport.safeParse({ surface: 'candidate', route: '/candidates/me', ...extra }).success).toBe(
        false,
      );
  });

  it('refuses a digest or surface that is not an opaque id or a known surface', () => {
    expect(clientErrorReport.safeParse({ digest: 'sara@example.com', surface: 'site', route: '/' }).success).toBe(
      false,
    );
    expect(clientErrorReport.safeParse({ digest: 'a1b2c3', surface: '/candidates/me', route: '/' }).success).toBe(
      false,
    );
  });

  // SAFETY: mutation check: route accepted any string -> this test failed (a URL with a query and an email passed)
  it('refuses a route that is not a template of plain words', () => {
    expect(ok('/candidates/me')).toBe(true);
    expect(ok('/app/jobs/[id]/rubric')).toBe(true);
    for (const bad of [
      '/candidates/me?token=abc',
      '/app/jobs/9f1c2d3e',
      '/u/sara@example.com',
      '/app/jobs/senior-engineer',
      'https://x.example/',
    ])
      expect(ok(bad)).toBe(false);
  });

  it('reads only a well-formed digest from an error', () => {
    expect(errorDigest(Object.assign(new Error('x'), { digest: '1234567890' }))).toBe('1234567890');
    expect(errorDigest(Object.assign(new Error('x'), { digest: 'sara@example.com' }))).toBeUndefined();
    expect(errorDigest(null)).toBeUndefined();
  });
});

describe('routeTemplate', () => {
  // SAFETY: mutation check: returned the pathname unchanged -> this test failed (the job id and token stayed in); kept every lowercase word -> the slug case failed
  it('keeps plain words and turns every value segment into [id]; never a query or fragment', () => {
    expect(routeTemplate('/candidates/me')).toBe('/candidates/me');
    expect(routeTemplate('/app/jobs/6f1c2d3e-aaaa-4bbb-8ccc-0123456789ab/rubric?email=sara@example.com#x')).toBe(
      '/app/jobs/[id]/rubric',
    );
    expect(routeTemplate('/')).toBe('/');
    expect(routeTemplate('/p/Xk9_Tok3n')).toBe('/[id]/[id]');
    expect(routeTemplate('/jobs/senior-engineer')).toBe('/jobs/[id]');
  });

  it('always yields something the report schema accepts', () => {
    for (const p of ['/', '/a/B/c1/é/%20', '/' + 'x'.repeat(300)])
      expect(clientErrorReport.safeParse({ surface: 'site', route: routeTemplate(p) }).success).toBe(true);
  });
});

describe('ROUTE_SEGMENTS', () => {
  it('has every literal folder name under src/app, so a new route cannot be reported as [id] by mistake', () => {
    const root = fileURLToPath(new URL('../../../app', import.meta.url));
    const names = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((e) => e.isDirectory() && /^[a-z][a-z-]*$/.test(e.name))
      .map((e) => e.name);
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((n) => !ROUTE_SEGMENTS.has(n))).toEqual([]);
  });
});

describe('the crash page strings (global-error.tsx cannot load the catalogue)', () => {
  it('equal the catalogue', async () => {
    const { messages } = await intlConfig('en', 'Asia/Dubai');
    expect(CRASH_STRINGS.wordmark).toBe(messages.shell.wordmark);
    expect(CRASH_STRINGS.title).toBe(messages.errors.title);
    expect(CRASH_STRINGS.retry).toBe(messages.errors.retry);
    expect(messages.errors.reference.replace('{digest}', '').trim()).toBe(CRASH_STRINGS.reference);
  });
});
