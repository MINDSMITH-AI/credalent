import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BusinessLayout from './layout.tsx';
import CustomersLayout from './customers/layout.tsx';
import * as customers from './customers/page.tsx';
import * as people from './how-people-come/page.tsx';
import * as home from './(home)/page.tsx';
import * as pilot from './pilot/page.tsx';
import ProfitLayout from './profit/layout.tsx';
import * as profit from './profit/page.tsx';
import ReportLayout from './report/layout.tsx';
import * as report from './report/page.tsx';
import SalesLayout from './sales/layout.tsx';
import * as sales from './sales/page.tsx';
import * as support from './support/page.tsx';
import WhatIfLayout from './what-if/layout.tsx';
import * as whatIf from './what-if/page.tsx';

// AIV-P2-222 to AIV-P2-224: every business page asks for its own action and, when it holds sales, is not found in the
// pilot. Which role has which action is server/operator.test.ts.
const state = vi.hoisted(() => ({ may: [] as string[], pilot: false }));
const businessBook = vi.hoisted(() => vi.fn());
vi.mock('@/server/operator', () => ({
  platformOperator: async (action: string) => {
    if (!state.may.includes(action)) throw new Error('403');
    return { role: 'admin' };
  },
  notInPilot: () => {
    if (state.pilot) throw new Error('404');
  },
  businessBook,
}));

type Layout = (props: { children: ReactNode }) => Promise<ReactNode>;
type Page = { default: (props: never) => Promise<unknown>; generateMetadata: () => Promise<unknown> };
const searchParams = { searchParams: Promise.resolve({}) } as never;
const parts = (page: Page, layout?: Layout) => [
  () => page.default(searchParams),
  () => page.generateMetadata(),
  ...(layout ? [() => layout({ children: null })] : []),
];
const money = { profit: parts(profit, ProfitLayout), 'what if': parts(whatIf, WhatIfLayout) };
const sold = {
  sales: parts(sales, SalesLayout),
  customers: parts(customers, CustomersLayout),
  report: parts(report, ReportLayout),
};
const open = {
  home: parts(home, BusinessLayout),
  people: parts(people),
  support: parts(support),
  pilot: parts(pilot),
};

beforeEach(() => {
  vi.clearAllMocks();
  state.may = ['business.view', 'business.money'];
  state.pilot = false;
});

describe('who may open a business page', () => {
  // SAFETY: mutation check: asked for business.view in the Profit and What if pages and layouts, one at a time -> this
  // test failed each time
  it.each(Object.entries(money))('refuses %s to a role that sees sales but not money', async (_, asks) => {
    state.may = ['business.view'];
    for (const ask of asks) await expect(ask()).rejects.toThrow('403');
    expect(businessBook).not.toHaveBeenCalled();
  });

  it.each(Object.entries({ ...sold, ...open }))('refuses %s to a role without the business pages', async (_, asks) => {
    state.may = [];
    for (const ask of asks) await expect(ask()).rejects.toThrow('403');
    expect(businessBook).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed notInPilot() from each of these pages and layouts, one at a time -> this test
  // failed each time
  it.each(Object.entries({ ...money, ...sold }))('does not find %s while the pilot runs', async (_, asks) => {
    state.pilot = true;
    for (const ask of asks) await expect(ask()).rejects.toThrow('404');
    expect(businessBook).not.toHaveBeenCalled();
  });

  it('opens the pilot page in place of My business while the pilot runs', async () => {
    businessBook.mockResolvedValue({ pilot: true });
    await expect(home.default(searchParams)).rejects.toMatchObject({
      digest: expect.stringContaining('/ops/business/pilot'),
    });
  });
});
