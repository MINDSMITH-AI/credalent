// A mocked OIDC provider standing in for the Entra External ID tenant in the end-to-end tests (AIV-P0-009). Node's
// standard library only. Its sign-in page plays the tenant's user flow: the test types the email, chooses whether the
// provider calls it verified, and continues. It checks PKCE and signs RS256 ID tokens like the real tenant.
// It also stands in for GitHub's sign-in (AIV-P2-111): /login/oauth/authorize, /login/oauth/access_token and /user.
// Usage: node mock-oidc.ts (listens on MOCK_OIDC_PORT, default 3299). Synthetic people only (AGENTS.md 1.1).
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

const port = Number(process.env['MOCK_OIDC_PORT'] ?? 3299);
// Plays Google (AIV-P0-928): Google always sends email_verified, true or false; the tenant sends it only as false.
const sendsEmailVerified = process.env['MOCK_OIDC_SENDS_EMAIL_VERIFIED'] === '1';
const issuer = `http://localhost:${port}`;
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const kid = 'mock-oidc-key';

type Grant = {
  clientId: string;
  nonce: string;
  challenge: string;
  email: string;
  verified: boolean;
  hosted: boolean;
  idp: string;
  name: string;
  mfa: boolean;
};
const grants = new Map<string, Grant>();

const gitHubCodes = new Map<string, { login: string; challenge: string }>();
const gitHubTokens = new Map<string, string>();

const gitHubPage = (query: URLSearchParams) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Mock GitHub sign-in</title></head><body>
<h1>Mock GitHub sign-in</h1>
<form method="post" action="/login/oauth/authorize">
  ${['redirect_uri', 'state', 'code_challenge']
    .map((name) => `<input type="hidden" name="${name}" value="${escape(query.get(name) ?? '')}">`)
    .join('')}
  <label>Login <input name="login"></label>
  <button type="submit" name="decision" value="authorize">Authorize</button>
  <button type="submit" name="decision" value="cancel">Cancel</button>
</form></body></html>`;

const b64 = (value: string | Buffer) => Buffer.from(value).toString('base64url');
const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function idToken(grant: Grant): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const claims = {
    iss: issuer,
    aud: grant.clientId,
    sub: `${grant.idp}|${grant.email}`,
    iat: now,
    exp: now + 600,
    nonce: grant.nonce,
    email: grant.email,
    // Like External ID: a verified email sends no email_verified claim at all; only the refusal case sends false.
    ...(sendsEmailVerified || !grant.verified ? { email_verified: grant.verified } : {}),
    // A sign-in replaces the stored name, so a seeded person signs in with their seeded name (auth.ts `name`).
    name: grant.name || grant.email.split('@')[0],
    // Like the tenant: a local account has no `idp`; a federated one names its IdP.
    ...(grant.idp !== 'email' && { idp: grant.idp }),
    // When the person signed in: now, as after `prompt=login` or Google's `max_age=0` (AIV-P1-399).
    auth_time: now,
    // The optional claim the app sends back at sign-out (AIV-P1-701): opaque, no name or email in it.
    login_hint: 'synthetic-logout-hint',
    // Like the tenant under its MFA policy (AIV-P1-396): how the person signed in. Google sends no `amr` here.
    ...(!sendsEmailVerified && { amr: grant.mfa ? ['pwd', 'mfa'] : ['pwd'] }),
    // Like Google: a Workspace account names its domain; a gmail.com account has none.
    ...(sendsEmailVerified && grant.hosted && !grant.email.endsWith('@gmail.com') && { hd: grant.email.split('@')[1] }),
  };
  const body = `${header}.${b64(JSON.stringify(claims))}`;
  return `${body}.${b64(sign('sha256', Buffer.from(body), privateKey))}`;
}

const signInPage = (query: URLSearchParams) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Mock tenant sign-in</title></head><body>
<h1>Mock tenant sign-in</h1>
<p>Hint: ${escape(query.get('domain_hint') ?? 'none')}</p>
<p>Prompt: ${escape(query.get('prompt') ?? 'none')}</p>
<form method="post" action="/authorize">
  ${['client_id', 'redirect_uri', 'state', 'nonce', 'code_challenge']
    .map((name) => `<input type="hidden" name="${name}" value="${escape(query.get(name) ?? '')}">`)
    .join('')}
  <label>Email <input name="email" type="email" value="${escape(query.get('login_hint') ?? '')}" required></label>
  <label>Name <input name="name"></label>
  <label><input name="verified" type="checkbox" checked> Email verified</label>
  <label><input name="hosted" type="checkbox" checked> Google sends hd</label>
  <label><input name="mfa" type="checkbox" checked> Second factor</label>
  <button type="submit">Continue</button>
  <button type="submit" name="idp" value="google">Sign in with Google</button>
</form></body></html>`;

