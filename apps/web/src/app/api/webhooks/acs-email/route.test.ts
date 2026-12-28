import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const handleEventGrid = vi.fn();
class ReportTooEarly extends Error {}
const settings = vi.hoisted(() => ({ env: {} as Record<string, string | undefined> }));
const jwks = vi.hoisted(() => ({ keys: [] as object[] }));
const logged = vi.hoisted(() => vi.fn());
vi.mock('server-only', () => ({}));
vi.mock('@credalent/notifications/composition', () => ({ handleEventGrid, ReportTooEarly }));
vi.mock('@credalent/observability', () => ({ log: { info: logged, error: logged } }));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));
vi.mock('@/server/env', () => ({ env: () => settings.env }));
vi.mock('jose', async (actual) => {
  const jose = await actual<typeof import('jose')>();
  // Entra's published keys, stood in by the test's own.
  return { ...jose, createRemoteJWKSet: () => jose.createLocalJWKSet(jwks as never) };
});

const KEY = 'k'.repeat(40);
const OLD = 'o'.repeat(40);
const TENANT = 'tenant-1';
const AUDIENCE = 'api://credalent-webhook';
const CALLER = 'event-grid-app';

const { privateKey, publicKey } = await generateKeyPair('RS256');
jwks.keys = [{ ...(await exportJWK(publicKey)), alg: 'RS256' }];

const token = ({ audience = AUDIENCE, caller = CALLER, expires = '5m', issuer = TENANT } = {}) =>
  new SignJWT({ azp: caller })
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuer(`https://login.microsoftonline.com/${issuer}/v2.0`)
    .setAudience(audience)
    .setExpirationTime(expires)
    .sign(privateKey);

const post = async (headers: Record<string, string>, body: unknown = [{ id: 'evt-1', eventType: 'x' }], query = '') => {
  const { POST } = await import('./route');
  const request = new Request(`https://credalent.example/api/webhooks/acs-email${query}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return { response: await POST(request), request };
};
const secret = (value: string) => ({ 'x-webhook-secret': value });
const bearer = (value: string) => ({ authorization: `Bearer ${value}` });

beforeEach(() => {
  handleEventGrid.mockReset().mockResolvedValue({ updated: 1 });
  logged.mockReset();
  settings.env = {
    ACS_WEBHOOK_KEY: `${KEY},${OLD}`,
    ACS_WEBHOOK_TENANT_ID: TENANT,
    ACS_WEBHOOK_AUDIENCE: AUDIENCE,
    ACS_WEBHOOK_CALLER_ID: CALLER,
  };
});

describe('POST /api/webhooks/acs-email (AIV-P0-017, AIV-P1-416)', () => {
  // SAFETY: mutation check: credential check removed from the acs-email route -> these 401 tests failed
  // SAFETY: mutation check: the token's audience, or its calling application, left unchecked -> its case failed
  it.each<[string, () => Promise<Record<string, string>> | Record<string, string>]>([
    ['no credential', () => ({})],
    ['a wrong header secret', () => secret('w'.repeat(40))],
    ['a token for another audience', async () => bearer(await token({ audience: 'api://other' }))],
    ['an expired token', async () => bearer(await token({ expires: '-1m' }))],
    ['a token from another tenant', async () => bearer(await token({ issuer: 'tenant-2' }))],
    ['a token of another application', async () => bearer(await token({ caller: 'someone-else' }))],
  ])('refuses %s with 401 before reading the body', async (_, headers) => {
    const { response, request } = await post(await headers());
    expect(response.status).toBe(401);
    expect(request.bodyUsed).toBe(false);
    expect(handleEventGrid).not.toHaveBeenCalled();
  });

  it('refuses the old key in the URL', async () => {
    const { response } = await post({}, [], `?key=${KEY}`);
    expect(response.status).toBe(401);
    expect(handleEventGrid).not.toHaveBeenCalled();
  });

  it.each<[string, () => Promise<Record<string, string>> | Record<string, string>]>([
    ['the current secret', () => secret(KEY)],
    ['the previous secret, during a rotation', () => secret(OLD)],
    ['an Event Grid token', async () => bearer(await token())],
  ])('accepts %s', async (_, headers) => {
    expect((await post(await headers())).response.status).toBe(200);
    expect(handleEventGrid).toHaveBeenCalledOnce();
  });

  it('is off (404) until a credential is configured', async () => {
    settings.env = {};
    expect((await post(secret(KEY))).response.status).toBe(404);
  });

  it('logs the event ids and the outcome, nothing else from the payload', async () => {
    await post(secret(KEY), [{ id: 'evt-1', data: { recipient: 'layla@example.com' } }, { id: 'not an id!' }]);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      { area: 'acs-email', 'event.id': 'evt-1', code: '1' },
      'delivery reports applied',
    );
  });

  it('answers the Event Grid handshake', async () => {
    handleEventGrid.mockResolvedValueOnce({ validationResponse: 'code-1' });
    const { response } = await post(secret(KEY));
    expect(await response.json()).toEqual({ validationResponse: 'code-1' });
  });

  it('refuses a body that is not Event Grid events with 400', async () => {
    handleEventGrid.mockRejectedValueOnce(z.array(z.object({ eventType: z.string() })).safeParse({}).error);
    expect((await post(secret(KEY), { not: 'events' })).response.status).toBe(400);
  });

  it('answers 503 to a report that arrived before the send was recorded, so Event Grid retries', async () => {
    handleEventGrid.mockRejectedValueOnce(new ReportTooEarly());
    expect((await post(secret(KEY))).response.status).toBe(503);
  });
});
