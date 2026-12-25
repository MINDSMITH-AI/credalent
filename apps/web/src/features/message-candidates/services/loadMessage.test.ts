import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMessageAccess } from './loadMessage.ts';

// Synthetic ids only; the page's own read runs against PostgreSQL in tests/e2e/src/message-candidates.spec.ts.
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const APPLICATION = '0190d4a2-0000-7000-8000-00000000a001';
const ELSEWHERE = '0190d4a2-0000-7000-8000-00000000a0ff';
const PACK = '0190d4a2-0000-7000-8000-00000000b001';
const ctx = { role: 'recruiter' };
const fake = vi.hoisted(() => ({
  job: vi.fn(),
  authorize: vi.fn(),
  list: vi.fn(),
  packs: vi.fn(),
  pack: vi.fn(),
  contacts: vi.fn(),
  emails: vi.fn(),
}));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }),
  getWorkspaces: () => ({ authorize: fake.authorize }),
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob: fake.job }) }));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: fake.list }) }));
vi.mock('@/server/decisions', () => ({ getDecisions: () => ({ listPacks: fake.packs, getPack: fake.pack }) }));
vi.mock('@/server/people', () => ({ getCandidates: () => ({ contactEmails: fake.contacts }) }));
vi.mock('@/server/notifications', () => ({ emailsByCause: fake.emails, outboundOn: vi.fn(), senderFor: vi.fn() }));
vi.mock('./recipients.ts', () => ({ recorderOf: vi.fn(), roundOf: vi.fn(), translator: vi.fn() }));

const open = () => {
  fake.job.mockResolvedValue({ id: JOB, clientId: null });
  fake.list.mockResolvedValue([{ applicationId: APPLICATION, personId: 'p1' }]);
};

afterEach(() => {
  vi.resetAllMocks();
  ctx.role = 'recruiter';
});

describe('loadMessageAccess (AIV-P1-709)', () => {
  // SAFETY: mutation check: loadMessageAccess on loadMessage's own read -> this test failed
  it('is ok for the job and its applicants, reading no contact, email or unnamed pack', async () => {
    open();
    expect(await loadMessageAccess(JOB, {})).toBe('ok');
    expect(await loadMessageAccess(JOB, { selected: APPLICATION })).toBe('ok');
    for (const read of [fake.packs, fake.pack, fake.contacts, fake.emails]) expect(read).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped the applicant check, then the pack's job check, then let a missing pack through
  // (`named && named.jobId !== job.id`) -> this test failed each time
  it('is not found for a malformed address, a missing pack, or an application or a pack of another job', async () => {
    expect(await loadMessageAccess(JOB, { selected: 'sara' })).toBe('notFound');
    expect(fake.job).not.toHaveBeenCalled();
    open();
    expect(await loadMessageAccess(JOB, { selected: `${APPLICATION},${ELSEWHERE}` })).toBe('notFound');
    fake.pack.mockResolvedValue({ jobId: 'another-job' });
    expect(await loadMessageAccess(JOB, { pack: PACK })).toBe('notFound');
    fake.pack.mockResolvedValue(null);
    expect(await loadMessageAccess(JOB, { pack: PACK })).toBe('notFound');
    fake.pack.mockResolvedValue({ jobId: JOB });
    expect(await loadMessageAccess(JOB, { pack: PACK })).toBe('ok');
  });

  // SAFETY: mutation check: dropped the authorize call -> this test failed (the applicants were read)
  it('refuses a hiring owner without the job, and a member who may not message, before any applicant is read', async () => {
    fake.job.mockResolvedValue(null);
    ctx.role = 'hiring_owner';
    expect(await loadMessageAccess(JOB, {})).toBe('forbidden');
    open();
    fake.authorize.mockRejectedValue(new Error('refused'));
    await expect(loadMessageAccess(JOB, {})).rejects.toThrow('refused');
    expect(fake.list).not.toHaveBeenCalled();
  });
});
