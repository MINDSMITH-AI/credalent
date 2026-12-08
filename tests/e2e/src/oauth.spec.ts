import { createHash } from 'node:crypto';
import { createDb } from '@credalent/db/client';
import { sql } from 'drizzle-orm';
import { databaseUrl } from '../playwright.config.ts';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { expectAccessibleInBothThemes } from './a11y.ts';
import { resealSession, signIn, test } from './auth.ts';
import { css } from './gallery.ts';

// AIV-P1-224 and AIV-P1-225: Credalent's authorization server for MCP clients, end to end with the stand-in client (OAUTH_TEST_CLIENT,
// apps/web/src/server/oauth.ts): its callback on client.credalent.example is intercepted here, never reached. The
// module rules (single use, revocation, PKCE) are mutation-checked in tests/integration/src/oauth.test.ts and the
// request rules in modules/identity/src/domain/oauth.test.ts; a metadata document over the size limit is
// apps/web/src/server/oauth.test.ts, since the stand-in client's document is not fetched.

const CLIENT_ID = 'https://client.credalent.example/oauth/metadata.json';
const CALLBACK = 'https://client.credalent.example/callback';
const VERIFIER = 'e2e-verifier-0123456789-abcdefghijklmnopqrstuvwxyz';

const authorizeUrl = (baseURL: string, change: Record<string, string | null> = {}) => {
  const params: Record<string, string | null> = {
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: CALLBACK,
    code_challenge: createHash('sha256').update(VERIFIER).digest('base64url'),
    code_challenge_method: 'S256',
    resource: `${baseURL}/api/mcp`,
    state: 'state-e2e',
    ...change,
  };
  const query = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => e[1] !== null));
  return `/oauth/authorize?${query}`;
};

/** Answers the stand-in client's callback with a blank page and returns the URL the browser was sent to. */
async function callbackAfter(page: Page, act: () => Promise<void>, callback = CALLBACK): Promise<URL> {
  await page.route(`${callback}**`, (route) => route.fulfill({ body: 'callback' }));
  const [request] = await Promise.all([page.waitForRequest(`${callback}**`), act()]);
  return new URL(request.url());
}

const token = (request: APIRequestContext, code: string, client = { id: CLIENT_ID, redirect: CALLBACK }) =>
  request.post('/oauth/token', {
    form: {
      grant_type: 'authorization_code',
      code,
      client_id: client.id,
      redirect_uri: client.redirect,
      code_verifier: VERIFIER,
    },
  });

test('Scenario: Discovery metadata describes the resource and the server', async ({ request, baseURL }) => {
  for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/api/mcp']) {
    const resource = await request.get(path);
    expect(resource.status()).toBe(200);
    expect(await resource.json()).toMatchObject({ resource: `${baseURL}/api/mcp`, authorization_servers: [baseURL] });
  }
  const server = await (await request.get('/.well-known/oauth-authorization-server')).json();
  expect(server).toMatchObject({
    issuer: baseURL,
    authorization_endpoint: `${baseURL}/oauth/authorize`,
    token_endpoint: `${baseURL}/oauth/token`,
    revocation_endpoint: `${baseURL}/oauth/revoke`,
    registration_endpoint: `${baseURL}/oauth/register`,
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true,
  });
});

