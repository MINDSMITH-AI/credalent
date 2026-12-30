import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvoiceError } from '@/features/ops/domain/invoices.ts';
import { documentFixture, INVOICE, WORKSPACE } from '@/features/ops/domain/invoices.fixture.ts';
import BillingDetailsPage from '../details/[workspaceId]/page.tsx';
import BillingPage from '../page.tsx';
import FinanceSettingsPage from '../settings/page.tsx';
import InvoicePage from './[workspaceId]/[id]/page.tsx';
import { GET } from './[workspaceId]/[id]/pdf/route.ts';
import NewInvoicePage from './new/page.tsx';
import InvoicesPage from './page.tsx';
import TransactionsPage from '../transactions/page.tsx';

// AIV-P5-046 to AIV-P5-051, AIV-P5-053: every invoice page and the PDF are for operators. The pilot's 404 is the billing
// layout's test. Synthetic ids.
const operator = vi.fn<() => Promise<{ userId: string }>>();
const read = vi.fn();
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  businessBook: () => read('book'),
  workspaceSubscriptions: () => read('subscriptions') ?? [],
  invoiceCustomers: () => read('customers') ?? [],
  listInvoices: () => read('list') ?? [],
  getInvoice: (ref: unknown) => read('invoice', ref),
  getInvoicePdf: (ref: unknown) => read('pdf', ref),
  getBillingDetails: () => read('details'),
  getFinanceSettings: () => read('settings'),
  billingToday: () => '2026-12-11',
  invoiceEmailsOn: () => true,
}));

const warn = vi.hoisted(() => vi.fn());
vi.mock('@credalent/observability', async (original) => ({
  ...(await original<typeof import('@credalent/observability')>()),
  log: { warn },
}));

const params = Promise.resolve({ workspaceId: WORKSPACE, id: INVOICE });
const wrong = Promise.resolve({ workspaceId: 'x', id: 'y' });
const searchParams = Promise.resolve({});
const props = { params, searchParams };
const pdf = (at = params, url = 'https://credalent.example/pdf') => GET(new Request(url), { params: at });

beforeEach(() => {
  read.mockReset();
  operator.mockResolvedValue({ userId: '0190d4a2-0000-7000-8000-00000000a001' });
});

describe('the invoice pages (server)', () => {
  // SAFETY: mutation check (AIV-P2-246): removed it from the Transactions page -> its case failed
  // SAFETY: mutation check: `await platformOperator(...)` removed from each page and the PDF route in turn -> its case failed
  it.each([
    ['Billing', () => BillingPage()],
    ['Invoices', () => InvoicesPage(props)],
    ['Transactions', () => TransactionsPage(props as never)],
    ['Create an invoice', () => NewInvoicePage(props as never)],
    ['One invoice', () => InvoicePage(props)],
    ['Finance settings', () => FinanceSettingsPage()],
    ['Billing details', () => BillingDetailsPage(props)],
    ['The PDF', () => pdf()],
  ])('%s: a non-operator is refused before anything is read', async (_name, open) => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(open()).rejects.toThrow('403');
    expect(read).not.toHaveBeenCalled();
  });

  it('an invoice that does not exist, or an id that is none, is not found', async () => {
    await expect(InvoicePage(props)).rejects.toThrow('404');
    await expect(InvoicePage({ params: wrong, searchParams })).rejects.toThrow('404');
    read.mockImplementation((what: string) =>
      what === 'invoice' ? documentFixture({}) : { customer: 'Gulf Talent Partners', details: null },
    );
    await expect(InvoicePage(props)).resolves.toBeTruthy();
  });

  it('the PDF is a private download named by its number, from the ids alone', async () => {
    read.mockReturnValue({ bytes: new Uint8Array([1, 2]), number: 'CR-INV-2026-0142' });
    const response = await pdf(params, 'https://credalent.example/pdf?total=1&customer=Other');
    expect(read).toHaveBeenCalledExactlyOnceWith('pdf', { workspaceId: WORKSPACE, id: INVOICE });
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="CR-INV-2026-0142.pdf"');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(warn).not.toHaveBeenCalled();
    read.mockReturnValue(null);
    expect((await pdf()).status).toBe(404);
    expect((await pdf(wrong)).status).toBe(404);
    // The log has the id asked for, and nothing of what was no id.
    expect(warn.mock.calls.map(([fields]) => fields)).toEqual([
      { area: 'ops', 'invoice.id': INVOICE },
      { area: 'ops', 'invoice.id': undefined },
    ]);
  });

  it('a reverse-charge draft has no PDF yet, and the answer says why', async () => {
    read.mockRejectedValue(new InvoiceError('reverse_charge_wording'));
    const response = await pdf();
    expect(response.status).toBe(409);
    expect(await response.text()).toContain('the tax adviser has not given its wording');
    read.mockRejectedValue(new Error('db down'));
    await expect(pdf()).rejects.toThrow('db down');
  });
});
