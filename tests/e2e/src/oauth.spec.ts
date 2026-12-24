import { createHash } from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { signIn, test } from './auth.ts';
import { expectAccessible } from './gallery.ts';

// AIV-P1-224 and AIV-P1-225: a person connects an MCP client to Credalent's authorization server. The stand-in client is
// OAUTH_TEST_CLIENT (apps/web/src/server/oauth.ts): its callback is intercepted here, never reached. Discovery, the token
// exchange and rotation are walked in mcp-journey.spec.ts; the request, token and consent rules are
// modules/identity/src/domain/oauth.test.ts, tests/integration/src/oauth.test.ts, apps/web/src/server/oauthFlow.test.ts,
// decideConsent.test.ts and app/oauth/consent/page.test.tsx.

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

const CONSENT_HEADING = 'Allow Test client to use Credalent as you?';

/** The display name of the user a code was issued to, through the token and the MCP tool `whoami`. */
async function grantedTo(request: APIRequestContext, code: string): Promise<string> {
  const { access_token: accessToken } = await (await token(request, code)).json();
  const response = await request.post('/api/mcp', {
    headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json, text/event-stream' },
    data: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami', arguments: {} } },
  });
  return (await response.json()).result.structuredContent.name;
}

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
  // Its own caller address: past 10 email checks a minute a new address is sent to the tenant with it as the hint.
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': '198.51.100.201' });
  await page.goto(authorizeUrl(baseURL ?? ''));
  await signIn(page, { email: nadia, fresh: true });
  await expect(page.getByRole('heading', { level: 1, name: CONSENT_HEADING })).toBeVisible();
  await expect(page.getByText(`Signed in as ${nadia}`)).toBeVisible();

  await page.getByRole('button', { name: 'Use another account' }).click();
  await expect(page).toHaveURL(/\/sign-in\?next=%2Foauth%2Fconsent%3F.*state%3Dstate-e2e/);

  await signIn(page, { email: 'ap@example.com', name: 'Ayesha Perera' });
  await expect(page.getByText('Signed in as ap@example.com')).toBeVisible();
  const callback = await callbackAfter(page, () => page.getByRole('button', { name: 'Allow' }).click());
  expect(callback.searchParams.get('state')).toBe('state-e2e');
  expect(callback.searchParams.get('iss')).toBe(baseURL);
  expect(await grantedTo(request, callback.searchParams.get('code') ?? '')).toBe('Ayesha Perera');
  for (const url of urls) expect(url).not.toContain('nadia+consent-new');
});

// SAFETY: mutation check: /signup redirected to DESK again -> this test failed (it landed on /app)
test('Scenario Outline: "Create workspace" keeps a consent in progress through sign-up', async ({ page, baseURL }) => {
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

  await expectAccessible(page);

  const callback = await callbackAfter(page, () => page.getByRole('button', { name: 'Allow' }).click(), LOOPBACK);
  expect(callback.origin + callback.pathname).toBe(LOOPBACK);
  expect(callback.searchParams.get('state')).toBe('s-cc-1');
  expect(callback.searchParams.get('iss')).toBe(baseURL);

  const issued = await token(request, callback.searchParams.get('code') ?? '', { id: clientId, redirect: LOOPBACK });
  expect(issued.status()).toBe(200);
  const body = await issued.json();
  expect(body).toMatchObject({ token_type: 'Bearer', expires_in: 600 });
  expect(body.refresh_token).toMatch(/^[A-Za-z0-9_-]{43}$/);
});
