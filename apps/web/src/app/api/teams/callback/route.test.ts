import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, expect, it, vi } from 'vitest';
import { connectTeams, disconnectTeams } from '@/features/teams-connection/services/connectTeams.ts';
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
  workspaceAction: (action: string, handler: (ctx: WorkspaceContext) => Promise<unknown>) => async () => {
    if (action !== 'interview.schedule' || fake.role === 'interviewer') throw new ForbiddenError();
    return handler({} as WorkspaceContext);
  },
}));
vi.mock('@/server/teams', () => ({
  TEAMS_COOKIE: 'teams-connect',
  getTeams: () => ({
    available: fake.available,
    startTeamsConnect: async () =>
      fake.available ? { url: 'https://login.microsoftonline.com/x?state=signed', verifier: 'verifier-value' } : null,
    finishTeamsConnect: fake.finish,
    disconnectTeams: fake.disconnect,
  }),
}));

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
