// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { encodeOrigin } from '@/features/interviews/domain/origin.ts';
import { ProfileLive } from './ProfileLive.tsx';

// AIV-P1-710 scenario D: the profile's scorecard link says it was opened from this profile. The profile itself is
// tested in CandidateProfile.test.tsx; here it only shows the action it was given.
const PERSON = '0190d4a2-0000-7000-9000-000000000003';
const INTERVIEW = '0190d4a2-0000-7000-9000-000000000060';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/app/candidates/${PERSON}`,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/features/evidence-profile/components/CandidateProfile.tsx', () => ({
  CandidateProfile: ({ actions }: { actions: { interview: { href: string } } }) => (
    <a href={actions.interview.href}>Open scorecard</a>
  ),
}));

afterEach(cleanup);

it('Scenario D: the scorecard link carries the profile it was opened from, an id and no name', async () => {
  const props = {
    profile: { jobId: 'j1', jobTitle: 'Senior AI Engineer', name: 'Sara Al Qahtani', cv: null, applicationId: 'a1' },
    candidateId: PERSON,
    next: { row: null, rows: [], packs: [], offers: {}, interview: { kind: 'open', interviewId: INTERVIEW } },
  } as unknown as ComponentProps<typeof ProfileLive>;
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <ProfileLive {...props} />
    </IntlProvider>,
  );
  expect(screen.getByRole('link', { name: 'Open scorecard' }).getAttribute('href')).toBe(
    `/app/interviews/${INTERVIEW}?from=${encodeOrigin({ kind: 'candidate', personId: PERSON })}`,
  );
});
