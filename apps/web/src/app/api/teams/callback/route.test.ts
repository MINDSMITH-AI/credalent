import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  allowTeamsTranscripts,
  connectTeams,
  disconnectTeams,
} from '@/features/teams-connection/services/connectTeams.ts';
import { GET as consent } from '../consent/route.ts';
import { GET } from './route.ts';

// AIV-P1-198: "Connect Microsoft Teams" out and back, with the module faked: the verifier stays in one browser's cookie,
// is used once, and no page address carries the code or the state. Synthetic values only.
const jar = new Map<string, { value: string; options: Record<string, unknown> }>();
const fake = vi.hoisted(() => ({
  available: true,
  userId: 'u1' as string | null,
  role: 'recruiter',
  finish: vi.fn(),
  disconnect: vi.fn(),
  allow: vi.fn(),
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => jar.get(name),
    set: (name: string, value: string, options: Record<string, unknown>) => jar.set(name, { value, options }),
    delete: ({ name }: { name: string }) => jar.delete(name),
  }),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/env', () => ({ env: () => ({ AUTH_URL: 'https://app.credalent.example' }) }));
vi.mock('@/server/auth', () => ({ getSessionUserId: async () => fake.userId }));
vi.mock('@/server/workspace', () => ({
  workspaceSteps: () => 'steps',
  inActiveWorkspace: async (fn: (ctx: string) => Promise<unknown>) => ({ value: await fn('ctx') }),
  workspaceAction: (action: string, handler: (ctx: WorkspaceContext) => Promise<unknown>) => async () => {
    const may = action === 'workspace.settings' ? ['admin'] : ['admin', 'recruiter'];
    if (!may.includes(fake.role)) throw new ForbiddenError();
    return handler({} as WorkspaceContext);
  },
}));
vi.mock('@/server/teams', () => ({
  TEAMS_COOKIE: 'teams-connect',
  CONSENT_COOKIE: 'teams-consent',
  getTeams: () => ({
    available: fake.available,
    startTeamsConnect: async () =>
      fake.available ? { url: 'https://login.microsoftonline.com/x?state=signed', verifier: 'verifier-value' } : null,
    finishTeamsConnect: fake.finish,
    disconnectTeams: fake.disconnect,
    startTranscriptConsent: async () => ({ url: 'https://login.microsoftonline.com/admin', verifier: 'consent-value' }),
    finishTranscriptConsent: fake.allow,
  }),
}));

const approved = (query: string) => consent(new Request(`https://app.credalent.example/api/teams/consent?${query}`));
const back = (query: string) => GET(new Request(`https://app.credalent.example/api/teams/callback?${query}`));

beforeEach(() => {
  jar.clear();
  vi.clearAllMocks();
  Object.assign(fake, { available: true, userId: 'u1', role: 'recruiter' });
  fake.finish.mockResolvedValue('connected');
});

it('Scenario: Connect Microsoft Teams: on to Microsoft, and back to the account page with one fixed word', async () => {
  await expect(connectTeams()).rejects.toThrow('NEXT_REDIRECT;https://login.microsoftonline.com/x?state=signed');
  expect(jar.get('teams-connect')?.options).toEqual({
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/api/teams',
    maxAge: 600,
  });
  const response = await back('code=code-value&state=signed');
  expect(fake.finish).toHaveBeenCalledExactlyOnceWith('steps', {
    state: 'signed',
    code: 'code-value',
    verifier: 'verifier-value',
  });
  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe('https://app.credalent.example/app/account?teams=connected');
  expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  // The same address opened again: the browser gave its verifier up.
  expect((await back('code=code-value&state=signed')).headers.get('location')).toContain('teams=expired');
  expect(fake.finish).toHaveBeenCalledOnce();
});

it("passes Microsoft's refusal on, to be read by the module", async () => {
  await connectTeams().catch(() => {});
  fake.finish.mockResolvedValue('admin_consent');
  const response = await back('error=access_denied&error_description=AADSTS90094%3A+x&state=signed');
  expect(fake.finish).toHaveBeenCalledWith('steps', {
    state: 'signed',
    error: 'access_denied',
    description: 'AADSTS90094: x',
    verifier: 'verifier-value',
  });
  expect(response.headers.get('location')).toBe('https://app.credalent.example/app/account?teams=admin_consent');
});

it.each([
  ['a browser that did not start it', 'code=c&state=signed', false, 'u1'],
  ['a lapsed session', 'code=c&state=signed', true, null],
  ['no state', 'code=c', true, 'u1'],
])('%s starts over, and the module is not asked', async (_who, query, started, userId) => {
  if (started) await connectTeams().catch(() => {});
  fake.userId = userId;
  expect((await back(query)).headers.get('location')).toBe('https://app.credalent.example/app/account?teams=expired');
  expect(fake.finish).not.toHaveBeenCalled();
});

it('an interviewer who calls the actions directly is refused (403), and nothing happens', async () => {
  fake.role = 'interviewer';
  await expect(connectTeams()).rejects.toBeInstanceOf(ForbiddenError);
  await expect(disconnectTeams()).rejects.toBeInstanceOf(ForbiddenError);
  expect(jar.size).toBe(0);
  expect(fake.disconnect).not.toHaveBeenCalled();
});

it('without the app registration nothing starts and the address answers 404', async () => {
  fake.available = false;
  await expect(connectTeams()).resolves.toBeUndefined();
  expect(jar.size).toBe(0);
  expect((await back('code=c&state=signed')).status).toBe(404);
});

describe('Scenario: Allow Teams transcripts once (AIV-P2-100)', () => {
  const TENANT = '0190d4a2-0000-7000-8000-0000000007e0';
  it("an admin goes to Microsoft's consent page and comes back to Settings with one fixed word", async () => {
    fake.role = 'admin';
    fake.allow.mockResolvedValue('allowed');
    await expect(allowTeamsTranscripts()).rejects.toThrow('NEXT_REDIRECT;https://login.microsoftonline.com/admin');
    const response = await approved(`admin_consent=True&tenant=${TENANT}&state=signed`);
    expect(fake.allow).toHaveBeenCalledExactlyOnceWith('ctx', {
      state: 'signed',
      tenantId: TENANT,
      verifier: 'consent-value',
    });
    expect(response.headers.get('location')).toBe(
      'https://app.credalent.example/app/settings?transcripts=allowed#interviews',
    );
    expect(jar.size).toBe(0);
  });

  it('Zaid Recruiter, who is not an admin, is refused (403)', async () => {
    await expect(allowTeamsTranscripts()).rejects.toBeInstanceOf(ForbiddenError);
    expect(jar.size).toBe(0);
  });

  it('a browser that did not start it, or a tenant that is no id, stores nothing', async () => {
    expect((await approved(`tenant=${TENANT}&state=signed`)).headers.get('location')).toContain('transcripts=expired');
    fake.role = 'admin';
    await allowTeamsTranscripts().catch(() => {});
    expect((await approved('tenant=evil&state=signed')).headers.get('location')).toContain('transcripts=expired');
    expect(fake.allow).not.toHaveBeenCalled();
  });
});
