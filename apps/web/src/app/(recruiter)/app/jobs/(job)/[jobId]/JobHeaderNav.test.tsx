// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobHeaderView } from '@/features/job-header/domain/jobHeader.ts';
import { SCORECARD_LOST } from '@/features/job-header/domain/scorecardLost.ts';
import type { ApplicationLinksView } from '@/features/application-links';
import { JobHeaderNav } from './JobHeaderNav.tsx';

// AIV-P1-725: the job header of a closed job, and the close day "Reopen job" asks for. Synthetic cast and ids only.
const JOB = '0190d4a2-0000-7000-8000-000000000725';
const closeJob = vi.hoisted(() => vi.fn());
const loadUndecided = vi.hoisted(() => vi.fn());
const query = vi.hoisted(() => ({ value: '' }));
vi.mock('@/features/job-header/services/closeJob.ts', () => ({ closeJob }));
vi.mock('@/features/job-header/services/undecided.ts', () => ({ loadUndecided }));
vi.mock('@/features/job-header/services/changeHiringOwner.ts', () => ({ changeHiringOwner: vi.fn() }));
vi.mock('@/features/job-header/services/editDetails.ts', () => ({ editJobDetails: vi.fn() }));
vi.mock('@/features/job-header/services/hideFromCandidates.ts', () => ({ hideFromCandidates: vi.fn() }));
vi.mock('@/features/add-applicants', () => ({
  AddApplicantsDialog: () => null,
  useAddApplicantsController: () => ({}),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(query.value),
  useSelectedLayoutSegment: () => 'candidates',
  useSelectedLayoutSegments: () => ['candidates'],
  usePathname: () => `/app/jobs/${JOB}/candidates`,
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  closeJob.mockReset();
  loadUndecided.mockResolvedValue({ applicationIds: [] });
  query.value = '';
});
afterEach(cleanup);

const view = (more: Partial<JobHeaderView>): JobHeaderView => ({
  jobId: JOB,
  title: 'Senior AI Engineer',
  description: 'Synthetic.',
  team: null,
  location: null,
  workPattern: null,
  nextDeadline: null,
  applicationsOpenOn: null,
  applicationsCloseOn: null,
  seniority: null,
  facts: null,
  applications: null,
  published: false,
  hidden: false,
  hiringOwner: 'Hassan Barakat',
  client: null,
  assessed: 0,
  closed: true,
  ownerChange: { currentUserId: 'u1', options: [{ userId: 'u2', name: 'Huda Al Mansoori' }] },
  rubric: { approved: true, latest: 'approved' },
  calibration: null,
  stages: [],
  ...more,
});
const show = (more: Partial<JobHeaderView> = {}, applyLinks: ApplicationLinksView | null = null) =>
  render(
    <IntlProvider {...intl}>
      <JobHeaderNav view={view(more)} canImport applyLinks={applyLinks} invitedOwner={null} switcherJobs={[]} />
    </IntlProvider>,
  );
const day = () => screen.getByLabelText<HTMLInputElement>('Applications close');

describe('Scenario: A closed job does not offer the actions', () => {
  it('hides "Change hiring owner" and "Edit job details" and says it is closed; a reopened one offers them again', () => {
    show();
    expect(screen.queryByRole('button', { name: /hiring owner/i })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit job details' })).toBeNull();
    expect(screen.getByText('This job is closed. Reopen it to make changes.')).toBeTruthy();
    cleanup();
    show({ closed: false });
    expect(screen.getByRole('button', { name: /hiring owner/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit job details' })).toBeTruthy();
  });
});

describe('A scorecard change refused because the job is closed (AIV-P1-766)', () => {
  const LOST = 'Your last changes to the scorecard were not saved.';
  it('the page it lands on says so beside the closed banner, and the note takes the focus', () => {
    query.value = SCORECARD_LOST.split('?')[1] ?? '';
    show();
    expect(screen.getByText('This job is closed. Reopen it to make changes.')).toBeTruthy();
    expect(document.activeElement?.textContent).toContain(LOST);
  });

  it.each([
    ['any other closed-job refusal', '', true],
    ['another value', 'lost=1', true],
    ['an open job', 'lost=scorecard', false],
  ])('says nothing for %s', (_case, search, closed) => {
    query.value = search;
    show({ closed });
    expect(screen.queryByText(LOST)).toBeNull();
  });
});

describe('Scenario: Reopening asks for the applications close day', () => {
  it('starts empty when the old day is past, says why a past day is refused, and confirms with the new one', async () => {
    show({ applicationsCloseOn: '2026-12-01', applications: { state: 'closed', day: '2026-12-01' } });
    await userEvent.click(screen.getByRole('button', { name: 'Reopen job' }));
    expect(screen.getByLabelText(/Why is the job reopening/)).toBeTruthy();
    expect(screen.queryByLabelText('Applications open')).toBeNull();
    expect(day().value).toBe('');

    await userEvent.type(screen.getByLabelText(/Why is the job reopening/), 'One more place');
    closeJob.mockResolvedValueOnce({ ok: false, error: 'dayPast' });
    await userEvent.type(day(), '2026-12-01');
    await userEvent.click(screen.getByRole('button', { name: 'Reopen job' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Choose a closing day that is today or later.');
    expect(day().getAttribute('aria-invalid')).toBe('true');

    closeJob.mockResolvedValueOnce({ ok: true });
    await userEvent.clear(day());
    await userEvent.type(day(), '2027-01-31');
    await userEvent.click(screen.getByRole('button', { name: 'Reopen job' }));
    expect(closeJob).toHaveBeenLastCalledWith({
      jobId: JOB,
      reopen: true,
      reason: 'One more place',
      applicationsCloseOn: '2027-01-31',
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('starts from a close day still to come', async () => {
    show({ applicationsCloseOn: '2027-01-31', applications: { state: 'open', day: '2027-01-31' } });
    await userEvent.click(screen.getByRole('button', { name: 'Reopen job' }));
    expect(day().value).toBe('2027-01-31');
  });

  it('closing asks for no day', async () => {
    show({ closed: false });
    await userEvent.click(screen.getByRole('button', { name: 'Close job' }));
    expect(screen.queryByLabelText('Applications close')).toBeNull();
  });
});

const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => `0190d4a2-0000-7000-9000-${String(i).padStart(12, '0')}`);

describe('Scenario: Closing a job names who still waits (AIV-P1-785, F149)', () => {
  it('says 6 people have not been told and links to messaging them; it messages nobody by itself', async () => {
    loadUndecided.mockResolvedValue({ applicationIds: ids(6) });
    show({ closed: false });
    await userEvent.click(screen.getByRole('button', { name: 'Close job' }));
    expect(
      await screen.findByText(
        /6 people on this job have no final answer recorded and have not been told one\. Closing messages nobody/,
      ),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Message these 6 people first' }).getAttribute('href')).toBe(
      `/app/jobs/${JOB}/message?selected=${ids(6).join(',')}`,
    );
    expect(closeJob).not.toHaveBeenCalled();
  });

  it('offers the first 50 of more, says when everyone has a decision, and when it could not check', async () => {
    loadUndecided.mockResolvedValueOnce({ applicationIds: ids(60) });
    show({ closed: false });
    await userEvent.click(screen.getByRole('button', { name: 'Close job' }));
    const link = await screen.findByRole('link', { name: 'Message the first 50 people first' });
    expect(link.getAttribute('href')?.split(',')).toHaveLength(50);
    cleanup();
    loadUndecided.mockResolvedValueOnce({ applicationIds: [] });
    show({ closed: false });
    await userEvent.click(screen.getByRole('button', { name: 'Close job' }));
    expect(await screen.findByText('Everyone on this job has a final answer recorded.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Message/ })).toBeNull();
    cleanup();
    loadUndecided.mockResolvedValueOnce(null);
    show({ closed: false });
    await userEvent.click(screen.getByRole('button', { name: 'Close job' }));
    expect(await screen.findByText(/We could not check who still waits/)).toBeTruthy();
  });
});

describe('Reopening says whether the job goes public again (AIV-P1-785, F151)', () => {
  const links = { direct: null } as unknown as ApplicationLinksView;
  it.each([
    [{}, 'It goes back on the public Jobs page, where anyone can apply while applications are open.'],
    [{ client: 'Falcon Pay' }, /while applications are open, unless its text names the client\./],
    [{ hidden: true }, 'It stays off the public Jobs page, because it is hidden from candidates.'],
    [{ rubric: { approved: false, latest: null } }, /until its scoring guide is approved/],
  ])('%o', async (more, line) => {
    show(more, links);
    await userEvent.click(screen.getByRole('button', { name: 'Reopen job' }));
    expect(screen.getByText(line)).toBeTruthy();
  });

  it('says nothing of it while the candidate site is closed', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Reopen job' }));
    expect(screen.queryByText(/public Jobs page/)).toBeNull();
  });
});