test('Scenario: Signing in goes through Entra External ID first, then the person allows the client', async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto(authorizeUrl(baseURL ?? ''));
  await expect(page).toHaveURL(/\/sign-in\?next=%2Foauth%2Fconsent/);
  await signIn(page, { email: 'ap@example.com', name: 'Ayesha Perera' });
  await expect(
    page.getByRole('heading', { level: 1, name: 'Allow Test client to use Credalent as you?' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Test client cannot' })).toBeVisible();
  await expectAccessibleInBothThemes(page);

  // Keyboard path: the primary action is a real button that Enter submits.
  const callback = await callbackAfter(page, async () => {
    // Tab from the top of the page, so the focus order reaches it.
    const allow = page.getByRole('button', { name: 'Allow' });
    for (let presses = 0; presses < 20 && !(await allow.evaluate((el) => el === document.activeElement)); presses++)
      await page.keyboard.press('Tab');
    await expect(allow).toBeFocused();
    expect(await css(allow, 'outline-style')).toBe('solid');
    await page.keyboard.press('Enter');
  });
  expect(callback.searchParams.get('state')).toBe('state-e2e');
  expect(callback.searchParams.get('iss')).toBe(baseURL);
  const code = callback.searchParams.get('code') ?? '';
  expect(code).not.toBe('');

  const issued = await token(request, code);
  expect(issued.status()).toBe(200);
  expect(issued.headers()['cache-control']).toBe('no-store');
  const body = await issued.json();
  expect(body).toMatchObject({ token_type: 'Bearer', expires_in: 600 });
  // Opaque: the token carries nothing, so no email, name or workspace can be read from it.
  expect(body.access_token).toMatch(/^[A-Za-z0-9_-]{43}$/);

  // Scenario: A refresh token rotates (AIV-P1-225).
  const refresh = (refreshToken: string) =>
    request.post('/oauth/token', {
      form: { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: CLIENT_ID },
    });
  const rotated = await refresh(body.refresh_token);
  expect(rotated.status()).toBe(200);
  const next = await rotated.json();
  expect(next.refresh_token).not.toBe(body.refresh_token);

  // Scenario: A code is used once: presenting it again also cuts the refresh token issued from it.
  const again = await token(request, code);
  expect(again.status()).toBe(400);
  expect(await again.json()).toEqual({ error: 'invalid_grant' });
  const cut = await refresh(next.refresh_token);
  expect(cut.status()).toBe(400);
  expect(await cut.json()).toEqual({ error: 'invalid_grant' });

  // Scenario: Revocation stops the token: /oauth/revoke answers 200 (RFC 7009); the module scenarios are integration.
  expect((await request.post('/oauth/revoke', { form: { token: next.refresh_token } })).status()).toBe(200);
});

// AIV-P1-417: Scenario: The consent page shows scope, workspace and a warning.
test('Scenario: The consent page shows scope, workspace and a warning', async ({ recruiter: page, baseURL }) => {
  await page.goto(authorizeUrl(baseURL ?? ''));
  await expect(page.getByRole('heading', { level: 1, name: CONSENT_HEADING })).toBeVisible();
  await expect(page.getByText('Only continue if you just started this in Test client.')).toBeVisible();
  // The stand-in client is named by its own metadata document: its host is shown.
  await expect(page.getByText('It identifies itself as client.credalent.example.')).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Read only\./ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /^Read, and prepare changes/ })).not.toBeChecked();
  // Her active workspace is preselected (one of hers checked, with "Read only"); she may choose another of her own.
  await expect(page.getByText('Which workspace it can use')).toBeVisible();
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(2);
  // The start is stamped into the request the page posts back.
  await expect(page.locator('input[type="hidden"][name="started"]').first()).toHaveValue(/^\d+\.[\w-]+$/);
  await expectAccessibleInBothThemes(page);
});

// AIV-P1-398: approving needs a sign-in in the last 10 minutes, so a copied cookie cannot mint a connector grant.
test('Scenario: Consent needs a recent sign-in, and a fresh one issues the code', async ({
  recruiter: page,
  context,
  baseURL,
}) => {
  await resealSession(context, baseURL ?? '', { signedInAt: Math.floor(Date.now() / 1000) - 40 * 60 });
  await page.goto(authorizeUrl(baseURL ?? ''));
  await expect(page).toHaveURL(/\/sign-in\?next=%2Foauth%2Fconsent%3F.*&error=sign_in_again$/);
  await expect(page.getByRole('alert').filter({ hasText: 'To connect an app, sign in again.' })).toBeVisible();
  await signIn(page, { email: 'ap@example.com' });
  await expect(
    page.getByRole('heading', { level: 1, name: 'Allow Test client to use Credalent as you?' }),
  ).toBeVisible();
  const callback = await callbackAfter(page, () => page.getByRole('button', { name: 'Allow' }).click());
  expect(callback.searchParams.get('code')).toBeTruthy();
});

