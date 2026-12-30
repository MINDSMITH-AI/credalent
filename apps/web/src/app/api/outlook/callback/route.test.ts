import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { connectOutlook, disconnectOutlook } from '@/features/outlook/services/connectOutlook.ts';
import { GET } from './route.ts';

// AIV-P2-173: "Connect Outlook" out and back, with the module faked: the verifier stays in one browser's cookie, is used
// once, and no page address carries the code or the state. Synthetic values only.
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
  workspaceAction: (_action: string, handler: (ctx: WorkspaceContext) => Promise<unknown>) => async () => {
    if (!['admin', 'recruiter'].includes(fake.role)) throw new ForbiddenError();
    return handler({} as WorkspaceContext);
  },
}));
vi.mock('@/server/outlook', () => ({
  OUTLOOK_COOKIE: 'outlook-connect',
  getOutlook: () => ({
    available: fake.available,
    startOutlookConnect: async () => ({ url: 'https://login.microsoftonline.com/x?state=s', verifier: 'v1' }),
    finishOutlookConnect: fake.finish,
    disconnectOutlook: fake.disconnect,
  }),
}));

const back = (query: string) => GET(new Request(`https://app.credalent.example/api/outlook/callback?${query}`));

beforeEach(() => {
  jar.clear();
  Object.assign(fake, { available: true, userId: 'u1', role: 'recruiter' });
  fake.finish.mockReset().mockResolvedValue('connected');
  fake.disconnect.mockReset();
});

describe('Connect Outlook', () => {
  it('keeps the verifier in an httpOnly cookie of this browser and goes to Microsoft', async () => {
    await expect(connectOutlook()).rejects.toThrow('NEXT_REDIRECT;https://login.microsoftonline.com/');
    expect(jar.get('outlook-connect')).toMatchObject({
      value: 'v1',
      options: { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/outlook' },
    });
  });

  it('refuses a hiring owner before anything starts', async () => {
    fake.role = 'hiring_owner';
    await expect(connectOutlook()).rejects.toThrow(ForbiddenError);
    await expect(disconnectOutlook()).rejects.toThrow(ForbiddenError);
    expect(jar.size).toBe(0);
  });

  it('comes back to a fixed word, with no code or state in the address, using the verifier once', async () => {
    jar.set('outlook-connect', { value: 'v1', options: {} });
    const response = await back('code=c1&state=s1');
    expect(response.headers.get('location')).toBe(
      'https://app.credalent.example/app/settings?outlook=connected#integrations',
    );
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(fake.finish).toHaveBeenCalledWith('steps', { state: 's1', code: 'c1', verifier: 'v1' });
    const again = await back('code=c1&state=s1');
    expect(again.headers.get('location')).toContain('outlook=failed');
    expect(fake.finish).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['nobody signed in', { userId: null }],
    ['no cookie', {}],
  ])('%s: not connected, and Microsoft is not asked', async (_name, over) => {
    Object.assign(fake, over);
    if ('userId' in over) jar.set('outlook-connect', { value: 'v1', options: {} });
    expect((await back('code=c1&state=s1')).headers.get('location')).toContain('outlook=failed');
    expect(fake.finish).not.toHaveBeenCalled();
  });

  it('is not there without the settings', async () => {
    fake.available = false;
    expect((await back('code=c1&state=s1')).status).toBe(404);
  });
});
