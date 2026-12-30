import { log } from '@credalent/observability';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOutlookAuth } from './outlookGraph.ts';

// AIV-P2-173 "Tokens never leak": whatever Microsoft answers or throws, only a status or an error's name is logged.
const auth = createOutlookAuth({
  clientId: 'client',
  clientSecret: 'client-secret-value',
  callback: 'https://app.credalent.example/api/outlook/callback',
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the Outlook sign-in', () => {
  it('asks for read access only, and its address holds no secret', () => {
    const url = new URL(auth.authorizeUrl({ state: 's', challenge: 'c' }));
    expect(url.searchParams.get('scope')).toBe('offline_access https://graph.microsoft.com/Mail.Read');
    expect(url.search).not.toContain('client-secret-value');
  });

  // SAFETY: mutation check: logged the answer's body, then the error's message -> this test failed
  it.each([
    [
      'a refusal that echoes the grant',
      async () =>
        Response.json(
          { error: 'invalid_grant', error_description: 'token-value of rania@example.com' },
          { status: 400 },
        ),
    ],
    ['a failure whose message holds it', async () => Promise.reject(new TypeError('token-value of rania@example.com'))],
  ])('%s is not logged', async (_name, answer) => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', answer);
    const outcome = await auth.refresh('token-value');
    expect(['access_ended', 'failed']).toContain(outcome);
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/token-value|example\.com|client-secret/);
  });
});