test('Scenario: The person declines', async ({ recruiter: page, baseURL }) => {
  await page.goto(authorizeUrl(baseURL ?? ''));
  await expect(
    page.getByRole('heading', { level: 1, name: 'Allow Test client to use Credalent as you?' }),
  ).toBeVisible();
  const callback = await callbackAfter(page, () => page.getByRole('button', { name: 'Cancel' }).click());
  expect(callback.searchParams.get('error')).toBe('access_denied');
  expect(callback.searchParams.get('state')).toBe('state-e2e');
  expect(callback.searchParams.get('iss')).toBe(baseURL);
  expect(callback.searchParams.has('code')).toBe(false);
});

/** The authorisation codes and grants stored for a user. */
const grantCount = async (email: string) => {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const rows = await db.execute<{ n: string }>(
      sql`select count(*) n from identity.oauth_grant where user_id = (select id from identity."user" where email = ${email})`,
    );
    return Number(rows[0]?.n);
  } finally {
    await db.$client.end();
  }
};

// AIV-P1-301: a refused consent post shows the 403 page, whichever button was chosen, and goes to no callback.
// SAFETY: mutation check: skipped the checkAuthorize re-check in decideConsent -> this test failed (the browser was sent to the callback)
for (const button of ['Allow', 'Cancel'])
  test(`Scenario: "${button}" on a consent request that fails the re-check shows the No access page`, async ({
    recruiter: page,
    baseURL,
  }) => {
    await page.goto(authorizeUrl(baseURL ?? ''));
    await expect(page.getByRole('heading', { level: 1, name: CONSENT_HEADING })).toBeVisible();
    // The posted request no longer passes the re-check: its redirect target is not the client's.
    // Allow and Cancel are two forms, each with its own copy of the field.
    await page
      .locator('input[name="redirect_uri"]')
      .evaluateAll((inputs) =>
        inputs.forEach((input) => ((input as HTMLInputElement).value = 'https://evil.credalent.example/cb')),
      );
    const before = await grantCount('ap@example.com');
    let leaked = false;
    await page.route('https://*.credalent.example/**', (route) => {
      leaked = true;
      return route.abort();
    });
    const action = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/oauth/consent'));
    await page.getByRole('button', { name: button }).click();
    expect((await action).headers()['x-action-redirect']).toBe('/no-access;push');
    await expect(page).toHaveURL(/\/no-access$/);
    await expect(page.getByText('You do not have access to this. Ask your workspace admin.')).toBeVisible();
    expect((await page.reload())?.status()).toBe(403);
    expect(leaked).toBe(false);
    expect(await grantCount('ap@example.com')).toBe(before); // no authorisation code stored
    expect(page.url()).not.toMatch(/client|code|state|redirect/i);
    await expectAccessibleInBothThemes(page);
  });

/** The display name of the user a code was issued to, through the token and the MCP tool `whoami`. */
async function grantedTo(request: APIRequestContext, code: string): Promise<string> {
  const { access_token: accessToken } = await (await token(request, code)).json();
  const response = await request.post('/api/mcp', {
    headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json, text/event-stream' },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami', arguments: {} } },
  });
  return (await response.json()).result.structuredContent.name;
}

const CONSENT_HEADING = 'Allow Test client to use Credalent as you?';

