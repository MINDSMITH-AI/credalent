// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { howPeopleComeView } from '../domain/howPeopleCome.ts';
import { emptyBook, fullBook } from '../domain/peopleBook.fixture.ts';
import { reportView } from '../domain/report.ts';
import { HowPeopleCome } from './HowPeopleCome.tsx';
import { Report } from './Report.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const violations = async (node: Element) =>
  (await axe.run(node, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })).violations;
const rowOf = (table: HTMLElement, name: string) =>
  within(table).getByRole('cell', { name }).closest('tr') as HTMLTableRowElement;

describe('How people come', () => {
  it('shows both paths, "Not yet available" where there is no record, and passes axe', async () => {
    const { container } = show(<HowPeopleCome view={howPeopleComeView(fullBook)} />);
    const candidates = screen.getByRole('table', { name: 'Candidates' });
    expect(rowOf(candidates, 'Made an account').textContent).toBe('Made an account11112');
    expect(rowOf(candidates, 'Applied for a job').textContent).toContain('Not yet available');
    expect(rowOf(candidates, 'Saw Plus').textContent).toContain('Not yet available');
    const sources = screen.getByRole('table', { name: 'Where they come from' });
    expect(rowOf(sources, 'Search').textContent).toMatch(/AED\s900/);
    expect(await violations(container)).toEqual([]);
  });

  it('says once that no price by source is known while a new company has no source, with no blank column', () => {
    show(<HowPeopleCome view={howPeopleComeView(fullBook)} />);
    expect(screen.getByRole('columnheader', { name: 'For each new company' })).toBeTruthy();
    cleanup();
    const companies = fullBook.companies.map((c) => ({ ...c, source: null }));
    show(<HowPeopleCome view={howPeopleComeView({ ...fullBook, companies })} />);
    expect(screen.queryByRole('columnheader', { name: 'For each new company' })).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'We spent' })).toBeTruthy();
    expect(screen.getByText('So the cost of a new company by source is not yet available.')).toBeTruthy();
  });

  it('leaves out spend for a reader without money, and says once that an empty month has no visits', () => {
    show(<HowPeopleCome view={howPeopleComeView({ ...fullBook, money: false })} />);
    expect(screen.queryByRole('columnheader', { name: 'We spent' })).toBeNull();
    expect(screen.queryByText(/marketing spend/)).toBeNull();
    cleanup();
    show(<HowPeopleCome view={howPeopleComeView(emptyBook)} />);
    expect(screen.getByText('No visits are counted for this month yet.')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Where they come from' })).toBeNull();
  });
});

describe('Monthly report', () => {
  it('shows the month beside the one before with the goal in words, prints, and passes axe', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const { container } = show(<Report view={reportView(fullBook, {}, true)} />);
    const table = screen.getByRole('table', { name: 'Figures for December 2026' });
    expect(rowOf(table, 'Sales').textContent).toContain('Reached');
    expect(rowOf(table, 'Profit').textContent).toContain('950 short');
    expect(rowOf(table, 'AI cost for each candidate').textContent).toContain('Not yet available');
    expect(screen.getByText('All money in AED, before VAT')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'November 2026' }).getAttribute('href')).toBe(
      '/ops/business/report?month=2026-11&real=1',
    );
    await userEvent.click(screen.getByRole('button', { name: 'PDF' }));
    expect(print).toHaveBeenCalledOnce();
    expect(await violations(container)).toEqual([]);
  });

  it('has no profit or cash for a reader without money, and works with nothing recorded', () => {
    show(<Report view={reportView({ ...fullBook, money: false })} />);
    expect(screen.queryByRole('cell', { name: 'Profit' })).toBeNull();
    expect(screen.queryByRole('cell', { name: 'Money in the bank' })).toBeNull();
    cleanup();
    show(<Report view={reportView(emptyBook)} />);
    expect(screen.getByText('No goals are set for December 2026.')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Goal' })).toBeNull();
  });
});
