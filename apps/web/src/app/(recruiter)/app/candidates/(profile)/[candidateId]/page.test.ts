import { describe, expect, it, vi } from 'vitest';
import CandidateProfilePage from './page.tsx';

const fake = vi.hoisted(() => ({ roles: vi.fn() }));
vi.mock('next/navigation', async (actual) => ({
  ...(await actual<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('notFound');
  },
}));
vi.mock('@/features/evidence-profile/services/loadHistory.ts', () => ({ loadHistory: vi.fn(), loadRoles: fake.roles }));

const PERSON = '0190d4a2-0000-7000-8000-000000000001';
const open = (candidateId: string) =>
  CandidateProfilePage({ params: Promise.resolve({ candidateId }), searchParams: Promise.resolve({}) } as never);

// AIV-P1-495: an address with no job asks which one, from the jobs this member may see; none is a 404.
describe('a candidate profile with no job in the address', () => {
  it('asks which job', async () => {
    const jobs = [{ jobId: 'job-1', title: 'Senior AI Engineer' }];
    fake.roles.mockResolvedValue({ jobs });
    expect(((await open(PERSON)) as { props: { jobs: unknown } }).props.jobs).toBe(jobs);
  });

  it('is not found for a person with no job this member sees, or an id that is not one', async () => {
    fake.roles.mockResolvedValue({ jobs: [] });
    await expect(open(PERSON)).rejects.toThrow('notFound');
    await expect(open('sara')).rejects.toThrow('notFound');
  });
});
