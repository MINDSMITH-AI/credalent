import { describe, expect, it } from 'vitest';
import { intlConfig } from '@credalent/i18n';
import { clientErrorReport, CRASH_STRINGS, errorDigest } from './errorSurface.ts';

describe('the browser error report', () => {
  // SAFETY: mutation check: z.object instead of z.strictObject -> this test failed (a message field passed)
  it('carries only a digest and a surface: any other field is refused', () => {
    expect(clientErrorReport.safeParse({ digest: 'a1b2c3', surface: 'candidate' }).success).toBe(true);
    for (const extra of [{ message: 'sara@example.com' }, { url: '/candidates/me?x=1' }, { stack: 'at x' }])
      expect(clientErrorReport.safeParse({ surface: 'candidate', ...extra }).success).toBe(false);
  });

  it('refuses a digest or surface that is not an opaque id or a known surface', () => {
    expect(clientErrorReport.safeParse({ digest: 'sara@example.com', surface: 'site' }).success).toBe(false);
    expect(clientErrorReport.safeParse({ digest: 'a1b2c3', surface: '/candidates/me' }).success).toBe(false);
  });

  it('reads only a well-formed digest from an error', () => {
    expect(errorDigest(Object.assign(new Error('x'), { digest: '1234567890' }))).toBe('1234567890');
    expect(errorDigest(Object.assign(new Error('x'), { digest: 'sara@example.com' }))).toBeUndefined();
    expect(errorDigest(null)).toBeUndefined();
  });
});

describe('the crash page strings (global-error.tsx cannot load the catalogue)', () => {
  it('equal the catalogue', async () => {
    const { messages } = await intlConfig('en', 'Asia/Dubai');
    expect(CRASH_STRINGS.title).toBe(messages.errors.title);
    expect(CRASH_STRINGS.retry).toBe(messages.errors.retry);
    expect(messages.errors.reference.replace('{digest}', '').trim()).toBe(CRASH_STRINGS.reference);
  });
});
