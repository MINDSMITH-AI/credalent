// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { JobsList, type JobsListProps } from './components/JobsList.tsx';
import { JobsListFailed, JobsListLoading } from './components/JobsListStates.tsx';

import { useBrowseController } from './hooks/useBrowseController.ts';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

function Board(props: JobsListProps) {
  const browse = useBrowseController(props.jobs);
  return <JobsList {...props} browse={browse} />;
}

const props: JobsListProps = {
  q: '',
  family: 'all',
  city: 'all',
  families: [
    { value: 'all', count: 5 },
    { value: 'engineering', count: 3 },
    { value: 'sales', count: 1 },
  ],
  cities: [
    { value: 'all', count: 5 },
    { value: 'dubai', count: 4 },
    { value: 'riyadh', count: 1 },
  ],
  jobs: [
    {
      slug: 'real-estate-sales-consultant-3f9a1c0b2d4e',
      title: 'Real Estate Sales Consultant',
      descriptor: 'A property brokerage',
      location: 'Dubai',
      pay: 'AED 15,000 to 20,000 a month',
      competencies: ['Closing sales', 'Negotiation'],
      jobTypeLabel: 'Sales',
      postedDays: 2,
      applicationsCloseOn: null,
    },
  ],
  page: 1,
  pageCount: 1,
  onFilterChange: () => {},
};
const withIntl = (ui: ReactNode) => render(<IntlProvider {...intl}>{ui}</IntlProvider>);
const renderList = (more: Partial<JobsListProps> = {}) => withIntl(<Board {...props} {...more} />);

describe('JobsList (AIV-P3-004)', () => {
  it('shows the intro, two separate filter groups with counts and each card', () => {
    renderList();
    expect(
      screen.getByText('Posted by recruiters who hire on evidence. Every listing shows what the job needs.'),
    ).toBeDefined();
    const functions = within(screen.getByRole('radiogroup', { name: 'Filter jobs by function' }));
    expect(functions.getByRole('radio', { name: 'All 5' })).toHaveProperty('checked', true);
    expect(functions.getByRole('radio', { name: 'Engineering 3' })).toBeDefined();
    const locations = within(screen.getByRole('radiogroup', { name: 'Filter jobs by location' }));
    expect(locations.getByRole('radio', { name: 'Dubai 4' })).toBeDefined();
    const card = within(screen.getByRole('listitem'));
    expect(card.getByRole('heading', { level: 2, name: 'Real Estate Sales Consultant' })).toBeDefined();
    expect(card.getByText('A property brokerage · Dubai · AED 15,000 to 20,000 a month')).toBeDefined();
    expect(card.getByText('Needs: Closing sales · Negotiation')).toBeDefined();
    expect(card.getByText('Sales · Posted 2 days ago')).toBeDefined();
    expect(card.getAllByRole('link')).toHaveLength(1);
    expect(card.getByRole('link', { name: 'Real Estate Sales Consultant' })).toHaveProperty(
      'pathname',
      '/jobs/real-estate-sales-consultant-3f9a1c0b2d4e',
    );
  });

  it('a function chosen with the keyboard reports its group and value', async () => {
    const onFilterChange = vi.fn();
    renderList({ onFilterChange });
    within(screen.getByRole('radiogroup', { name: 'Filter jobs by function' }))
      .getByRole('radio', { name: 'All 5' })
      .focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(onFilterChange).toHaveBeenCalledWith('family', 'engineering');
  });

  it('no open jobs at all: the message and a way to sign up', () => {
    renderList({ jobs: [] });
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByText('No open jobs right now')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Create a free account to be ready' })).toHaveProperty(
      'pathname',
      '/candidates/signup',
    );
  });

  it('no results: the message and a Clear filters link back to the full list; the search keeps its filter', () => {
    renderList({ jobs: [], q: 'Pastry chef', family: 'engineering', city: 'riyadh' });
    expect(screen.getByText('No jobs match. Try a different word or clear the filters.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveProperty('pathname', '/jobs');
    expect(screen.getByRole('searchbox', { name: 'Search jobs' })).toHaveProperty('value', 'Pastry chef');
    expect(document.querySelector('input[type=hidden][name=family]')).toHaveProperty('value', 'engineering');
    expect(document.querySelector('input[type=hidden][name=city]')).toHaveProperty('value', 'riyadh');
  });

  it('pages: Previous and Next keep the search and filter', () => {
    renderList({ q: 'AI', family: 'engineering', page: 2, pageCount: 3 });
    const pages = within(screen.getByRole('navigation', { name: 'Pages' }));
    expect(pages.getByRole('link', { name: 'Previous page' })).toHaveProperty('search', '?q=AI&family=engineering');
    expect(pages.getByRole('link', { name: 'Next page' })).toHaveProperty('search', '?q=AI&family=engineering&page=3');
    expect(pages.getByText('Page 2 of 3')).toBeDefined();
  });

  it('loading: the heading and intro stay, and the list is announced as loading', () => {
    withIntl(<JobsListLoading />);
    expect(screen.getByRole('heading', { level: 1, name: 'Jobs' })).toBeDefined();
    expect(screen.getByText('Loading jobs…')).toBeDefined();
  });

  it('failed: the message is an alert, and Try again retries', async () => {
    const onRetry = vi.fn();
    withIntl(<JobsListFailed onRetry={onRetry} />);
    expect(screen.getByRole('alert').textContent).toBe('We could not load jobs. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('a chip waiting for the server marks the list busy', () => {
    renderList({ pending: true });
    expect(screen.getByRole('list').getAttribute('aria-busy')).toBe('true');
  });
});

it('previews another listing and limits the current page to bookmarked jobs', async () => {
  const first = props.jobs[0];
  if (!first) throw new Error('Missing job');
  renderList({
    jobs: [
      first,
      {
        ...first,
        title: 'QA Automation Engineer',
        slug: 'qa',
        preview: { description: 'Test delivery software.', competencies: [] },
      },
    ],
  });
  await userEvent.click(screen.getByRole('button', { name: 'Preview QA Automation Engineer' }));
  expect(screen.getByText('Test delivery software.')).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Save QA Automation Engineer' }));
  await userEvent.click(screen.getByRole('radio', { name: 'Saved here (1)' }));
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  await userEvent.click(screen.getByRole('button', { name: 'Unsave QA Automation Engineer' }));
  expect(screen.getByText(/Bookmark a job/)).toBeDefined();
});
