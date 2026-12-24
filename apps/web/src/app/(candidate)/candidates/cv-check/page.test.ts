import { describe, expect, it, vi } from 'vitest';
import CvCheckPage from './page.tsx';

vi.mock('@/server/flags', () => ({ candidateSite: () => undefined }));
vi.mock('@/server/publicJobs', () => ({
  getPublicJobs: () => ({
    listPublicJobs: async () => [
      { slug: 'qa-automation-engineer-000000000001', title: 'QA Automation Engineer' },
      { slug: 'senior-ai-engineer-000000000002', title: 'Senior AI Engineer' },
    ],
  }),
}));
vi.mock('./CvCheckView.tsx', () => ({ CvCheckView: () => null }));

const chosen = async (job?: string) =>
  (await CvCheckPage({ searchParams: Promise.resolve(job ? { job } : {}) } as never)).props.job;

// AIV-P3-011: a job page links the check as `?job=<slug>`.
describe('the CV check page', () => {
  it('preselects the job it was linked from, and the first open job otherwise', async () => {
    expect(await chosen('senior-ai-engineer-000000000002')).toBe('senior-ai-engineer-000000000002');
    expect(await chosen('no-such-job')).toBe('qa-automation-engineer-000000000001');
    expect(await chosen()).toBe('qa-automation-engineer-000000000001');
  });
});
