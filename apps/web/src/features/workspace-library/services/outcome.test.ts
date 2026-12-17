import { LibraryError } from '@credalent/jobs';
import { ForbiddenError } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import { outcome } from './outcome.ts';

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }));

// AIV-P1-559: a refusal by rule is an answer the form shows; a refusal by role and any other failure are thrown.
describe('outcome', () => {
  it('answers ok with the id it made', async () => {
    expect(await outcome(async () => ({ id: 'a' }))).toEqual({ ok: true, id: 'a' });
    expect(await outcome(async () => undefined)).toEqual({ ok: true });
  });

  it('turns a library rule into its code, and a bad input into invalid, without the refused text', async () => {
    expect(await outcome(() => Promise.reject(new LibraryError('negative_indicators')))).toEqual({
      ok: false,
      error: 'negative_indicators',
    });
    expect(await outcome(() => Promise.reject(new ZodError([])))).toEqual({ ok: false, error: 'invalid' });
  });

  it('throws a role refusal, so the 403 page takes it', async () => {
    await expect(outcome(() => Promise.reject(new ForbiddenError()))).rejects.toBeInstanceOf(ForbiddenError);
  });
});