// AIV-P1-262: a session left in the browser is never granted unseen.
// SAFETY: mutation check: dropped the "Signed in as" line from ConsentForm -> this test failed
// SAFETY: mutation check: switchConsentAccount redirected to /sign-in without the request -> this test failed
test('Scenario: "Use another account" signs in as another account and returns to the same consent', async ({
  page,
  request,
  baseURL,
}) => {
  const urls: string[] = [];
  page.on('request', (sent) => {
    if (sent.isNavigationRequest()) urls.push(decodeURIComponent(sent.url()));
  });
  const nadia = `nadia+consent-new-${Date.now()}@example.com`;
  await page.goto(authorizeUrl(baseURL ?? ''));
  await signIn(page, { email: nadia });
  await expect(page.getByRole('heading', { level: 1, name: CONSENT_HEADING })).toBeVisible();
  await expect(page.getByText(`Signed in as ${nadia}`)).toBeVisible();
  await expectAccessibleInBothThemes(page);

  // Keyboard path: Tab reaches "Use another account" with a focus ring, and Enter ends the session.
  const another = page.getByRole('button', { name: 'Use another account' });
  for (let presses = 0; presses < 20 && !(await another.evaluate((el) => el === document.activeElement)); presses++)
    await page.keyboard.press('Tab');
  await expect(another).toBeFocused();
  expect(await css(another, 'outline-style')).toBe('solid');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Foauth%2Fconsent%3F.*state%3Dstate-e2e/);

  await signIn(page, { email: 'ap@example.com', name: 'Ayesha Perera' });
  await expect(page.getByText('Signed in as ap@example.com')).toBeVisible();
  const callback = await callbackAfter(page, () => page.getByRole('button', { name: 'Allow' }).click());
  expect(callback.searchParams.get('state')).toBe('state-e2e');
  expect(callback.searchParams.get('iss')).toBe(baseURL);
  expect(await grantedTo(request, callback.searchParams.get('code') ?? '')).toBe('Ayesha Perera');
  for (const url of urls) expect(url).not.toContain('nadia+consent-new');
});

test('Scenario: A tampered request after "Use another account" still ends at not found', async ({ page, baseURL }) => {
  const tampered = authorizeUrl(baseURL ?? '', { redirect_uri: 'https://chatgpt.example/callback' }).replace(
    '/oauth/authorize',
    '/oauth/consent',
  );
  await signIn(page, {
    email: 'ap@example.com',
    name: 'Ayesha Perera',
    from: `/sign-in?next=${encodeURIComponent(tampered)}`,
  });
  await expect(page).toHaveURL(/\/oauth\/consent\?/);
  await expect(page.getByRole('heading', { level: 1, name: 'We could not find that page' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Allow' })).toHaveCount(0);
});

// SAFETY: mutation check: /signup redirected to DESK again -> this test failed (it landed on /app)
test('Scenario Outline: "Create a workspace" keeps a consent in progress through sign-up', async ({
  page,
  baseURL,
}) => {
  await page.goto(authorizeUrl(baseURL ?? ''));
  await expect(page).toHaveURL(/\/sign-in\?next=%2Foauth%2Fconsent/);
  await page.getByRole('link', { name: 'Create a workspace' }).click();
  await page.getByRole('link', { name: 'Continue with email' }).click();
  await expect(page.getByText('Prompt: create', { exact: true })).toBeVisible();
  const email = `nadia+consent-signup-${Date.now()}@example.com`;
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: CONSENT_HEADING })).toBeVisible();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
});

test('Scenario: A person already signed in who opens sign-up from a consent next goes back to the consent page', async ({
  recruiter: page,
  baseURL,
}) => {
  // The consent address as the authorize endpoint gives it, stamped with its start (AIV-P1-417).
  const started = await page.request.get(authorizeUrl(baseURL ?? ''), { maxRedirects: 0 });
  const consent = new URL(started.headers()['location'] ?? '');
  await page.goto(`/signup?next=${encodeURIComponent(`${consent.pathname}${consent.search}`)}`);
  await expect(page.getByRole('heading', { level: 1, name: CONSENT_HEADING })).toBeVisible();
  await expect(page.getByText('Signed in as ap@example.com')).toBeVisible();
});

