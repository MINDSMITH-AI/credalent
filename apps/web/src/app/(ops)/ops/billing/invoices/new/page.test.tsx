import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import NewInvoicePage from './page.tsx';

// AIV-P2-245: "Create invoice" on a company's tab. Only a customer's own id is chosen. Synthetic ids.
const FALCON = '0190d4a2-0000-7000-8000-0000000000b2';
vi.mock('@/server/operator', () => ({
  platformOperator: async () => ({ userId: 'op', role: 'owner' }),
  invoiceCustomers: async () => [{ id: '0190d4a2-0000-7000-8000-0000000000b2', name: 'QA Blue Falcon' }],
}));

const chosen = async (workspace?: string | string[]) => {
  const page = (await NewInvoicePage({
    params: Promise.resolve({}),
    searchParams: Promise.resolve({ workspace }),
  } as PageProps<'/ops/billing/invoices/new'>)) as ReactElement<{
    children: [unknown, ReactElement<{ chosen: string }>];
  }>;
  return page.props.children[1].props.chosen;
};

describe('a company chosen already', () => {
  it('is the one in the address', async () => {
    expect(await chosen(FALCON)).toBe(FALCON);
  });

  // SAFETY: mutation check: passed the address's value on without looking it up -> these failed
  it.each([
    ['an unknown id', '0190d4a2-0000-7000-8000-0000000000ff'],
    ['a malformed one', '<script>falcon'],
    ['two of them', [FALCON, FALCON]],
    ['none', undefined],
  ])('is nobody for %s, and the page still opens', async (_case, workspace) => {
    expect(await chosen(workspace)).toBe('');
  });
});