async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
  let body = '';
  for await (const chunk of request) body += chunk;
  return new URLSearchParams(body);
}

function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(JSON.stringify(value));
}

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', issuer);
  if (url.pathname === '/.well-known/openid-configuration') {
    return json(response, 200, {
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      jwks_uri: `${issuer}/jwks`,
      // Auth.js requires one in the metadata, but reads the profile from the ID token, so it is never called.
      userinfo_endpoint: `${issuer}/userinfo`,
      // RP-initiated logout (AIV-P1-399): /logout ends the mocked tenant session and goes back to the app.
      end_session_endpoint: `${issuer}/logout`,
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
    });
  }
  if (url.pathname === '/jwks') {
    return json(response, 200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' }] });
  }
  if (url.pathname === '/authorize' && request.method === 'GET') {
    if (url.searchParams.get('code_challenge_method') !== 'S256')
      return json(response, 400, { error: 'pkce_required' });
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return response.end(signInPage(url.searchParams));
  }
  if (url.pathname === '/authorize' && request.method === 'POST') {
    const form = await readForm(request);
    const code = randomUUID();
    grants.set(code, {
      clientId: form.get('client_id') ?? '',
      nonce: form.get('nonce') ?? '',
      challenge: form.get('code_challenge') ?? '',
      email: form.get('email') ?? '',
      verified: form.has('verified'),
      hosted: form.has('hosted'),
      idp: form.get('idp') || 'email',
      name: form.get('name') ?? '',
      mfa: form.has('mfa'),
    });
    const back = new URL(form.get('redirect_uri') ?? '');
    back.searchParams.set('code', code);
    back.searchParams.set('state', form.get('state') ?? '');
    back.searchParams.set('iss', issuer);
    response.writeHead(302, { location: back.href });
    return response.end();
  }
  if (url.pathname === '/logout' && request.method === 'GET') {
    const back = url.searchParams.get('post_logout_redirect_uri');
    if (!back || !url.searchParams.get('client_id')) return json(response, 400, { error: 'invalid_request' });
    // Only back to the local app under test, never an arbitrary host.
    if (!['localhost', '127.0.0.1'].includes(new URL(back).hostname))
      return json(response, 400, { error: 'invalid_request' });
    response.writeHead(302, { location: back });
    return response.end();
  }
  if (url.pathname === '/token' && request.method === 'POST') {
    const form = await readForm(request);
    const grant = grants.get(form.get('code') ?? '');
    grants.delete(form.get('code') ?? '');
    const verifier = form.get('code_verifier') ?? '';
    if (!grant || b64(createHash('sha256').update(verifier).digest()) !== grant.challenge)
      return json(response, 400, { error: 'invalid_grant' });
    return json(response, 200, {
      access_token: randomUUID(),
      token_type: 'Bearer',
      expires_in: 600,
      id_token: idToken(grant),
    });
  }
  if (url.pathname === '/login/oauth/authorize' && request.method === 'GET') {
    // As the real app is registered: PKCE, and no scope at all (public profile only).
    if (url.searchParams.get('code_challenge_method') !== 'S256' || url.searchParams.get('scope') !== '')
      return json(response, 400, { error: 'invalid_request' });
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return response.end(gitHubPage(url.searchParams));
  }
  if (url.pathname === '/login/oauth/authorize' && request.method === 'POST') {
    const form = await readForm(request);
    const back = new URL(form.get('redirect_uri') ?? '');
    back.searchParams.set('state', form.get('state') ?? '');
    if (form.get('decision') === 'cancel') back.searchParams.set('error', 'access_denied');
    else {
      const code = randomUUID();
      gitHubCodes.set(code, { login: form.get('login') ?? '', challenge: form.get('code_challenge') ?? '' });
      back.searchParams.set('code', code);
    }
    response.writeHead(302, { location: back.href });
    return response.end();
  }
  if (url.pathname === '/login/oauth/access_token' && request.method === 'POST') {
    const form = await readForm(request);
    const grant = gitHubCodes.get(form.get('code') ?? '');
    gitHubCodes.delete(form.get('code') ?? '');
    const verifier = form.get('code_verifier') ?? '';
    if (!grant || b64(createHash('sha256').update(verifier).digest()) !== grant.challenge)
      return json(response, 200, { error: 'bad_verification_code' });
    const token = randomUUID();
    gitHubTokens.set(token, grant.login);
    return json(response, 200, { access_token: token, scope: '', token_type: 'bearer' });
  }
  if (url.pathname === '/user' && request.method === 'GET') {
    const login = gitHubTokens.get((request.headers.authorization ?? '').replace('Bearer ', ''));
    return login ? json(response, 200, { id: 4242, login }) : json(response, 401, {});
  }
  response.writeHead(404).end();
}).listen(port, () => console.error(`mock OIDC provider on ${issuer}`));
