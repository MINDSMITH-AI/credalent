// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BusinessHomeClient } from '@/app/(ops)/ops/business/BusinessHomeClient.tsx';
import { SalesClient } from '@/app/(ops)/ops/business/sales/SalesClient.tsx';
import type { Book } from '../domain/book.ts';
import { businessHomeView } from '../domain/businessHome.ts';
import { book, company, december, month } from '../domain/sales.fixture.ts';
import { salesView } from '../domain/sales.ts';

// AIV-P2-223: My business and Sales, with their real controllers. Synthetic cast only (personas.md).
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string | { pathname: string; query?: Record<string, string> };
    children: ReactNode;
  }) => (
    <a href={typeof href === 'string' ? href : `${href.pathname}${href.query ? '?real=1' : ''}`} {...props}>
      {children}
    </a>
  ),
}));
// The bars are the charts agent's; here they only need to say which one was picked.
vi.mock('@credalent/ui', async (original) => ({
  ...(await original<typeof import('@credalent/ui')>()),
  PeriodBars: ({ bars, onSelect }: { bars: { key: string; label: string }[]; onSelect: (key: string) => void }) => (
    <div>
      {bars.map((bar) => (
        <button key={bar.key} type="button" onClick={() => onSelect(bar.key)}>
          {bar.label}
        </button>
      ))}
    </div>
  ),
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const show = (page: ReactNode) => render(<IntlProvider {...intl}>{page}</IntlProvider>);
const home = (data: Book, { real = false, canOpen = true } = {}) =>
  show(<BusinessHomeClient view={businessHomeView(data)} real={real} canOpen={canOpen} />);
const region = (title: string) => screen.getByRole('heading', { name: title }).closest('section') as HTMLElement;
const violations = async (container: Element) =>
  (await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations;

const costs = {
  aiCloud: 2_000_000,
  cardFees: 400_000,
  support: 3_000_000,
  product: 9_000_000,
  marketing: 2_000_000,
  office: 600_000,
};
const goals = { salesMinor: 17_500_000, profitMinor: 0, newCompanies: 5, lostCompanies: 1 };
const full = (over: Partial<Book> = {}) => {
  const data = december({ months: [month({ costs, goals })], ...over });
  data.companies.push(company('Quiet Example Co', [['2026-10-01', 100_000]], { activeDays: 0 }));
  return data;
};

describe('My business', () => {
  it('shows the month, switches to the whole year and passes axe', async () => {
    const { container } = home(full(), { real: true });
    expect(screen.getByText('December so far. Only owners see profit and cash.')).toBeTruthy();
    expect(screen.getByText('AED 178,400')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open profit and cash' }).getAttribute('href')).toBe(
      '/ops/business/profit?real=1',
    );
    expect(within(region('Goals for December')).getByText('4 short')).toBeTruthy();
    const talk = region('Talk to this 1');
    expect(within(talk).getByRole('link', { name: 'Open Quiet Example Co' }).getAttribute('href')).toBe(
      '/ops/workspaces/Quiet Example Co',
    );
    expect(await violations(container)).toEqual([]);

    await userEvent.click(screen.getByRole('radio', { name: 'Whole year' }));
    expect(screen.getByText(/Added up over 3 months/)).toBeTruthy();
  });

  it('hides profit, costs and the goals link from a role without money, and workspace links from one without them', () => {
    home(full({ money: false }), { canOpen: false });
    expect(screen.getByText('December so far.')).toBeTruthy();
    expect(screen.queryByText('Profit')).toBeNull();
    expect(screen.queryByText(/costs/i)).toBeNull();
    expect(screen.queryByText('Cost for one request')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Change the goals' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Quiet Example Co/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Sales' })).toBeTruthy();
  });

  it('says not yet available with an empty book, never zero', async () => {
    const { container } = home(book());
    expect(screen.getAllByText('Not yet available').length).toBeGreaterThan(8);
    expect(screen.queryByText(/AED/)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Who to talk to' })).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });
});

describe('Sales', () => {
  it('shows the figures, follows the picked month and passes axe', async () => {
    const { container } = show(<SalesClient view={salesView(december())} />);
    expect(screen.getByText('AED 177,400')).toBeTruthy();
    expect(screen.getByText('AED 2,128,800')).toBeTruthy();
    expect(screen.getByText('Projection')).toBeTruthy();
    expect(within(region('What people buy')).getByText('Extras')).toBeTruthy();
    expect(within(region('Where new sales came from')).getByText(/Plus members have no stored source/)).toBeTruthy();
    const change = region('Why December changed');
    expect(within(change).getByText(/End of month 177\.4k/)).toBeTruthy();
    expect(await violations(container)).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Nov' }));
    expect(within(region('Why November changed')).getByText(/End of month 163\.9k/)).toBeTruthy();
  });

  it('says not yet available with an empty book', async () => {
    const { container } = show(<SalesClient view={salesView(book())} />);
    expect(screen.getAllByText('Not yet available').length).toBeGreaterThanOrEqual(8);
    expect(screen.queryByText(/AED \d/)).toBeNull();
    expect(await violations(container)).toEqual([]);
  });
});
