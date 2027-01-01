// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { listedOptions } from '@credalent/ui/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { toPeople, type PeopleData } from '../domain/people.ts';
import { People, type PeopleView } from './People.tsx';

// AIV-P1-048: the states the e2e spec does not reach (loading, error, and a person in two jobs, which the e2e seed
// does not have). Synthetic cast only (docs/00-product/personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

type ReadyView = Extract<PeopleView, { status: 'ready' }>;
const asked = vi.fn();
const show = (view: PeopleView) =>
  render(
    <IntlProvider {...intl}>
      <People view={view} onAsk={asked} />
    </IntlProvider>,
  );

const score = (backedScore: number) => ({
  rank: 1,
  backedScore,
  upperBound: backedScore + 16,
  verifiedScore: null,
  skills: [],
  meetsNeed: 4,
  competencyCount: 6,
  confidence: 'High' as const,
  assessedAt: new Date('2026-11-14T08:00:00.000Z'),
  missing: [],
  investigate: [],
  band: null,
});
const sara = (id: string, backed: number) => ({
  id,
  personId: 'p-sara',
  name: 'Sara Al Qahtani',
  stage: 'new' as const,
  score: score(backed),
});
const none = (id: string) => ({ ...sara(id, 0), score: null, noEvidence: true as const });
const data = toPeople([
  { id: 'j-ai', title: 'Senior AI Engineer', rows: [sara('a1', 68)] },
  { id: 'j-be', title: 'Staff Backend Engineer', rows: [sara('a2', 46)] },
]);
const view = (people: PeopleData, over: Partial<ReadyView> = {}): PeopleView => ({
  status: 'ready',
  data: people,
  job: 'all',
  tab: 'all',
  stage: null,
  ofJob: people.people,
  query: '',
  onQueryChange: vi.fn(),
  rows: people.people,
  total: people.people.length,
  page: 0,
  pages: 1,
  onPage: vi.fn(),
  onTabChange: vi.fn(),
  onJobChange: vi.fn(),
  ...over,
});
const ready = () => view(data);