test('Scenario Outline: A request that breaks the rules is refused', async ({ request, baseURL }) => {
  const faults: [Record<string, string | null>, string][] = [
    [{ redirect_uri: 'https://evil.credalent.example/callback' }, 'invalid_request'],
    [{ code_challenge_method: 'plain' }, 'invalid_request'],
    [{ code_challenge: null }, 'invalid_request'],
    [{ resource: `${baseURL}/api/other` }, 'invalid_target'],
  ];
  for (const [change, error] of faults) {
    const response = await request.get(authorizeUrl(baseURL ?? '', change), { maxRedirects: 0 });
    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({ error });
  }
});

// AIV-P1-254: Claude Code registers (RFC 7591) and authorizes with a loopback callback on a random port (RFC 8252
// section 7.3). Its callback is intercepted here; nothing listens on the port.
const LOOPBACK = 'http://localhost:53682/callback';

test('Scenario: Claude Code connects on a random local port', async ({ recruiter: page, request, baseURL }) => {
  const registered = await request.post('/oauth/register', { data: { redirect_uris: [LOOPBACK] } });
  expect(registered.status()).toBe(201);
  const { client_id: clientId } = await registered.json();
  await page.goto(authorizeUrl(baseURL ?? '', { client_id: clientId, redirect_uri: LOOPBACK, state: 's-cc-1' }));
  // The loopback proves only that the code returns to this computer, so no client name is shown.
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: 'Allow Claude Code or another app on this computer to use Credalent as you?',
    }),
  ).toBeVisible();
  await expectAccessibleInBothThemes(page);

  const callback = await callbackAfter(
    page,
    async () => {
      const allow = page.getByRole('button', { name: 'Allow' });
      for (let presses = 0; presses < 20 && !(await allow.evaluate((el) => el === document.activeElement)); presses++)
        await page.keyboard.press('Tab');
      await expect(allow).toBeFocused();
      expect(await css(allow, 'outline-style')).toBe('solid');
      await page.keyboard.press('Enter');
    },
    LOOPBACK,
  );
  expect(callback.origin + callback.pathname).toBe(LOOPBACK);
  expect(callback.searchParams.get('state')).toBe('s-cc-1');
  expect(callback.searchParams.get('iss')).toBe(baseURL);

  const issued = await token(request, callback.searchParams.get('code') ?? '', { id: clientId, redirect: LOOPBACK });
  expect(issued.status()).toBe(200);
  const body = await issued.json();
  expect(body).toMatchObject({ token_type: 'Bearer', expires_in: 600 });
  expect(body.refresh_token).toMatch(/^[A-Za-z0-9_-]{43}$/);

  // Scenario: A registered loopback client may come back on another port, never another host.
  const authorize = (redirect: string) =>
    request.get(authorizeUrl(baseURL ?? '', { client_id: clientId, redirect_uri: redirect }), { maxRedirects: 0 });
  expect((await authorize('http://localhost:41000/callback')).status()).toBe(303);
  const otherHost = await authorize('http://127.0.0.1:53682/callback');
  expect(otherHost.status()).toBe(400);
  expect(await otherHost.json()).toEqual({ error: 'invalid_client' });
});

test('Scenario Outline: A loopback look-alike is refused at registration and at authorize', async ({
  request,
  baseURL,
}) => {
  for (const redirect of ['http://localhost.evil.example:53682/callback', 'https://localhost/callback']) {
    const registered = await request.post('/oauth/register', { data: { redirect_uris: [redirect] } });
    expect(registered.status()).toBe(400);
    expect(await registered.json()).toEqual({ error: 'invalid_redirect_uri' });
    const response = await request.get(authorizeUrl(baseURL ?? '', { redirect_uri: redirect }), { maxRedirects: 0 });
    expect(response.status()).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid_request' });
  }
});
