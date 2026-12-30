import type { ComponentProps, ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CompanyInvoices } from '@/features/ops/components/CompanyInvoices.tsx';
import { rowFixture } from '@/features/ops/domain/invoices.fixture.ts';
import CompanyInvoicesPage from './page.tsx';

// AIV-P2-245: 10 a page, and "Create invoice" with the company chosen. Synthetic ids.
const FALCON = '0190d4a2-0000-7000-8000-0000000000b2';
const rows = Array.from({ length: 12 }, (_, i) => rowFixture({ id: `row-${i}` }));
const listCompanyInvoices = vi.hoisted(() => vi.fn());
vi.mock('@/server/operator', () => ({
  platformOperator: async () => ({ userId: 'op', role: 'owner' }),
  billingConsole: async () => ({ userId: 'op' }),
  getWorkspaceFacts: async () => ({ id: FALCON, name: 'QA Blue Falcon' }),
  getAudit: () => ({ recordPlatform: async () => undefined }),
  listCompanyInvoices,
}));

type Table = ReactElement<ComponentProps<typeof CompanyInvoices>>;
type Footer = ReactElement<{ main: ReactElement<{ href: string }> }>;
const open = async (page?: string) => {
  listCompanyInvoices.mockResolvedValue(rows);
  const found = (await CompanyInvoicesPage({
    params: Promise.resolve({ id: FALCON }),
    searchParams: Promise.resolve({ page }),
  } as PageProps<'/ops/workspaces/[id]/invoices'>)) as ReactElement<{ children: [Table, Footer] }>;
  const [table, footer] = found.props.children;
  return { table: table.props, create: footer.props.main.props.href };
};

describe('the Invoices tab', () => {
  it.each([
    [undefined, 1, 10],
    ['2', 2, 2],
    ['9', 2, 2],
    ['x', 1, 10],
  ])('page %s shows page %i with %i rows', async (asked, page, shown) => {
    const { table } = await open(asked);
    expect([table.page, table.pages, table.rows.length, table.total]).toEqual([page, 2, shown, 12]);
    expect(listCompanyInvoices).toHaveBeenCalledWith({ id: FALCON, name: 'QA Blue Falcon' });
  });

  it('starts an invoice with the company chosen', async () => {
    expect((await open()).create).toBe(`/ops/billing/invoices/new?workspace=${FALCON}`);
  });
});
