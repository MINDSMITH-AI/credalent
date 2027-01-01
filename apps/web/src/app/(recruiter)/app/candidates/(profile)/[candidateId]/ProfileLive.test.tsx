// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps, ReactNode } from 'react';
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
  CandidateProfile: ({
    actions,
    planNext,
    banner,
    retry,
  }: {
    actions: { interview: { href: string } | null; nextRound: { round: number } | null };
    planNext: ReactNode;
    banner: ReactNode;
    retry: { onRetry: (target: object) => void };
  }) => (
    <>
      {actions.interview && <a href={actions.interview.href}>Open scorecard</a>}
      {actions.nextRound && <p>Next: {actions.nextRound.round}</p>}
      <button onClick={() => retry.onRetry({})}>Re-assess</button>
      {planNext}
      {banner}
    </>
  ),
}));

const plan = vi.hoisted(() => vi.fn());
vi.mock('@/features/interviews/services/planNextRound.ts', () => ({ planNextRound: plan }));

const retryCv = vi.hoisted(() => vi.fn());
vi.mock('@/features/evidence-profile/services/retryCv.ts', () => ({ retryCv }));
const request = vi.hoisted(() => ({ status: 'idle' }));
vi.mock('@/features/evidence-requests/hooks/useEvidenceRequestController.ts', () => ({
  useEvidenceRequestController: () => ({ status: request.status, people: [], onOpen: vi.fn() }),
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

it('AIV-P1-784: the round to plan reaches the summary and its button, and planning it says where to give it a time', async () => {
  plan.mockResolvedValue('planned');
  const nextRound = { interviewId: INTERVIEW, after: 1, round: 2, name: null };
  const props = {
    profile: { jobId: 'j1', jobTitle: 'Senior AI Engineer', name: 'Huda Al Mansoori', cv: null, applicationId: 'a1' },
    candidateId: PERSON,
    next: { row: null, rows: [], packs: [], offers: {}, interview: null, nextRound },
  } as unknown as ComponentProps<typeof ProfileLive>;
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <ProfileLive {...props} />
    </IntlProvider>,
  );
  expect(screen.getByText('Next: 2')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Plan Round 2' }));
  expect(plan).toHaveBeenCalledWith(INTERVIEW);
  expect((await screen.findByRole('link', { name: 'Schedule it' })).getAttribute('href')).toBe(
    '/app/jobs/j1/interviews',
  );
});

// AIV-P1-800. SAFETY: mutation check: passed the plain `retry` -> this test failed (queued on the first press)
it('a person named since their CV stopped is assessed only after the preview is confirmed', async () => {
  retryCv.mockResolvedValue({ ok: true });
  const cv = { state: 'needs_name', named: true, retry: { kind: 'reassess', candidateId: PERSON, jobId: 'j1' } };
  const props = {
    profile: { jobId: 'j1', jobTitle: 'Product Owner', name: 'Huda Al Mansoori', cv, applicationId: 'a1' },
    candidateId: PERSON,
    next: { row: null, rows: [], packs: [], offers: {}, interview: null },
  } as unknown as ComponentProps<typeof ProfileLive>;
  render(
    <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
      <ProfileLive {...props} />
    </IntlProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Re-assess' }));
  expect(screen.getByRole('dialog').textContent).toContain('Huda Al Mansoori');
  expect(retryCv).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Assess fully' }));
  expect(retryCv).toHaveBeenCalledExactlyOnceWith({ kind: 'reassess', candidateId: PERSON, jobId: 'j1' });
});

// AIV-P1-801, R26: the page's own "Draft" chip stood above "Evidence request sent" until it was read again.
it('a request just sent by link no longer reads "Draft"', async () => {
  request.status = 'idle';
  const props = {
    profile: { jobId: 'j1', jobTitle: 'Senior AI Engineer', name: 'Layla Haddad', cv: null, applicationId: 'a1' },
    candidateId: PERSON,
    next: { row: null, rows: [], packs: [], offers: {}, interview: null },
    requestStatus: { state: 'draft', notDelivered: null },
  } as unknown as ComponentProps<typeof ProfileLive>;
  const intl = await intlConfig('en', 'Asia/Dubai');
  const page = (p = props) => (
    <IntlProvider {...intl}>
      <ProfileLive {...p} />
    </IntlProvider>
  );
  const { rerender } = render(page());
  expect(screen.getByText('Draft')).toBeTruthy();
  request.status = 'sent';
  rerender(page());
  expect(screen.queryByText('Draft')).toBeNull();
  // The page read again with the sent request.
  rerender(page({ ...props, requestStatus: { state: 'sentByLink', notDelivered: null } } as unknown as typeof props));
  expect(screen.getByText('Sent by link')).toBeTruthy();
});
