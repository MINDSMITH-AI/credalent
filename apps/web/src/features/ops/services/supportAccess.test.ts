import { SupportAccessError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { askAccess, askAccessFromRequest, takeBackAccess } from './supportAccess.ts';

// AIV-P5-060: the console's support access actions, called directly.
const ID = '0190d4a2-0000-7000-8000-00000000c001';
const operator = vi.fn<() => Promise<unknown>>();
const server = vi.hoisted(() => ({
  askSupportAccess: vi.fn(),
  askSupportAccessFromRequest: vi.fn(),
  takeBackSupportAccess: vi.fn(),
}));
const warn = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@credalent/observability', () => ({ log: { warn } }));
vi.mock('@/server/operator', () => ({ platformOperator: () => operator(), ...server }));

beforeEach(() => {
  vi.resetAllMocks();
  operator.mockResolvedValue({ userId: ID });
});

it('asks from a workspace or a request, and takes back', async () => {
  expect(await askAccess({ workspaceId: ID, reason: ' Ticket 4418 ' })).toEqual({});
  expect(server.askSupportAccess).toHaveBeenCalledWith(ID, 'Ticket 4418');
  await askAccessFromRequest({ requestId: ID, reason: 'Ticket 4418' });
  expect(server.askSupportAccessFromRequest).toHaveBeenCalledWith(ID, 'Ticket 4418');
  await takeBackAccess(ID);
  expect(server.takeBackSupportAccess).toHaveBeenCalledWith(ID);
});

it('a signed-in person who is not an operator gets 403 and nothing is asked', async () => {
  operator.mockRejectedValue(new Error('403'));
  await expect(askAccess({ workspaceId: ID, reason: 'r' })).rejects.toThrow('403');
  await expect(askAccessFromRequest({ requestId: ID, reason: 'r' })).rejects.toThrow('403');
  await expect(takeBackAccess(ID)).rejects.toThrow('403');
  expect(server.askSupportAccess).not.toHaveBeenCalled();
  expect(server.takeBackSupportAccess).not.toHaveBeenCalled();
});

describe('refusals', () => {
  it('an empty reason sends nothing', async () => {
    expect(await askAccess({ workspaceId: ID, reason: '  ' })).toEqual({ error: 'reason_required' });
    expect(server.askSupportAccess).not.toHaveBeenCalled();
  });

  it('a second open request is said, and an unexpected error logs its type only, never the reason', async () => {
    server.askSupportAccess.mockRejectedValueOnce(new SupportAccessError('already_open'));
    expect(await askAccess({ workspaceId: ID, reason: 'Ticket 4418' })).toEqual({ error: 'already_open' });
    server.askSupportAccess.mockRejectedValueOnce(new Error('Ticket 4418'));
    expect(await askAccess({ workspaceId: ID, reason: 'Ticket 4418' })).toEqual({ error: 'failed' });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('4418');
  });
});
