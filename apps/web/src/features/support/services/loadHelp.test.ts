import { SupportError } from '@credalent/support';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRequest, loadRequests, openRequest } from './loadHelp.ts';

// AIV-P2-186: what of a request reaches the page. Who may read it is the module's, on PostgreSQL:
// tests/integration/src/support.test.ts. Synthetic cast only (personas.md).

const ID = '0190d4a2-0000-7000-8000-00000000d001';
const JOB = '0190d4a2-0000-7000-8000-00000000c001';
const ctx = vi.hoisted(() => ({ userId: 'layla', role: 'recruiter', tx: {} }));
const found = vi.hoisted(() => ({ get: vi.fn(), list: vi.fn(), getUsers: vi.fn(), getJob: vi.fn() }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: typeof ctx) => unknown) => ({ value: await fn(ctx) }),
}));
vi.mock('@/server/support', () => ({ getSupport: () => ({ get: found.get, list: found.list }) }));
vi.mock('@/server/auth', () => ({ getIdentity: () => ({ getUsers: found.getUsers }) }));
const settleRead = vi.hoisted(() => vi.fn());
vi.mock('@credalent/notifications/composition', () => ({ settleRead }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob: found.getJob }) }));

const at = new Date('2026-11-24T06:00:00Z');
const request = {
  id: ID,
  number: 'CR-2041',
  askerUserId: 'layla',
  assigneeUserId: 'rania',
  title: 'Synthetic title',
  text: 'Synthetic text.',
  status: 'working',
  waiting: true,
  closesAt: null,
  subject: 'broken',
  stuck: 'slow',
  context: { jobId: JOB },
  createdAt: at,
  firstAnsweredAt: new Date('2026-11-24T06:14:00Z'),
  updatedAt: at,
  rating: null,
};
const message = (authorUserId: string, kind: 'member' | 'team') => ({
  id: authorUserId,
  kind,
  authorUserId,
  text: 'Synthetic.',
  createdAt: at,
});

beforeEach(() => {
  vi.clearAllMocks();
  found.get.mockResolvedValue({ request, messages: [message('rania', 'team'), message('omar', 'member')] });
  found.getUsers.mockResolvedValue(
    new Map([
      ['rania', { displayName: 'Rania Khalil', email: 'rania@example.com' }],
      ['omar', { displayName: 'omar@example.com', email: 'omar@example.com' }],
    ]),
  );
  found.getJob.mockResolvedValue({ title: 'QA Automation Engineer' });
});

describe('the request as the page gets it', () => {
  it('names the helper by first name and initial, never anyone’s email or user id', async () => {
    const detail = await loadRequest(ID);
    expect(detail?.helper).toBe('Rania K');
    expect(detail?.messages.map((m) => [m.from, m.author])).toEqual([
      ['you', null],
      ['team', 'Rania K'],
      ['colleague', null],
    ]);
    expect(detail?.firstAnswerMinutes).toBe(14);
    expect(JSON.stringify(detail)).not.toMatch(/example\.com|layla|askerUserId|assigneeUserId/);
  });

  // SAFETY: mutation check: removed `if (opened)` before settleRead -> this test failed
  it('settles the bell when the request is opened, never when it is only read for the page’s metadata', async () => {
    await loadRequest(ID);
    expect(settleRead).not.toHaveBeenCalled();
    await openRequest(ID);
    expect(settleRead).toHaveBeenCalledExactlyOnceWith(
      ctx,
      expect.objectContaining({ subject: 'support_reply', refId: ID }),
    );
    expect(settleRead.mock.invocationCallOrder[0]).toBeLessThan(found.get.mock.invocationCallOrder[1] ?? 0);
  });

  // SAFETY: mutation check: removed the ForbiddenError catch in jobTitle -> this test failed
  it('leaves out the job for a member who may not open it', async () => {
    found.getJob.mockRejectedValue(new ForbiddenError());
    expect((await loadRequest(ID))?.job).toBeNull();
  });

  it('is nothing for someone else’s request, or an address that is no id', async () => {
    found.get.mockRejectedValue(new SupportError('not_found'));
    expect(await loadRequest(ID)).toBeNull();
    expect(await loadRequest('CR-2041')).toBeNull();
    expect(found.get).toHaveBeenCalledTimes(1);
  });

  it('lists an admin the workspace’s requests and everyone else their own', async () => {
    found.list.mockResolvedValue({ requests: [request], total: 1, page: 1, pageSize: 10 });
    expect((await loadRequests(1))?.rows[0]?.standing).toBe('waiting');
    ctx.role = 'admin';
    await loadRequests(1);
    ctx.role = 'recruiter';
    expect(found.list.mock.calls.map(([, q]) => q.scope)).toEqual(['mine', 'workspace']);
  });
});
