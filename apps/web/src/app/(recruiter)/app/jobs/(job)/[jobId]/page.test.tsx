import { describe, expect, it, vi } from 'vitest';
import JobPage from './page.tsx';

// AIV-P1-782: where a job opens. The layout answers for a job the member cannot see.
const fake = vi.hoisted(() => ({ job: vi.fn(), redirect: vi.fn() }));
vi.mock('./loadJob.ts', () => ({ loadJob: fake.job }));
vi.mock('./metadata.ts', () => ({ jobPageMetadata: () => undefined }));
vi.mock('next/navigation', () => ({ redirect: fake.redirect }));

describe('Scenario: a job at the ranking stage is opened', () => {
  it.each([
    ['approved', { header: { approved: {} } }, '/app/jobs/j1/candidates'],
    ['not approved', { header: { approved: null } }, '/app/jobs/j1/rubric'],
  ])('its scoring guide %s', async (_, job, href) => {
    fake.job.mockResolvedValue(job);
    await JobPage({ params: Promise.resolve({ jobId: 'j1' }), searchParams: Promise.resolve({}) });
    expect(fake.redirect).toHaveBeenLastCalledWith(href);
  });
});
