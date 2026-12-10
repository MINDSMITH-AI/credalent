import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-073: the profile's "Emails" read, with the modules replaced. A refusal of the page itself (403, sign-in) is the
// page's answer; any other failure says so in the block; a member who may not message the job's candidates gets none.

const fake = vi.hoisted(() => ({
  authorize: vi.fn(),
  emails: vi.fn(),
  log: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@credalent/observability', () => ({ log: { error: fake.log } }));
vi.mock('next/navigation', () => ({
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: () => ({ authorize: fake.authorize }),
  inActiveWorkspace: async (fn: (ctx: unknown) => Promise<unknown>) => ({ value: await fn({}) }),
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob: async () => ({ id: 'job-1', clientId: null }) }) }));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({ listApplicationsForJob: async () => [{ personId: 'p1' }] }),
}));
vi.mock('@/server/notifications', () => ({ emailsForCandidate: fake.emails }));

const { loadEmails } = await import('./loadEmails.ts');

beforeEach(() => {
  vi.clearAllMocks();
  fake.authorize.mockResolvedValue(undefined);
  fake.emails.mockResolvedValue([
    {
      messageId: 'm1',
      template: 'decision-advance',
      jobId: 'job-1',
      at: new Date('2026-11-18T09:00:00Z'),
      status: 'sent',
    },
  ]);
});

describe('loadEmails', () => {
  it('lists the emails sent about this job, by kind, date and status', async () => {
    expect(await loadEmails('p1', 'job-1')).toEqual([
      { messageId: 'm1', kind: 'advance', at: new Date('2026-11-18T09:00:00Z'), status: 'sent' },
    ]);
  });

  // SAFETY: mutation check: removed unstable_rethrow -> this test failed (resolved 'failed')
  it('lets the page’s own 403 through', async () => {
    fake.emails.mockRejectedValueOnce(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(loadEmails('p1', 'job-1')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  it('says "failed" for any other error, logging its type only', async () => {
    fake.emails.mockRejectedValueOnce(new TypeError('a value that must never be logged'));
    expect(await loadEmails('p1', 'job-1')).toBe('failed');
    expect(fake.log).toHaveBeenCalledWith(
      { area: 'message-candidates', 'error.type': 'TypeError' },
      'emails load failed',
    );
    expect(JSON.stringify(fake.log.mock.calls)).not.toContain('must never');
  });

  it('gives a member refused candidate.message no block at all', async () => {
    fake.authorize.mockRejectedValueOnce(new ForbiddenError());
    expect(await loadEmails('p1', 'job-1')).toBeNull();
    expect(fake.emails).not.toHaveBeenCalled();
  });
});
