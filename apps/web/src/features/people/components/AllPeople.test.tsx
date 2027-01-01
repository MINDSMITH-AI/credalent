// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@credalent/ui/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AllPeopleRow, AllPeopleView } from '../domain/allPeople.ts';
import type { ArchiveView } from '../domain/archive.ts';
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
  liveJobs: places.length,
  archived: null,
  wasArchivedAt: null,
});
const view = (over: Partial<AllPeopleView> = {}): AllPeopleView => ({
  status: 'ready',
  data: { total: 4, rows: [] },
  archived: false,
  onArchivedChange: vi.fn(),
  only: 'all',
  onOnlyChange: vi.fn(),
  selectedIds: [],
  onSelectedIdsChange: vi.fn(),
  query: '',
  searched: '',
  page: 0,
  pages: 1,
  onQueryChange: vi.fn(),
  onPage: vi.fn(),
  onRetry: vi.fn(),
  ...over,
});
const archive = (over: Partial<ArchiveView> = {}): ArchiveView => ({
  preview: null,
  opened: 0,
  reason: '',
  onReasonChange: vi.fn(),
  reasonMissing: false,
  checkFailed: false,
  askAdmin: false,
  done: null,
  onPreview: vi.fn(async () => {}),
  onConfirm: vi.fn(async () => undefined),
  onCancel: vi.fn(),
  ...over,
});
const show = (v: AllPeopleView, a: ArchiveView = archive()) =>
  render(
    <IntlProvider {...intl}>
      <AllPeople view={v} archive={a} />
    </IntlProvider>,
  );

const cell = (name: string) => screen.getByRole('row', { name: new RegExp(name) });

const twin = (id: string, email: string) => ({ ...row(id, 'Omar Haddad', []), apart: { email } });

describe('AllPeople', () => {
  it('AIV-P1-782: offers no "Archived" filter while archiving is off and nobody is archived, and tells two people of one name apart', () => {
    show(
      view({ data: { total: 2, rows: [twin('p-1', 'omar.haddad@example.com'), twin('p-2', 'o.haddad@example.com')] } }),
    );
    expect(screen.queryByRole('combobox', { name: 'People' })).toBeNull();
    cleanup();
    show(view({ data: { total: 1, rows: [twin('p-1', 'omar.haddad@example.com')], anyArchived: true } }));
    expect(screen.getByRole('combobox', { name: 'People' })).toBeTruthy();
    cleanup();
    show(
      view({ data: { total: 2, rows: [twin('p-1', 'omar.haddad@example.com'), twin('p-2', 'o.haddad@example.com')] } }),
    );
    expect(
      screen
        .getAllByRole('row')
        .slice(1)
        .map((r) => r.textContent?.match(/\S+@example\.com/)?.[0]),
    ).toEqual(['Haddadomar.haddad@example.com', 'Haddado.haddad@example.com']);
  });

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
            row('p-6', 'Huda Al Mansoori', [place('Senior AI Engineer', 'stage', 'withdrawn')]),
          ],
        },
      }),
    );
    expect(cell('Sara').textContent).toContain('Senior AI Engineer · Interview');
    expect(cell('Fatima').textContent).toContain('QA Automation Engineer · New');
    expect(cell('Hala').textContent).toContain('Saved for later, from Senior AI Engineer');
    expect(cell('Imran').textContent).toContain('Data Engineer, Marketplace · Job closed');
    expect(cell('Unnamed applicant').textContent).toContain('Not on a job');
    // AIV-P3-014: a candidate's own withdrawal reads as theirs.
    expect(cell('Huda').textContent).toContain('Senior AI Engineer · Withdrawn by the candidate');
    expect(screen.queryByText(/backed by evidence/)).toBeNull();
    // A person on no job has no profile to open.
    expect(within(cell('Unnamed applicant')).queryByRole('link')).toBeNull();
    expect(within(cell('Sara')).getByRole('link', { name: 'Sara Al Qahtani' }).getAttribute('href')).toBe(
      '/app/candidates/p-1?job=j-Senior AI Engineer',
    );
  });

  // AIV-P1-527: the chip counts live applications, so it can read one or none; the message is plural with words for zero.
  it.each([
    [1, 'In 1 job'],
    [0, 'On no job now'],
  ])('with %i live applications the chip reads "%s"', (liveJobs, words) => {
    const places = ['A', 'B', 'C'].map((t) => place(`Job ${t}`, 'stage', 'removed'));
    show(view({ data: { total: 1, rows: [{ ...row('p-1', 'Tarek Mansour', places), liveJobs }] } }));
    expect(screen.getByText(words)).toBeTruthy();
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
    expect(screen.getByText('1–10 of 148')).toBeTruthy();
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

  // AIV-P2-140
  // AIV-P2-162: Archive is hidden for now; Restore stays on the archived.
  it('shows no Archive button, row tick or bulk bar for active people', () => {
    show(view({ data: { total: 1, rows: [row('p-3', 'Hala Saleh', [])] } }));
    expect(screen.queryByRole('button', { name: /^Archive/ })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Bulk actions' })).toBeNull();
  });

  it('under "Archived", shows who archived each person, when and why, with Restore', async () => {
    const a = archive();
    const hala = {
      ...row('p-3', 'Hala Saleh', []),
      archived: { at, by: 'Ayesha Perera', reason: 'Moved abroad' },
    };
    show(view({ archived: true, data: { total: 1, rows: [hala] } }), a);
    expect(cell('Hala').textContent).toContain('Archived by Ayesha Perera on 14 November 2026: Moved abroad');
    expect(within(cell('Hala')).getByRole('button', { name: 'Archived' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Restore Hala Saleh' }));
    expect(a.onPreview).toHaveBeenCalledWith('restore', [{ id: 'p-3', name: 'Hala Saleh' }]);
  });

  it('says when a new application brought a person back, and switches the filter', async () => {
    const onArchivedChange = vi.fn();
    show(
      view({
        onArchivedChange,
        data: { total: 1, anyArchived: true, rows: [{ ...row('p-3', 'Hala Saleh', []), wasArchivedAt: at }] },
      }),
    );
    expect(cell('Hala').textContent).toContain('Was archived on 14 November 2026');
    await chooseOption(userEvent, screen.getByRole('combobox', { name: 'People' }), 'archived');
    expect(onArchivedChange).toHaveBeenCalledWith(true);
  });
});

it('offers the three filters and says when one matches nobody (AIV-P2-154)', async () => {
  const onOnlyChange = vi.fn();
  show(view({ only: 'hired', onOnlyChange, data: { total: 0, rows: [] } }));
  expect(screen.getByText('Nobody matches this filter.')).toBeTruthy();
  await userEvent.click(screen.getByRole('combobox', { name: 'Filter' }));
  expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
    'Everyone',
    'Saved for later',
    'Applied directly',
    'Hired',
  ]);
  await userEvent.click(screen.getByRole('option', { name: 'Saved for later' }));
  expect(onOnlyChange).toHaveBeenCalledWith('saved');
});
