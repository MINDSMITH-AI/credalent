import { WorkspaceError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { helpToSignInAction, resendCompanyInvitationAction } from './companyPeople.ts';

// AIV-P2-204: the two sends of a company's people page, called directly. Synthetic ids.
const WORKSPACE = '0190d4a2-0000-7000-8000-00000000c001';
const OLIVIA = '0190d4a2-0000-7000-8000-00000000c002';
const INVITATION = '0190d4a2-0000-7000-8000-00000000c003';
const operator = vi.fn(async (_action: string) => ({ userId: 'rania' }));
const server = vi.hoisted(() => ({
  sendSignInHelp: vi.fn(async (_workspaceId: string, _userId: string): Promise<string> => 'sent'),
  resendCompanyInvitation: vi.fn(async (_workspaceId: string, _invitationId: string): Promise<string> => 'sent'),
}));
const warn = vi.hoisted(() => vi.fn());
vi.mock('@credalent/observability', () => ({ log: { warn } }));
vi.mock('@/server/operator', () => ({ platformOperator: (action: string) => operator(action), ...server }));
vi.mock('next/navigation', () => ({
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

const help = () => helpToSignInAction({ workspaceId: WORKSPACE, userId: OLIVIA });
const again = () => resendCompanyInvitationAction({ workspaceId: WORKSPACE, invitationId: INVITATION });

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: 'rania' });
});

it('each send asks for the right to help, then sends for the ids of the page', async () => {
  expect(await help()).toEqual({ ok: true });
  expect(await again()).toEqual({ ok: true });
  expect(operator.mock.calls).toEqual([['company.people'], ['company.people']]);
  expect(server.sendSignInHelp).toHaveBeenCalledWith(WORKSPACE, OLIVIA);
  expect(server.resendCompanyInvitation).toHaveBeenCalledWith(WORKSPACE, INVITATION);
});

describe('Scenario: Refused', () => {
  // SAFETY: mutation check: removed `await platformOperator('company.people')` from each action -> this test failed for that action
  it('a Sales operator, or a workspace admin, gets 403 from either action and nothing is sent', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(help()).rejects.toThrow('403');
    await expect(again()).rejects.toThrow('403');
    expect(server.sendSignInHelp).not.toHaveBeenCalled();
    expect(server.resendCompanyInvitation).not.toHaveBeenCalled();
  });

  it('a 403 from the server check is passed on, not answered as a failure', async () => {
    server.sendSignInHelp.mockRejectedValueOnce(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(help()).rejects.toThrow('403');
  });
});

describe('Scenario: One workspace only', () => {
  it('a member or an invitation that is not of that workspace answers not found', async () => {
    server.sendSignInHelp.mockRejectedValueOnce(new WorkspaceError('not_found'));
    expect(await help()).toEqual({ ok: false, error: 'gone' });
    server.resendCompanyInvitation.mockRejectedValueOnce(new WorkspaceError('invitation_invalid'));
    expect(await again()).toEqual({ ok: false, error: 'gone' });
  });

  it('anything that is not an opaque id is not found, and nothing is looked up by it', async () => {
    expect(await helpToSignInAction({ workspaceId: WORKSPACE, userId: 'olivia@example.com' })).toEqual({
      ok: false,
      error: 'gone',
    });
    expect(await resendCompanyInvitationAction({ invitationId: INVITATION })).toEqual({ ok: false, error: 'gone' });
    expect(server.sendSignInHelp).not.toHaveBeenCalled();
    expect(server.resendCompanyInvitation).not.toHaveBeenCalled();
  });
});

it('says when the person had the email within the hour, and when no email is sent here', async () => {
  server.sendSignInHelp.mockResolvedValueOnce('limited');
  expect(await help()).toEqual({ ok: false, error: 'limited' });
  server.resendCompanyInvitation.mockResolvedValueOnce('off');
  expect(await again()).toEqual({ ok: false, error: 'off' });
  for (const refused of ['not_active', 'places_full'] as const) {
    server.resendCompanyInvitation.mockResolvedValueOnce(refused);
    expect(await again()).toEqual({ ok: false, error: refused });
  }
  server.sendSignInHelp.mockResolvedValueOnce('not_active');
  expect(await help()).toEqual({ ok: false, error: 'not_active' });
});

it('an unexpected error logs its type only, never an address', async () => {
  server.sendSignInHelp.mockRejectedValueOnce(new Error('olivia@example.com is not an address'));
  expect(await help()).toEqual({ ok: false, error: 'failed' });
  expect(JSON.stringify(warn.mock.calls)).not.toContain('example.com');
});