describe('People', () => {
  it('says it is loading', () => {
    show({ status: 'loading' });
    expect(screen.getByRole('status').textContent).toContain('Loading candidates…');
  });

  it('says a failed read failed, and retries', async () => {
    const onRetry = vi.fn();
    show({ status: 'error', onRetry });
    expect(screen.getByRole('alert').textContent).toContain('We could not load your candidates. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('shows the empty state with "Add a job" and no tabs', () => {
    show(view({ jobs: [], live: {}, people: [] }));
    expect(screen.getByText('No one in a live process yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add a job' }).getAttribute('href')).toBe('/app/jobs/new');
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('AIV-P1-527: a live job Candidates leaves out (a closed job, say) is counted, never explained, and a chip with nothing to open is plain', async () => {
    const [base] = data.people;
    if (!base) throw new Error('no row');
    show(
      view(data, {
        rows: [
          { ...base, liveJobs: 3 },
          { ...base, personId: 'p-lone', others: [], liveJobs: 2 },
        ],
      }),
    );
    const [first, lone] = screen.getAllByRole('row').slice(1);
    await userEvent.click(within(first as HTMLElement).getByText('In 3 jobs'));
    expect(within(first as HTMLElement).getByText('1 more job')).toBeTruthy();
    expect((lone as HTMLElement).querySelector('details')).toBeNull();
    expect(within(lone as HTMLElement).getByText('In 2 jobs')).toBeTruthy();
  });

  it('lists a person in two jobs once, with "In 2 jobs" opening the other job', async () => {
    show(ready());
    const row = screen.getByRole('row', { name: /Sara Al Qahtani/ });
    expect(within(row).getByText('Senior AI Engineer')).toBeTruthy();
    expect(within(row).getByRole('link', { name: 'Sara Al Qahtani' }).getAttribute('href')).toBe(
      '/app/candidates/p-sara?job=j-ai',
    );
    expect(within(row).getByRole('link', { name: 'Open Sara Al Qahtani' }).getAttribute('href')).toBe(
      '/app/candidates/p-sara?job=j-ai',
    );
    await userEvent.click(within(row).getByText('In 2 jobs'));
    expect(
      within(row).getByText('Staff Backend Engineer · New · 46 of 100 backed by evidence · up to 62 if claims hold'),
    ).toBeTruthy();
    const jobs = screen.getByRole('combobox', { name: /Job/ });
    expect(await listedOptions(userEvent, jobs)).toContain('Staff Backend Engineer (1)');
  });

  it('AIV-P1-776: a row with nothing cited says it is not yet scored, never 0, on its own job and another', async () => {
    const people = toPeople([
      { id: 'j-ai', title: 'Senior AI Engineer', rows: [none('a1')] },
      { id: 'j-be', title: 'Staff Backend Engineer', rows: [none('a2')] },
    ]);
    const { container } = show(view(people));
    const row = screen.getByRole('row', { name: /Sara Al Qahtani/ });
    expect(row.textContent).toContain('Not yet scored');
    expect(row.textContent).toContain('No evidence to score yet');
    expect(row.textContent).not.toContain('of 100');
    await userEvent.click(within(row).getByText('In 2 jobs'));
    expect(within(row).getByText('Staff Backend Engineer · New · Not yet scored')).toBeTruthy();
    within(row).getByRole('link', { name: 'Request evidence, Sara Al Qahtani' }).focus();
    expect(document.activeElement?.getAttribute('href')).toBe('/app/candidates/p-sara?job=j-ai');
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('AIV-P1-776: a job with nothing cited where the person is chosen for interview is said without opening', () => {
    const people = toPeople([
      { id: 'j-ai', title: 'Senior AI Engineer', rows: [sara('a1', 68)] },
      { id: 'j-be', title: 'Staff Backend Engineer', rows: [{ ...none('a2'), stage: 'interview' as const }] },
    ]);
    show(view(people));
    const row = screen.getByRole('row', { name: /Sara Al Qahtani/ });
    expect(row.textContent).toContain('68');
    const lines = within(row).getAllByText(/^Staff Backend Engineer · .* · Not yet scored$/);
    expect(lines.some((line) => !line.closest('details'))).toBe(true);
  });

  // AIV-P1-332 "Next step by stage": a real step as a link, never a "Not yet available" chip.
  it.each([
    [
      'a held Round 1',
      {
        stage: 'interview',
        interview: { id: 'i1', round: 1, roundName: null, status: 'completed', scheduledAt: null, today: false },
      },
      'Record Round 1 decision',
      '/app/jobs/j-ai/pack',
    ],
    [
      'a booked Round 2',
      {
        stage: 'round2_shortlist',
        interview: { id: 'i2', round: 2, roundName: null, status: 'scheduled', scheduledAt: null, today: false },
      },
      'Open Round 2',
      '/app/interviews/i2',
    ],
    [
      'ranked, strong enough to meet',
      { score: { ...score(80), verifiedScore: 60 } },
      'Choose for interview',
      '/app/jobs/j-ai/candidates?invite=a1',
    ],
    ['ranked, thin evidence', {}, 'Request evidence', '/app/candidates/p-sara?job=j-ai'],
  ] as const)('%s: "%s"', (_, over, action, href) => {
    const people = toPeople([{ id: 'j-ai', title: 'Senior AI Engineer', rows: [{ ...sara('a1', 20), ...over }] }]);
    show(view(people));
    const row = screen.getByRole('row', { name: /Sara Al Qahtani/ });
    expect(
      within(row)
        .getByRole('link', { name: `${action}, Sara Al Qahtani` })
        .getAttribute('href'),
    ).toBe(href);
    expect(row.textContent).not.toContain('Not yet available');
  });

  // SAFETY: mutation check: dropped the anyNext filter from People's columns -> this test failed (an empty column)
  it('draws no Next step column when no row has a step', () => {
    const people = toPeople([
      { id: 'j-ai', title: 'Senior AI Engineer', rows: [{ ...sara('a1', 20), stage: 'not_advanced' }] },
    ]);
    show(view(people));
    expect(screen.queryByRole('columnheader', { name: 'Next step' })).toBeNull();
  });

  it("counts the status tabs and the pipeline from the job's people", () => {
    show(ready());
    expect(screen.getByRole('radio', { name: 'All 1' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Awaiting evidence 1' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Ready 0' })).toBeTruthy();
    const pipeline = screen.getByText('Hired').closest('ol') as HTMLElement;
    expect(within(pipeline).getByText('New').parentElement?.textContent).toContain('1');
    // The counts carry their basis (AGENTS.md 1.7), and the list can be searched by name.
    expect(screen.getByText('Observed')).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Search by name' })).toBeTruthy();
    expect(within(pipeline).getByText('Hired').parentElement?.textContent).toContain('0');
    expect(screen.getByRole('button', { name: 'Who has been waiting longest?' })).toBeTruthy();
  });

  // AIV-P1-799 (R1)
  it('reads a hired person as hired: counted in the pipeline, with no next step', () => {
    show(
      view(
        toPeople([
          {
            id: 'j-ai',
            title: 'Senior AI Engineer',
            rows: [{ ...sara('a1', 68), stage: 'round2_shortlist', hired: true }],
          },
        ]),
      ),
    );
    const pipeline = screen.getByRole('link', { name: /Hired/ });
    expect(pipeline.textContent).toContain('1');
    expect(screen.getByRole('cell', { name: 'Hired' })).toBeTruthy();
    expect(screen.queryByText(/Schedule Round/)).toBeNull();
  });

  // AIV-P1-799 (R34). mutation check: rendered the step as its link, as it was -> this test failed
  it('"Schedule Round 2" plans the round the person was advanced to, in one press', async () => {
    const onPlan = vi.fn();
    const interview = {
      id: 'i-1',
      round: 1,
      roundName: null,
      status: 'completed',
      scheduledAt: null,
      today: false,
    } as const;
    const people = toPeople([
      { id: 'j-ai', title: 'Senior AI Engineer', rows: [{ ...sara('a1', 68), stage: 'round2_shortlist', interview }] },
    ]);
    render(
      <IntlProvider {...intl}>
        <People view={view(people)} planNext={{ pending: false, outcome: null, interviewId: null, onPlan }} />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: /^Schedule Round 2/ }));
    expect(onPlan).toHaveBeenCalledExactlyOnceWith('i-1');
  });

  it('draws no assistant strip for a member who may not ask, and asks the suggested question for one who may', async () => {
    const { unmount } = render(
      <IntlProvider {...intl}>
        <People view={ready()} />
      </IntlProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Who has been waiting longest?' })).toBeNull();
    unmount();
    show(ready());
    await userEvent.click(screen.getByRole('button', { name: 'Who has been waiting longest?' }));
    expect(asked).toHaveBeenCalledWith('Who has been waiting longest?');
  });

  it('owner 19 Dec 2026: a long list is paged; the pager shows the page and asks for the next', async () => {
    const onPage = vi.fn();
    show(view(data, { pages: 3, total: 41, onPage }));
    expect(screen.getByText('Page 1 of 3')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPage).toHaveBeenCalledWith(1);
  });

  it('draws no pager for a single page', () => {
    show(ready());
    expect(screen.queryByRole('navigation', { name: 'Pages of people' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull();
  });
});
