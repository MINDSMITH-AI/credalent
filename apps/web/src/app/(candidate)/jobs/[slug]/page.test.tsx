// @vitest-environment jsdom
import type { PublicJob } from '@credalent/jobs';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import JobPage, { generateMetadata } from './page.tsx';

// #189 and AIV-P5-026: what a job's page tells search engines while a listing waits for a person's decision. The sitemap's
// side is in tests/integration/src/public-jobs.test.ts. Synthetic: Sample Logistics LLC's listing.
const listing: PublicJob = {
  slug: 'logistics-coordinator-3f9a1c0b2d4e',
  title: 'Logistics Coordinator',
  jobType: 'ai_llm_engineering',
  descriptor: 'A logistics company in Jebel Ali',
  location: 'Dubai',
  payBand: null,
  description: 'Applicants pay a AED 200 processing fee.',
  contract: null,
  workPattern: null,
  competencies: [],
  postedAt: new Date('2026-11-12T09:00:00.000Z'),
  applicationsOpenOn: null,
  applicationsCloseOn: null,
};
const findPublicJob = vi.hoisted(() => vi.fn());
vi.mock('@/server/publicJobs', () => ({ getPublicJobs: () => ({ findPublicJob }) }));
vi.mock('@/server/flags', () => ({ candidateSite: () => undefined }));
vi.mock('@/server/seo', () => ({ siteOrigin: () => 'https://credalent.example' }));
vi.mock('@/server/jobCards', () => ({ payLine: async () => '' }));
vi.mock('@/server/jobs', () => ({ getCatalogue: () => ({ getPublishedCatalogue: async () => ({ jobTypes: [] }) }) }));
vi.mock('./jobViewer.ts', () => ({ jobViewer: async () => ({ signedIn: false, profile: null }) }));
vi.mock('./JobDetailView.tsx', () => ({ JobDetailView: () => null }));

async function read(job: PublicJob) {
  findPublicJob.mockResolvedValue({ job, open: true });
  const props = { params: Promise.resolve({ slug: job.slug }) } as never;
  const { container } = render(await JobPage(props));
  return {
    robots: (await generateMetadata(props)).robots,
    posting: container.querySelector('script[type="application/ld+json"]')?.textContent ?? null,
  };
}

describe('a listing that asks applicants to pay is held from search engines until a person decides (#189)', () => {
  // SAFETY: mutation check: `offered` ignored offeredToSearch -> this test failed (the held listing was offered)
  it('is noindex with no JobPosting data while it waits, and offered to them after "No problem"', async () => {
    expect(await read(listing)).toEqual({ robots: { index: false }, posting: null });
    const cleared = await read({ ...listing, searchCleared: true });
    expect(cleared.robots).toBeUndefined();
    expect(JSON.parse(cleared.posting ?? '{}')).toMatchObject({ '@type': 'JobPosting', title: listing.title });
  });
});

// AIV-P1-785 (F150): the public link of a job taken down. A job never public is null here and stays the 404; the read that
// keeps the two apart is in tests/integration/src/public-jobs.test.ts.
it('a closed job says it is closed, shows nothing else about it and is not offered to search engines', async () => {
  findPublicJob.mockResolvedValue({ open: false });
  const props = { params: Promise.resolve({ slug: listing.slug }) } as never;
  const { container } = render(await JobPage(props));
  expect(container.querySelector('h1')?.textContent).toBe('This job is closed');
  expect(container.textContent).not.toContain(listing.title);
  expect(await generateMetadata(props)).toEqual({ title: 'This job is closed', robots: { index: false } });
  findPublicJob.mockResolvedValue(null);
  expect(await generateMetadata(props)).toEqual({ title: 'Job not found' });
  await expect(JobPage(props)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
});
