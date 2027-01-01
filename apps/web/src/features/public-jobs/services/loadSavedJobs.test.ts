import type { PublicJob } from '@credalent/jobs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SAVED } from '../domain/jobs-list.ts';
import { loadSavedJobs } from './loadSavedJobs.ts';

const listPublicJobs = vi.fn();
vi.mock('@/server/flags', () => ({ candidateSite: () => {} }));
vi.mock('@/server/publicJobs', () => ({ getPublicJobs: () => ({ listPublicJobs }) }));
vi.mock('@/server/jobs', () => ({ getCatalogue: () => ({ getPublishedCatalogue: async () => ({ jobTypes: [] }) }) }));

const job = (slug: string): PublicJob => ({
  slug,
  title: slug,
  jobType: 'sales',
  descriptor: 'A property brokerage',
  location: 'Dubai',
  payBand: null,
  description: 'Sell homes.',
  contract: null,
  workPattern: null,
  competencies: [],
  postedAt: new Date(),
  applicationsOpenOn: null,
  applicationsCloseOn: null,
});

beforeEach(() => {
  listPublicJobs.mockReset().mockResolvedValue([job('open-1'), job('open-2')]);
});

describe('loadSavedJobs (AIV-P1-802)', () => {
  it('answers with the list cards of the slugs still open, and none for the rest', async () => {
    const found = await loadSavedJobs(['open-2', 'closed-1']);
    expect(found.map((card) => card.slug)).toEqual(['open-2']);
    expect(found[0]?.preview).toEqual({ description: 'Sell homes.', competencies: [] });
  });

  it.each([
    ['not a list', 'open-1'],
    ['not a slug', ['Not A Slug']],
    ['too long', ['a'.repeat(101)]],
    ['too many', Array.from({ length: MAX_SAVED + 1 }, (_, i) => `job-${i}`)],
  ])('refuses input that is %s, reading nothing', async (_, input) => {
    await expect(loadSavedJobs(input)).rejects.toThrow();
    expect(listPublicJobs).not.toHaveBeenCalled();
  });
});
