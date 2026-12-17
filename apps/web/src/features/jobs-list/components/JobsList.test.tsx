// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { packHref } from '@/features/ranking/domain/pack.ts';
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
    expect(screen.getByRole('alert').textContent).toContain('We could not load your jobs. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

const qa = (more: Partial<JobRow>): JobRow => ({
  id: 'j1',
  title: 'QA Automation Engineer',
  team: 'Quality',
  location: 'Dubai, hybrid',
  stage: 'defining_rubric',
  rubric: { approved: true, latest: 'approved' },
  imported: 21,
  assessed: 11,
  backed: 3,
  step: 'interviews',
  round: null,
  needsYou: 5,
  nextAction: { kind: 'chase_evidence', count: 2 },
  hiringOwner: null,
  client: null,
  clientId: null,
  ...more,
});
const ready = (rows: JobRow[], more: Partial<Extract<JobsListView, { status: 'ready' }>> = {}): JobsListView => ({
  status: 'ready',
  total: rows.length,
  filter: 'active',
  counts: { active: rows.length, drafts: 0, closed: 0 },
  action: { all: rows.length, jobs: 0, things: 0 },
  onFilterChange: () => {},
  rows,
  clients: null,
  client: '',
  onClientChange: () => {},
  onAsk: null,
  ...more,
});
const card = (title: string) => within(screen.getByRole('heading', { name: title }).closest('article') as HTMLElement);

describe('AIV-P1-507 Scenario: The jobs list draws a card per job', () => {
  it('a card has its title, place, pipeline, evidence percentage with its basis and a pace chip with a word', () => {
    show(ready([qa({})]));
    const c = card('QA Automation Engineer');
    expect(c.getByRole('link', { name: 'QA Automation Engineer' }).getAttribute('href')).toBe(
      '/app/jobs/j1/candidates',
    );
    expect(c.getByText('Quality · Dubai, hybrid')).toBeTruthy();
    expect(c.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '21 Applied',
      '11 Evidence',
      '—Not yet available Interview',
      '—Not yet available Decision',
    ]);
    expect(
      c.getByRole('img', { name: /^27% of the 11 assessed people have a competency backed by evidence/ }),
    ).toBeTruthy();
    expect(c.getByText('backed by evidence')).toBeTruthy();
    expect(c.getByText('Observed')).toBeTruthy();
    expect(c.getByText('Needs your action')).toBeTruthy();
    expect(c.getByText('Approved')).toBeTruthy();
    expect(c.getByText('Interviews')).toBeTruthy();
  });

  // AIV-P1-283 "Evidence found and its basis", AGENTS.md 1.6.
  it('with no one assessed there is no ring: "Not yet available"; with none backed it reads 0%', () => {
    show(ready([qa({ assessed: 0, backed: 0 })]));
    expect(screen.queryByRole('img')).toBeNull();
    expect(card('QA Automation Engineer').getAllByText('Not yet available').length).toBeGreaterThan(0);
    // The basis marker goes with a number: never "Observed" beside "Not yet available".
    expect(card('QA Automation Engineer').queryByText('Observed')).toBeNull();
    cleanup();
    show(ready([qa({ backed: 0 })]));
    expect(screen.getByRole('img', { name: /^0% of the 11/ })).toBeTruthy();
  });

  it('a latest interview round names the stage, a closed job reads "Closed", every step done "Decisions recorded"', () => {
    show(ready([qa({ round: { n: 1, name: null } })]));
    expect(card('QA Automation Engineer').getByText('Round 1')).toBeTruthy();
    cleanup();
    show(ready([qa({ stage: 'closed' })]));
    expect(card('QA Automation Engineer').getByText('Closed')).toBeTruthy();
    cleanup();
    show(ready([qa({ step: null })]));
    expect(card('QA Automation Engineer').getByText('Decisions recorded')).toBeTruthy();
  });

  it('AIV-P1-527: the header line counts jobs and what waits on me', () => {
    show(ready([qa({}), qa({}), qa({})], { action: { all: 3, jobs: 2, things: 14 } }));
    expect(screen.getByText('All 3')).toBeTruthy();
    expect(screen.getByText('Needs your action 2')).toBeTruthy();
    expect(screen.getByText('14 things to do across 2 jobs')).toBeTruthy();
  });

  it('the tabs are Active, Drafts and Closed with their counts', () => {
    show(ready([qa({})], { counts: { active: 6, drafts: 2, closed: 9 } }));
    for (const name of ['Active 6', 'Drafts 2', 'Closed 9']) expect(screen.getByRole('radio', { name })).toBeTruthy();
  });
});

describe('AIV-P1-507: where Applied leads', () => {
  it('to Add CVs for those who may import, else to the ranking', () => {
    show(ready([qa({ id: 'j9' })]), true);
    expect(
      card('QA Automation Engineer')
        .getByRole('link', { name: /Applied/ })
        .getAttribute('href'),
    ).toBe('/app/jobs/j9/import');
    cleanup();
    show(ready([qa({ id: 'j9' })]), false);
    expect(
      card('QA Automation Engineer')
        .getByRole('link', { name: /Applied/ })
        .getAttribute('href'),
    ).toBe('/app/jobs/j9/candidates');
  });
});

