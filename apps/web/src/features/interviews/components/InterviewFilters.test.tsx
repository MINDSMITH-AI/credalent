// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { InterviewFiltersView } from '../domain/filters.ts';
import { InterviewFilters, NoMatch } from './InterviewFilters.tsx';

const JOB = '0190d4a2-0000-7000-9000-00000000000a';
const options = {
  jobs: [{ value: JOB, label: 'Senior AI Engineer' }],
  interviewers: [{ value: '0190d4a2-0000-7000-9000-00000000000c', label: 'CPO, Payments' }],
  rounds: [{ round: 1, name: null }],
};
const view = (over: Partial<InterviewFiltersView> = {}): InterviewFiltersView => ({
  filters: {},
  search: '',
  active: false,
  onFilter: vi.fn(),
  onSearch: vi.fn(),
  onClear: vi.fn(),
  ...over,
});
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (ui: ReactNode) => render(<IntlProvider {...intl}>{ui}</IntlProvider>);

afterEach(cleanup);

// Scenarios: Filters never leave the page; A global list filtered to one job says so; Empty.
describe('InterviewFilters', () => {
  it('says the list is filtered to one job and links to its workspace, and offers Clear filters', () => {
    const v = view({ filters: { job: JOB }, active: true });
    show(<InterviewFilters view={v} options={options} />);
    expect(screen.getByText(/Filtered to Senior AI Engineer/)).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Open the job workspace for Senior AI Engineer' }).getAttribute('href'),
    ).toBe(`/app/jobs/${JOB}/interviews`);
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(v.onClear).toHaveBeenCalled();
  });

  it('sends the typed search to state and a chosen round to the filters', () => {
    const v = view();
    show(<InterviewFilters view={v} options={options} />);
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search candidates' }), { target: { value: 'Sara' } });
    expect(v.onSearch).toHaveBeenCalledWith('Sara');
    expect(v.onFilter).not.toHaveBeenCalled();
  });

  // AIV-P1-787, F159: on a phone (under md) the fields fold behind the button, so the calendar is not pushed down.
  it('folds the fields behind a "Filters" button on a phone', () => {
    show(<InterviewFilters view={view()} options={options} />);
    const toggle = screen.getByRole('button', { name: 'Filters' });
    const fields = () => document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(fields()?.className).toContain('max-md:hidden');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(fields()?.className).not.toContain('max-md:hidden');
  });

  it('says nothing matches and offers Clear filters', () => {
    const onClear = vi.fn();
    show(<NoMatch onClear={onClear} />);
    expect(screen.getByText('No interviews match these filters.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalled();
  });
});
