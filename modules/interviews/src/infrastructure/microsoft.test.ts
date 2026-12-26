import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { teamsEvent } from '../domain/teams.ts';
import { createMicrosoft } from './microsoft.ts';

// AIV-P1-198: the only code that calls Microsoft, with `fetch` stubbed: what it sends, how it reads each answer, and that
// nothing of an answer is logged. Synthetic values only.
const logged = vi.hoisted(() => vi.fn());
vi.mock('@credalent/observability', () => ({ log: { warn: logged, info: logged, error: logged } }));

const CLIENT = '0190d4a2-0000-7000-8000-00000000c1d0';
const TENANT = '0190d4a2-0000-7000-8000-0000000007e0';
const OBJECT = '0190d4a2-0000-7000-8000-00000000061d';
const JOIN = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';
const api = createMicrosoft({
  clientId: CLIENT,
  clientSecret: 'client-secret-value',
  callback: 'https://app.credalent.example/api/teams/callback',
  consentCallback: 'https://app.credalent.example/api/teams/consent',
});
const idToken = (over: object = {}) =>
  `h.${Buffer.from(JSON.stringify({ aud: CLIENT, tid: TENANT, oid: OBJECT, name: 'Ayesha Perera', ...over })).toString('base64url')}.s`;
const fetched = vi.fn<typeof fetch>();
const answer = (body: unknown, status = 200) => fetched.mockResolvedValueOnce(Response.json(body, { status }));
const granted = { access_token: 'access-token-value', refresh_token: 'refresh-token-value' };

beforeEach(() => vi.stubGlobal('fetch', fetched));
afterEach(() => {
  // No scenario leaves a token, code, secret, join link or Microsoft text in a log.
  expect(JSON.stringify(logged.mock.calls)).not.toMatch(
    /token-value|secret-value|code-value|meetup-join|AADSTS|Perera/,
  );
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('sign-in at Microsoft', () => {
  it('asks for the calendar and offline access of a work account, with PKCE and the state', () => {
    const url = new URL(api.authorizeUrl({ state: 'signed', challenge: 'challenge' }));
    expect(url.origin + url.pathname).toBe('https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: CLIENT,
      response_type: 'code',
      redirect_uri: 'https://app.credalent.example/api/teams/callback',
      scope: 'openid profile offline_access User.Read Calendars.ReadWrite',
      state: 'signed',
      code_challenge: 'challenge',
      code_challenge_method: 'S256',
    });
  });

  it('the code is exchanged for the tenant, the account and its tokens, in the request body only', async () => {
    answer({ ...granted, id_token: idToken() });
    expect(await api.exchange({ code: 'code-value', verifier: 'v' })).toEqual({
      tenantId: TENANT,
      objectId: OBJECT,
      accessToken: 'access-token-value',
      refreshToken: 'refresh-token-value',
    });
    const [url, init] = fetched.mock.calls[0] ?? [];
    expect(url).toBe('https://login.microsoftonline.com/organizations/oauth2/v2.0/token');
    expect(Object.fromEntries(init?.body as URLSearchParams)).toMatchObject({ code: 'code-value', code_verifier: 'v' });
  });

  it.each([
    [
      "the admin's approval is missing",
      { error: 'invalid_grant', error_description: 'AADSTS65001: x' },
      400,
      'admin_consent',
    ],
    ['another refusal', { error: 'invalid_client', error_description: 'AADSTS7000215: x' }, 401, 'failed'],
    ['a token for another app', { ...granted, id_token: idToken({ aud: 'other' }) }, 200, 'failed'],
    ['an id token that is no token', { ...granted, id_token: 'nothing' }, 200, 'failed'],
    ['an answer of another shape', { hello: 1 }, 200, 'failed'],
  ])('%s', async (_what, body, status, expected) => {
    answer(body, status);
    expect(await api.exchange({ code: 'code-value', verifier: 'v' })).toBe(expected);
  });

  it('a refresh gives the next tokens; `invalid_grant` ends the access, and anything else only fails this once', async () => {
    answer(granted);
    expect(await api.refresh('old')).toEqual({
      accessToken: 'access-token-value',
      refreshToken: 'refresh-token-value',
    });
    answer({ error: 'invalid_grant', error_description: 'AADSTS50173: x' }, 400);
    expect(await api.refresh('old')).toBe('access_ended');
    answer({ error: 'interaction_required' }, 400);
    expect(await api.refresh('old')).toBe('access_ended');
    answer({ error: 'temporarily_unavailable' }, 503);
    expect(await api.refresh('old')).toBe('failed');
    fetched.mockRejectedValueOnce(new Error('refresh-token-value in a message'));
    expect(await api.refresh('old')).toBe('failed');
  });

  it("the organisation's name, or null when Graph gives none", async () => {
    answer({ value: [{ displayName: 'Meridian Talent' }] });
    expect(await api.organisation('access-token-value')).toBe('Meridian Talent');
    answer({ error: { code: 'Forbidden' } }, 403);
    expect(await api.organisation('access-token-value')).toBeNull();
  });
});

it("AIV-P2-100: the admin's consent page is asked for the registration's application permissions, for any organisation", () => {
  const url = new URL(api.adminConsentUrl('signed'));
  expect(url.origin + url.pathname).toBe('https://login.microsoftonline.com/organizations/v2.0/adminconsent');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: CLIENT,
    scope: 'https://graph.microsoft.com/.default',
    redirect_uri: 'https://app.credalent.example/api/teams/consent',
    state: 'signed',
  });
});

describe('the calendar event', () => {
  const event = teamsEvent({ interviewId: OBJECT, subject: 's', start: new Date(0), minutes: 45 });

  it("creates it in the member's own calendar and returns its join link", async () => {
    answer({ id: 'e1', onlineMeeting: { joinUrl: JOIN } }, 201);
    expect(await api.createEvent('access-token-value', event)).toBe(JOIN);
    const [url, init] = fetched.mock.calls[0] ?? [];
    expect([url, init?.method]).toEqual(['https://graph.microsoft.com/v1.0/me/events', 'POST']);
    expect(JSON.parse(String(init?.body))).toEqual(event);
  });

  it("a repeat refused as a duplicate ends with the first event's join link, and reads no other event", async () => {
    answer({ error: { code: 'ErrorDuplicateTransactionId' } }, 409);
    answer({ value: [{ id: 'e1', onlineMeeting: { joinUrl: JOIN } }] });
    expect(await api.createEvent('access-token-value', event)).toBe(JOIN);
    const { searchParams } = new URL(String(fetched.mock.calls[1]?.[0]));
    expect(searchParams.get('$filter')).toContain(`ep/value eq '${OBJECT}'`);
    expect(searchParams.get('$select')).toBe('onlineMeeting');
    answer({ error: { code: 'ErrorDuplicateTransactionId' } }, 409);
    answer({ value: [] });
    expect(await api.createEvent('access-token-value', event)).toBeNull();
  });

  it.each([
    ['Graph responds with an error', { error: { code: 'ErrorAccessDenied' } }, 403],
    ['the event comes back with no join link', { id: 'e1', onlineMeeting: null }, 201],
  ])('%s: null', async (_what, body, status) => {
    answer(body, status);
    expect(await api.createEvent('access-token-value', event)).toBeNull();
  });
});
