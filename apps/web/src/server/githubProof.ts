import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { env } from './env';

export const callbackPath = '/r/github/callback';
const digest = (value: string) => createHash('sha256').update(value).digest('base64url');
const account = z.object({
  id: z.number().int().positive(),
  login: z
    .string()
    .max(39)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i),
});
const token = z.object({ access_token: z.string().min(1), scope: z.literal('') });

export function githubSettings() {
  const {
    AUTH_URL,
    GITHUB_PROOF_CLIENT_ID: clientId,
    GITHUB_PROOF_CLIENT_SECRET: secret,
    GITHUB_PROOF_MOCK_PORT: port,
  } = env();
  if (!AUTH_URL || !clientId || !secret) return null;
  const mock = port && `http://localhost:${port}`;
  return {
    clientId,
    secret,
    callback: new URL(callbackPath, AUTH_URL).href,
    host: mock || 'https://github.com',
    api: mock || 'https://api.github.com',
  };
}

// Only the opening browser can complete this flow. The opaque return key never goes to GitHub.
export async function authorizeGitHub(
  settings: NonNullable<ReturnType<typeof githubSettings>>,
  state: string,
  key: string,
) {
  const verifier = randomBytes(32).toString('base64url');
  (await cookies()).set('github-proof', [digest(state), verifier, key].join('.'), {
    httpOnly: true,
    secure: settings.callback.startsWith('https:'),
    sameSite: 'lax',
    path: callbackPath,
    maxAge: 600,
  });
  const url = new URL('/login/oauth/authorize', settings.host);
  url.search = new URLSearchParams({
    client_id: settings.clientId,
    redirect_uri: settings.callback,
    state,
    scope: '',
    code_challenge: digest(verifier),
    code_challenge_method: 'S256',
  }).toString();
  return url.href;
}

/** What the opening browser wants to return to, left in place for the flow to consume. */
export async function proofReturnKey() {
  return (await cookies()).get('github-proof')?.value.split('.')[2];
}

export async function proofCookie(state: string) {
  const jar = await cookies();
  const [hash, verifier, key] = jar.get('github-proof')?.value.split('.') ?? [];
  if (hash !== digest(state) || !verifier || !key) return null;
  jar.delete({ name: 'github-proof', path: callbackPath });
  return { verifier, key };
}

export async function exchangeGitHubCode(code: string, verifier: string) {
  const settings = githubSettings();
  if (!settings) return null;
  const options = { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000) } as const;
  try {
    const response = await fetch(settings.host + '/login/oauth/access_token', {
      ...options,
      method: 'POST',
      headers: { accept: 'application/json' },
      body: new URLSearchParams({
        client_id: settings.clientId,
        client_secret: settings.secret,
        redirect_uri: settings.callback,
        code,
        code_verifier: verifier,
      }),
    });
    if (!response.ok) return null;
    const grant = token.safeParse(await response.json());
    if (!grant.success) return null;
    const user = await fetch(settings.api + '/user', {
      ...options,
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${grant.data.access_token}` },
    });
    if (!user.ok) return null;
    const parsed = account.safeParse(await user.json());
    return parsed.success ? { accountId: parsed.data.id, login: parsed.data.login.toLowerCase() } : null;
  } catch {
    // Provider errors can include credentials. Never forward or log them.
    return null;
  }
}
