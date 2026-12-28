import { WorkspaceError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createNewWorkspace, previewNewWorkspace } from './createWorkspace.ts';

// AIV-P5-056: the create-workspace server actions, called directly. Synthetic cast only.
const operator = vi.fn<(action: string) => Promise<{ userId: string }>>();
const server = { create: vi.fn(async () => ({ link: null, emailed: true })), taken: vi.fn(async () => false) };

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/server/operator', () => ({
  platformOperator: (action: string) => operator(action),
  createWorkspaceForCustomer: (...args: unknown[]) => server.create(...(args as [])),
  newWorkspaceNameTaken: (...args: unknown[]) => server.taken(...(args as [])),
}));

const request = {
  requestKey: '0190d4a2-0000-7000-8000-0000000005c1',
  name: '  Trial Agency (example)  ',
  type: 'agency' as const,
  adminEmail: 'omar.agency@example.com',
};

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: 'operator' });
});

describe('create workspace server actions', () => {
  it('passes the trimmed input on, behind "set up a workspace"', async () => {
    expect(await previewNewWorkspace(request)).toEqual({ taken: false });
    expect(await createNewWorkspace(request)).toEqual({ ok: true, link: null, emailed: true });
    expect(server.create).toHaveBeenCalledWith({ ...request, name: 'Trial Agency (example)' });
    expect(operator).toHaveBeenCalledWith('workspaces.set_up');
  });

  it('a name taken since the preview is answered, not thrown', async () => {
    server.create.mockRejectedValueOnce(new WorkspaceError('name_taken'));
    expect(await createNewWorkspace(request)).toEqual({ ok: false, error: 'taken' });
  });

  it('invalid input creates nothing', async () => {
    await expect(createNewWorkspace({ ...request, name: ' ' })).rejects.toThrow();
    await expect(createNewWorkspace({ ...request, adminEmail: 'not-an-email' })).rejects.toThrow();
    expect(server.create).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from both actions -> this test failed
  it('Scenario: Non-operators are refused: a direct call is a 403 and nothing is created', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(previewNewWorkspace(request)).rejects.toThrow('403');
    await expect(createNewWorkspace(request)).rejects.toThrow('403');
    expect(server.create).not.toHaveBeenCalled();
    expect(server.taken).not.toHaveBeenCalled();
  });
});
