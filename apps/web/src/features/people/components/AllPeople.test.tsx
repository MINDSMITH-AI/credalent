// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AllPeopleRow, AllPeopleView } from '../domain/allPeople.ts';
import { AllPeople } from './AllPeople.tsx';

// AIV-P2-139: the words of every kind of place, the states and the pager. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const at = new Date('2026-11-14T08:00:00.000Z');
const place = (
  jobTitle: string,
  kind: 'stage' | 'pool' | 'closed',
  stage: AllPeopleRow['places'][number]['stage'],
) => ({
  jobId: `j-${jobTitle}`,
  jobTitle,
  kind,
  stage,
});
const row = (personId: string, name: string | null, places: AllPeopleRow['places']): AllPeopleRow => ({
  personId,
  name,
  firstArrived: at,
  latestArrival: places.length ? at : null,
  places,
});
const view = (over: Partial<AllPeopleView> = {}): AllPeopleView => ({
  status: 'ready',
  data: { total: 4, rows: [] },
  query: '',
  searched: '',
  page: 0,
  pages: 1,
  from: 1,
  onQueryChange: vi.fn(),
  onPage: vi.fn(),
  onRetry: vi.fn(),
  ...over,
});
const show = (v: AllPeopleView) =>
  render(
    <IntlProvider {...intl}>
      <AllPeople view={v} />
    </IntlProvider>,
  );

const cell = (name: string) => screen.getByRole('row', { name: new RegExp(name) });

describe('AllPeople', () => {
  it('reads where each person is, in words, with no score or rank', () => {
    show(
      view({
        data: {
          total: 4,
          rows: [
            row('p-1', 'Sara Al Qahtani', [place('Senior AI Engineer', 'stage', 'interview')]),
            row('p-2', 'Fatima Al Hammadi', [place('QA Automation Engineer', 'stage', 'new')]),
            row('p-3', 'Hala Saleh', [place('Senior AI Engineer', 'pool', 'in_pool')]),
            row('p-4', 'Imran Qureshi', [place('Data Engineer, Marketplace', 'closed', 'assessing')]),
            row('p-5', null, []),
          ],
        },
      }),
    );
    expect(cell('Sara').textContent).toContain('Senior AI Engineer · Interview');
    expect(cell('Fatima').textContent).toContain('QA Automation Engineer · In the Inbox');
    expect(cell('Hala').textContent).toContain('Talent pool, from Senior AI Engineer');
    expect(cell('Imran').textContent).toContain('Data Engineer, Marketplace · Job closed');
    expect(cell('Name not read yet').textContent).toContain('Not on a job');
    expect(screen.queryByText(/backed by evidence/)).toBeNull();
    // A person on no job has no profile to open.
    expect(within(cell('Name not read yet')).queryByRole('link')).toBeNull();
    expect(within(cell('Sara')).getByRole('link', { name: 'Sara Al Qahtani' }).getAttribute('href')).toBe(
      '/app/candidates/p-1?job=j-Senior AI Engineer',
    );
  });

  it('shows two jobs and opens the rest under "In 4 jobs"', async () => {
    const places = ['A', 'B', 'C', 'D'].map((t) => place(`Job ${t}`, 'stage', 'assessing'));
    show(view({ data: { total: 1, rows: [row('p-1', 'Tarek Mansour', places)] } }));
    expect(screen.getByText('In 4 jobs')).toBeTruthy();
    const items = within(screen.getByRole('row', { name: /Tarek/ })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([
      'Job A · Being assessed',
      'Job B · Being assessed',
      'Job C · Being assessed',
      'Job D · Being assessed',
    ]);
  });

  it('counts people with the Observed marker and pages', async () => {
    const onPage = vi.fn();
    show(view({ data: { total: 148, rows: [row('p-1', 'Sara Al Qahtani', [])] }, pages: 3, onPage }));
    expect(screen.getByText('148 people')).toBeTruthy();
    expect(screen.getByText('Observed')).toBeTruthy();
    expect(screen.getByText('Page 1 of 3')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPage).toHaveBeenCalledWith(1);
  });

  it.each([
    ['nobody was ever added', view(), 'Nobody here yet. Add CVs to a job to start.'],
    ['a search finds nobody', view({ searched: 'zzz' }), 'No one matches that search.'],
    ['the list is loading', view({ status: 'loading' }), 'Loading candidates…'],
    ['the list cannot be read', view({ status: 'error' }), 'We could not load your candidates. Try again.'],
  ])('%s', (_situation, v, message) => {
    show(v);
    expect(screen.getByText(message, { exact: false })).toBeTruthy();
  });

  it('reports typing in the search field', async () => {
    const onQueryChange = vi.fn();
    show(view({ onQueryChange }));
    await userEvent.type(screen.getByLabelText('Search by name or email'), 'h');
    expect(onQueryChange).toHaveBeenCalledWith('h');
  });
});