describe('AIV-P1-507 Scenario: the assistant strip', () => {
  it('a member who may ask sees the question and both actions, and the question goes to the drawer', async () => {
    const ask = vi.fn();
    show(ready([qa({})], { onAsk: ask }));
    expect(screen.getByText('List your jobs')).toBeTruthy();
    expect(screen.getByText('Create a job')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Which job is furthest behind?' }));
    expect(ask).toHaveBeenCalledWith('Which job is furthest behind?');
  });

  it('a member who may not ask has no strip', () => {
    show(ready([qa({})]));
    expect(screen.queryByText('List your jobs')).toBeNull();
  });
});

describe('Scenario: Empty states', () => {
  it('a workspace with no jobs names what is missing and offers "Add a job" to those who may', () => {
    show(ready([], { total: 0 }), true);
    expect(screen.getByRole('heading', { name: 'No jobs yet' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add a job' }).getAttribute('href')).toBe('/app/jobs/new');
    cleanup();
    show(ready([], { total: 0 }), false);
    expect(screen.queryByRole('link', { name: 'Add a job' })).toBeNull();
  });

  it('a tab with no job says so, with no Add a job', () => {
    show(ready([], { total: 3, filter: 'closed' }), true);
    expect(screen.getByText('No jobs match this tab.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Add a job' })).toBeNull();
  });
});

describe("AIV-P1-056: an agency sees each job's client", () => {
  it('shows the client on the card and a client filter that reports the opaque id', async () => {
    const onClientChange = vi.fn();
    show(
      ready([qa({ client: 'Dune Logistics', clientId: 'c1', team: null, location: null })], {
        clients: [{ id: 'c1', name: 'Dune Logistics' }],
        onClientChange,
      }),
    );
    expect(card('QA Automation Engineer').getByText('Dune Logistics')).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Client'), 'Dune Logistics');
    expect(onClientChange).toHaveBeenCalledWith('c1');
  });
});

describe('AIV-P1-101, AIV-P1-165: the next action is the button', () => {
  const id = '0190d4a2-0000-7000-9000-000000001031';
  it('an approved job with nothing else known to do: "Add CVs" opens the Add CVs page, for admins and recruiters only', () => {
    show(ready([qa({ id, nextAction: null, assessed: 0, backed: 0 })]), true);
    expect(screen.getByRole('link', { name: 'Add CVs' }).getAttribute('href')).toBe(`/app/jobs/${id}/import`);
    cleanup();
    show(ready([qa({ id, nextAction: null, assessed: 0, backed: 0 })]), false);
    expect(screen.queryByRole('link', { name: 'Add CVs' })).toBeNull();
  });

  it('a scoring guide to approve: "Approve the scoring guide" opens the scoring guide, with the guide first on the title link', () => {
    show(
      ready([
        qa({ id, rubric: { approved: false, latest: 'draft' }, nextAction: { kind: 'approve_rubric' }, assessed: 0 }),
      ]),
      true,
    );
    expect(screen.getByRole('link', { name: 'Approve the scoring guide' }).getAttribute('href')).toBe(
      `/app/jobs/${id}/rubric`,
    );
    expect(screen.queryByRole('link', { name: 'Add CVs' })).toBeNull();
  });
});

describe('AIV-P1-489: the next step is a link to where the desk sends it', () => {
  // SAFETY: mutation check: rendered the label as plain text instead of the Link -> this test failed (no link found)
  it('"Send shortlist" opens its pack', () => {
    const jobId = '0190d4a2-0000-7000-8000-0000000000a1';
    const packId = '0190d4a2-0000-7000-8000-0000000000b2';
    show(ready([qa({ id: jobId, next: { kind: 'sendShortlist', packId } })]));
    const link = screen.getByRole('link', { name: 'Send shortlist' });
    expect(link.getAttribute('href')).toBe(packHref(jobId, packId));
  });
});

// AIV-P1-530: the cards of a row share six rows, so heads, pipelines, facts and footers line up.
// SAFETY: mutation check: dropped grid-rows-subgrid from the card -> this test failed
describe('Job card rows line up across cards', () => {
  it('puts six rows on the subgrid, with a 44 px next-action button', () => {
    show(ready([qa({ nextAction: null, rubric: { approved: true, latest: 'approved' } })]), true);
    const article = screen.getByRole('heading', { name: 'QA Automation Engineer' }).closest('article') as HTMLElement;
    const body = article.lastElementChild as HTMLElement;
    for (const element of [article.parentElement as HTMLElement, article, body])
      expect(element.className).toContain('grid-rows-subgrid');
    expect(body.children).toHaveLength(6);
    expect(card('QA Automation Engineer').getByRole('link', { name: 'Add CVs' }).className).toContain('h-11');
  });
});
