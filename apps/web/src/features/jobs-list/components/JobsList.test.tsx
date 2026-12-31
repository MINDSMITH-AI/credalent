// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { JobRow } from '../domain/jobsList.ts';
import { JobsList, type JobsListView } from './JobsList.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (view: JobsListView, canImport = false) =>
  render(
    <IntlProvider {...intl}>
      <JobsList view={view} canImport={canImport} />
    </IntlProvider>,
  );

describe('Scenario: Loading and error', () => {
  it('a slow request shows card skeletons and announces it', () => {
    show({ status: 'loading' });
    expect(screen.getByRole('status').textContent).toBe('Loading jobs…');
  });

  it('a failed request says so and retries', async () => {
    const onRetry = vi.fn();
    show({ status: 'error', onRetry });
    expect(screen.getByText('Nothing you saved is lost.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

const job = (more: Partial<JobRow>): JobRow => ({
  id: 'j1',
  title: 'Senior AI Engineer',
  team: null,
  location: 'Dubai',
  stage: 'collecting_evidence',
  rubric: { approved: true, latest: 'approved' },
  imported: 6,
  assessed: 6,
  backed: 4,
  shortlisted: 3,
  interviews: null,
  client: 'Meridian Digital',
  workMode: 'on_site',
  ...more,
});
const draft = {
  id: 'j3',
  title: 'Product Manager, Payments',
  stage: 'defining_rubric',
  rubric: { approved: false, latest: 'draft' },
} as const;
const ready = (rows: JobRow[], more: Partial<Extract<JobsListView, { status: 'ready' }>> = {}): JobsListView => ({
  status: 'ready',
  filter: 'active',
  counts: { active: rows.length, drafts: 0, closed: 0 },
  onFilterChange: () => {},
  rows,
  total: rows.length,
  page: 0,
  pages: 1,
  onPage: () => {},
  ...more,
});
const card = (title: string) => within(screen.getByRole('heading', { name: title }).closest('article') as HTMLElement);

describe('AIV-P1-694: ten jobs a page', () => {
  it('draws the pager with the shown range, and none for one page', async () => {
    const onPage = vi.fn();
    show(ready([job({})], { total: 23, pages: 3, onPage }));
    expect(screen.getByText('1–10 of 23')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPage).toHaveBeenCalledWith(1);
    cleanup();
    show(ready([job({})]));
    expect(screen.queryByRole('navigation', { name: 'Pages of the jobs' })).toBeNull();
  });
});

describe('AIV-P1-670 Scenario: The Jobs list shows cards in three tabs', () => {
  it('the tabs are Open, Drafts and Closed with their counts', () => {
    show(ready([job({})], { counts: { active: 2, drafts: 1, closed: 0 } }));
    for (const name of ['Open 2', 'Drafts 1', 'Closed 0']) expect(screen.getByRole('radio', { name })).toBeTruthy();
  });

  it('an open card has a status chip with a word, chips, the three figures with their basis and one action', () => {
    show(ready([job({})]));
    const c = card('Senior AI Engineer');
    expect(c.getByText('Open')).toBeTruthy();
    expect(c.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Meridian Digital', 'Dubai', 'On-site']);
    expect(
      c
        .getAllByRole('term')
        .slice(0, 3)
        .map((t) => t.textContent),
    ).toEqual(['CVs added', 'Assessed', 'In decision packs']);
    expect(
      c
        .getAllByRole('definition')
        .slice(0, 3)
        .map((d) => d.textContent),
    ).toEqual(['6', '6', '3']);
    expect(c.getByText('Observed')).toBeTruthy();
    const links = c.getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Senior AI Engineer', 'See shortlist']);
    expect(c.getByRole('link', { name: 'See shortlist' }).getAttribute('href')).toBe('/app/jobs/j1/candidates');
  });

  it('a draft shows a dash for all three figures, its line and "Finish job"', () => {
    show(ready([job({ ...draft })]));
    const c = card('Product Manager, Payments');
    expect(c.getByText('Draft')).toBeTruthy();
    // The three figures, awaiting review and the three interview counts.
    expect(c.getAllByText('Not yet available')).toHaveLength(7);
    expect(c.getAllByText('–')).toHaveLength(7);
    expect(c.queryByText('Observed')).toBeNull();
    expect(c.getByText('Scoring guide saved, not approved yet.')).toBeTruthy();
    expect(c.getByRole('link', { name: 'Finish job' }).getAttribute('href')).toBe('/app/jobs/j3/rubric');
  });

  it('an open job with no CVs shows "0 0 0", "No CVs yet." and "Add CVs" to those who may import', () => {
    show(ready([job({ imported: 0, assessed: 0, shortlisted: 0 })]), true);
    const c = card('Senior AI Engineer');
    expect(
      c
        .getAllByRole('definition')
        .slice(0, 3)
        .map((d) => d.textContent),
    ).toEqual(['0', '0', '0']);
    expect(c.getByText('No CVs yet.')).toBeTruthy();
    expect(c.getByRole('link', { name: 'Add CVs' }).getAttribute('href')).toBe('/app/jobs/j1/import');
  });

  it('an open card carries its one "People with evidence" figure, and a draft none', () => {
    show(ready([job({}), job({ ...draft, id: 'j3' })]));
    expect(screen.getAllByText('People with evidence: 4 of 6')).toHaveLength(1);
  });

  it('a viewer who may not read packs sees a dash and "Not yet available" for the shortlist, never 0', () => {
    show(ready([job({ shortlisted: null })]));
    const shortlist = card('Senior AI Engineer').getAllByRole('definition')[2] as HTMLElement;
    expect(shortlist.textContent).toBe('–Not yet available');
    expect(card('Senior AI Engineer').getAllByRole('definition')[0]?.textContent).toBe('6');
  });

  it('the summary line names the top score and never a candidate', () => {
    show(ready([job({ best: { backed: 82, upTo: 90 } })]));
    expect(card('Senior AI Engineer').getByText(/^Top candidate scores 82/)).toBeTruthy();
  });

  it('a closed job is under its own status word', () => {
    show(ready([job({ stage: 'closed' })], { filter: 'closed' }));
    expect(card('Senior AI Engineer').getByText('Closed')).toBeTruthy();
  });

  it('every status has an icon beside its word (AIV-P1-711)', () => {
    show(ready([job({}), job({ ...draft }), job({ id: 'j4', title: 'Data Engineer', stage: 'closed' })]));
    for (const [title, word] of [
      ['Senior AI Engineer', 'Open'],
      ['Product Manager, Payments', 'Draft'],
      ['Data Engineer', 'Closed'],
    ] as const)
      expect(card(title).getByText(word).parentElement?.querySelector('svg'), word).toBeTruthy();
  });
});

describe('AIV-P1-711: interview counts and the one next action', () => {
  const interviews = { toSchedule: 2, upcoming: 3, scorecardsDue: 1, scorecardsToFill: 1 };

  it("someone else's overdue scorecard shows in the count but is not the viewer's action", () => {
    show(ready([job({ interviews: { ...interviews, scorecardsToFill: 0 } })]), true);
    const c = card('Senior AI Engineer');
    expect(c.getByRole('link', { name: '1 Scorecards due' })).toBeTruthy();
    expect(c.queryByRole('link', { name: 'Open scorecard' })).toBeNull();
  });

  it('shows the counts, links each to the job\'s Interviews tab, and offers "Open scorecard" as the one action', () => {
    show(ready([job({ interviews })]), true);
    const c = card('Senior AI Engineer');
    expect(c.getByText('Awaiting review')).toBeTruthy();
    expect(c.getByRole('link', { name: '2 To schedule' }).getAttribute('href')).toBe(
      '/app/jobs/j1/interviews?tab=to-schedule',
    );
    expect(c.getByRole('link', { name: '1 Scorecards due' }).getAttribute('href')).toBe(
      '/app/jobs/j1/interviews?tab=scorecards-due',
    );
    expect(c.getByRole('link', { name: 'Open scorecard' }).getAttribute('href')).toBe(
      '/app/jobs/j1/interviews?tab=scorecards-due',
    );
    expect(c.queryByRole('link', { name: 'See shortlist' })).toBeNull();
  });

  it('an approved job with no interview reads 0 for each interview count, as its neighbours do', () => {
    show(ready([job({})]));
    const c = card('Senior AI Engineer');
    expect(c.queryByText('Not yet available')).toBeNull();
    expect(c.getByText('Scorecards due').parentElement?.textContent).toBe('0Scorecards due');
    expect(c.getByText('Awaiting review').parentElement?.textContent).toContain('3');
  });
});

describe('Scenario: Each tab shows a plain empty state', () => {
  it.each([
    ['active', 'Your open jobs are listed here. CVs and candidates belong to a job, so add a job first.'],
    ['drafts', 'No drafts. Jobs you have not finished show here.'],
    ['closed', 'A job you close moves here, with its record kept.'],
  ] as const)('the %s tab reads "%s"', (filter, message) => {
    show(ready([], { filter }));
    expect(screen.getByText(message)).toBeTruthy();
  });

  // AIV-P1-786 (F61, F62): the Inbox's "Add CVs" lands here with no job, so the way on is beside the reason.
  it('offers "Add a job" beside the empty open list to who may add one, and to nobody else', () => {
    show(ready([], { filter: 'active' }), true);
    expect(screen.getByRole('link', { name: 'Add a job' }).getAttribute('href')).toBe('/app/jobs/new');
    cleanup();
    show(ready([], { filter: 'active' }));
    expect(screen.queryByRole('link', { name: 'Add a job' })).toBeNull();
  });
});
