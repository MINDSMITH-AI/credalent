import { log } from '@credalent/observability';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOutlookMail } from './outlookMail.ts';

// AIV-P2-174: what Microsoft answers when it forgets a folder's cursor. Only the error's code is read.
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const refused = (status: number, code: string) => {
  vi.spyOn(log, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', async () => Response.json({ error: { code, message: 'rania@example.com' } }, { status }));
  return createOutlookMail().page('token', 'folder', null);
};

describe('a refused read', () => {
  it.each([
    [410, 'anything'],
    [400, 'syncStateNotFound'],
    [404, 'syncStateNotFound'],
    [400, 'resyncRequired'],
    [403, 'SyncStateNotFound'],
  ])('%i %s: the folder is read from the start', async (status, code) => {
    await expect(refused(status, code)).rejects.toMatchObject({ kind: 'stale' });
  });

  it.each([
    [400, 'badRequest'],
    [500, 'syncStateNotFound'],
  ])('%i %s: a failure, and the body is not logged', async (status, code) => {
    await expect(refused(status, code)).rejects.toMatchObject({ kind: 'failed' });
    expect(JSON.stringify(vi.mocked(log.warn).mock.calls)).not.toContain('example.com');
  });
});
