import { generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import { GitHubAppUnavailable } from '../application/repositoryRead.ts';
import { createGitHub } from './github.ts';

// AIV-P1-259: an installation-token call the reader app cannot answer is a typed failure, not a schema error. Synthetic
// host and repository names only; fetch is stubbed.
const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
  type: 'pkcs8',
  format: 'pem',
}) as string;
const API = 'https://api.github.credalent.example';
const github = () => createGitHub({ appId: '1', privateKey, installationId: '2', apiUrl: API });
const answer = (status: number, body: unknown = {}) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
const failure = (status: number) => {
  answer(status);
  return github()
    .repository('lina-credalent-example', 'ledger-sync')
    .catch((e: unknown) => e);
};

afterEach(() => vi.unstubAllGlobals());

describe('Feature: A GitHub reader app that cannot get a token is a typed failure', () => {
  // SAFETY: mutation check: removed the token call's 401/404 branch from call() -> both rows failed
  it.each([404, 401])('token HTTP %i throws GitHubAppUnavailable carrying the status only', async (status) => {
    const error = await failure(status);
    expect(error).toBeInstanceOf(GitHubAppUnavailable);
    expect(error).toMatchObject({ status });
    expect(error).not.toBeInstanceOf(ZodError);
  });

  // SAFETY: mutation check: put the request URL in the error message -> this test failed
  it('the error carries no repository, login or URL', async () => {
    const error = await failure(404);
    expect((error as Error).message).not.toMatch(/lina|ledger|installations|credalent/i);
  });

  it('a malformed answer to a successful token call is still rejected by its schema', async () => {
    answer(201, { expires_at: '2026-11-12T10:00:00Z' });
    await expect(github().repository('lina-credalent-example', 'ledger-sync')).rejects.toBeInstanceOf(ZodError);
  });

  it('a 404 on the repository itself, with a good token, is still null', async () => {
    const calls = [
      new Response(JSON.stringify({ token: 'ghs_x', expires_at: '2099-01-01T00:00:00Z' }), { status: 201 }),
      new Response('{}', { status: 404 }),
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => calls.shift()),
    );
    expect(await github().repository('lina-credalent-example', 'ledger-sync')).toBeNull();
  });
});

// AIV-P1-423: a call that never answers ends by itself.
// SAFETY: mutation check: `signal` removed from the GitHub request -> the never-answers test failed (timed out).
describe('Feature: A GitHub that never answers', () => {
  afterEach(() => vi.restoreAllMocks());

  it('the call aborts after 30 seconds with a timeout error', async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => real(20));
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))),
      ),
    );
    await expect(github().repository('lina-credalent-example', 'ledger-sync')).rejects.toMatchObject({
      name: 'TimeoutError',
    });
    expect(timeout).toHaveBeenCalledWith(30_000);
  });
});
