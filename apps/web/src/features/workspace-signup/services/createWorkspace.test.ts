import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialCreateWorkspaceState } from '../domain/signup.ts';
import { createWorkspace } from './createWorkspace.ts';

const workspaces = { activeWorkspace: vi.fn(), createWorkspace: vi.fn() };
const session = vi.fn<() => Promise<string | null>>();

vi.mock('@/server/auth', () => ({
  getSessionUserId: () => session(),
  getIdentity: () => ({
    getUser: async () => ({ id: 'u1', email: 'nadia@example.com', displayName: 'Nadia Freelance' }),
  }),
}));
const countSignUp = vi.hoisted(() => vi.fn());
vi.mock('@/server/visits', () => ({ countSignUp }));
vi.mock('@/server/workspace', () => ({ getWorkspaces: () => workspaces }));
vi.mock('@/server/jobs', () => ({
  getCatalogue: () => ({
    getPublishedCatalogue: async () => (await import('@/test/catalogue-v1.ts')).CATALOGUE_V1,
  }),
}));
const approvalRequired = vi.fn(async () => true);
vi.mock('@/server/platformSettings', () => ({ getPlatformSettings: () => ({ approvalRequired }) }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const submit = (fields: Record<string, string>) => createWorkspace(initialCreateWorkspaceState, form(fields));

beforeEach(() => {
  vi.clearAllMocks();
  session.mockResolvedValue('u1');
  workspaces.activeWorkspace.mockResolvedValue(null);
  workspaces.createWorkspace.mockResolvedValue({ id: 'w1' });
});

describe('createWorkspace (server action)', () => {
  // AIV-P2-224: counted once the workspace exists, never before.
  it('counts a company sign-up for the new workspace only when it was created', async () => {
    workspaces.createWorkspace.mockRejectedValueOnce(new Error('down'));
    await submit({ company: '', hiringFocus: 'sales' });
    expect(countSignUp).not.toHaveBeenCalled();
    await expect(submit({ company: '', hiringFocus: 'sales' })).rejects.toThrow('NEXT_REDIRECT;/app');
    expect(countSignUp).toHaveBeenCalledExactlyOnceWith('company', 'w1');
  });

  it('creates the workspace for the session user, named after them with no company, and lands on My desk', async () => {
    await expect(submit({ company: '', hiringFocus: 'sales' })).rejects.toThrow('NEXT_REDIRECT;/app');
    expect(workspaces.createWorkspace).toHaveBeenCalledWith({
      name: 'Nadia Freelance',
      company: '',
      hiringFocus: 'sales',
      hiringFocusOther: null,
      creatorUserId: 'u1',
      needsApproval: true,
    });
  });

  // SAFETY: mutation check: appended the text to the redirect target in createWorkspace -> this test failed
  it('passes the "Something else" text to the workspace only for that focus (AIV-P1-060)', async () => {
    // Exactly /app: the text never travels in the address.
    await expect(submit({ hiringFocus: 'other', hiringFocusOther: 'Clinical research' })).rejects.toThrow(
      /^NEXT_REDIRECT;\/app$/,
    );
    expect(workspaces.createWorkspace).toHaveBeenLastCalledWith(
      expect.objectContaining({ hiringFocus: 'other', hiringFocusOther: 'Clinical research' }),
    );
    await expect(submit({ hiringFocus: 'sales', hiringFocusOther: 'Clinical research' })).rejects.toThrow(
      'NEXT_REDIRECT',
    );
    expect(workspaces.createWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ hiringFocusOther: null }));
  });

  // SAFETY: mutation check: passed `needsApproval: false` in createWorkspace -> this test failed
  it('Scenario: A sign-up waits for approval: the workspace needs approval while the switch is on, not once it is off', async () => {
    await expect(submit({ hiringFocus: 'sales' })).rejects.toThrow('NEXT_REDIRECT;/app');
    expect(workspaces.createWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ needsApproval: true }));
    approvalRequired.mockResolvedValueOnce(false);
    await expect(submit({ hiringFocus: 'sales' })).rejects.toThrow('NEXT_REDIRECT;/app');
    expect(workspaces.createWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ needsApproval: false }));
  });

  it('sends no session to sign-in', async () => {
    session.mockResolvedValue(null);
    await expect(submit({ hiringFocus: 'sales' })).rejects.toThrow('NEXT_REDIRECT;/sign-in');
    expect(workspaces.createWorkspace).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the activeWorkspace check -> this test failed (a second workspace was created)
  // AIV-P1-301: a redirect, not forbidden(): a form action's rejection never shows the 403 page.
  it('refuses a user who already has a workspace, so it cannot switch them out of it', async () => {
    workspaces.activeWorkspace.mockResolvedValue('w0');
    await expect(submit({ hiringFocus: 'sales' })).rejects.toThrow('NEXT_REDIRECT;/no-access');
    expect(workspaces.createWorkspace).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: logged `error.message` instead of `error.name` -> this test failed (the log held the name)
  it('on a service error keeps what was typed and logs no personal data', async () => {
    const log = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    workspaces.createWorkspace.mockRejectedValue(new Error('duplicate key: Demo Hiring Co, Nadia Freelance'));
    await expect(submit({ company: 'Demo Hiring Co', hiringFocus: 'sales' })).resolves.toEqual({
      error: 'failed',
      values: { company: 'Demo Hiring Co' },
    });
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0])).not.toMatch(/Demo Hiring|Nadia/);
  });

  // AIV-P1-060 "The text never reaches logs or URLs"
  // SAFETY: mutation check: echoed hiringFocusOther into the failed state's values -> this test failed
  it('on a service error with "Something else" text, neither the log nor the returned state holds the text', async () => {
    const log = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    workspaces.createWorkspace.mockRejectedValue(new Error('bad value: Clinical research coordinators'));
    const state = await submit({ hiringFocus: 'other', hiringFocusOther: 'Clinical research coordinators' });
    expect(state.error).toBe('failed');
    expect(JSON.stringify(state)).not.toMatch(/Clinical research/);
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0])).not.toMatch(/Clinical research/);
  });
});
