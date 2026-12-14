// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BackLink } from './BackLink.tsx';

// AIV-P1-495: the not-found page's way back is absolute, built from the failed address's params. Synthetic id only.
const JOB = '0190d4a2-0000-7000-8000-00000000j001';
const fake = vi.hoisted(() => ({ params: {} as Record<string, string> }));
vi.mock('next/navigation', () => ({ useParams: () => fake.params }));

afterEach(cleanup);
const link = () => screen.getByRole('link', { name: 'Back to Decision' }).getAttribute('href');

describe('BackLink', () => {
  // SAFETY: mutation check: used `href` as given, `:jobId` unresolved -> both tests failed
  it('puts the job of the failed address into an absolute address, whatever the depth of that address', () => {
    fake.params = { jobId: JOB, packId: 'unknown' };
    render(<BackLink href="/app/jobs/:jobId/pack">Back to Decision</BackLink>);
    expect(link()).toBe(`/app/jobs/${JOB}/pack`);
  });

  it('goes to the desk when the address has no such param', () => {
    fake.params = {};
    render(<BackLink href="/app/jobs/:jobId/pack">Back to Decision</BackLink>);
    expect(link()).toBe('/app');
  });
});
