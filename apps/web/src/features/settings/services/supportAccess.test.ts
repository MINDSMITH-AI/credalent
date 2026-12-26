import { SupportAccessError } from '@credalent/workspaces';
import { beforeEach, expect, it, vi } from 'vitest';
import { approveSupportAccess, endSupportAccess, refuseSupportAccess } from './supportAccess.ts';

// AIV-P5-060: the admin's answers. The policy and second factor are the workspace context's (integration tests).
const ID = '0190d4a2-0000-7000-8000-00000000c001';
const actions = vi.hoisted(() => [] as string[]);
const member = vi.hoisted(() => ({ approve: vi.fn(), refuse: vi.fn(), end: vi.fn() }));
const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('404');
  },
}));
vi.mock('@/server/supportAccess', () => ({ getSupportAccess: () => ({ member }) }));
vi.mock('@/server/workspace', () => ({
  workspaceAction: (action: string, handler: (ctx: unknown, input: unknown) => unknown) => {
    actions.push(action);
    return (input: unknown) => handler({}, input);
  },
}));

beforeEach(() => vi.clearAllMocks());

it('declares approving as its own action, refusing and ending as the one that stays open', () => {
  expect(actions).toEqual(['support_access.approve', 'support_access.stop', 'support_access.stop']);
});

it('answers, then reads the whole app again for the banner', async () => {
  expect(await approveSupportAccess({ id: ID })).toEqual({});
  await refuseSupportAccess({ id: ID });
  await endSupportAccess({ id: ID });
  expect(member.approve).toHaveBeenCalledWith({}, ID);
  expect(member.refuse).toHaveBeenCalledWith({}, ID);
  expect(member.end).toHaveBeenCalledWith({}, ID);
  expect(revalidatePath).toHaveBeenCalledWith('/app', 'layout');
});

it('another workspace’s request is a 404; one no longer open says so', async () => {
  member.approve.mockRejectedValueOnce(new SupportAccessError('not_found'));
  await expect(approveSupportAccess({ id: ID })).rejects.toThrow('404');
  member.approve.mockRejectedValueOnce(new SupportAccessError('not_open'));
  expect(await approveSupportAccess({ id: ID })).toEqual({ error: 'not_open' });
});
