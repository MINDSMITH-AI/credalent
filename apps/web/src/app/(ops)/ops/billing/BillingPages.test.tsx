// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { BillingDetailsCard } from '@/features/ops/components/BillingDetailsCard.tsx';
import { BillingOverview } from '@/features/ops/components/BillingOverview.tsx';
import { documentFixture, INVOICE, rowFixture, WORKSPACE } from '@/features/ops/domain/invoices.fixture.ts';
import {
  INVOICE_FILTERS,
  invoiceTiles,
  type InvoiceFilter,
  type InvoiceListRow,
} from '@/features/ops/domain/invoices.ts';
import { InvoicesClient } from './invoices/InvoicesClient.tsx';
import { StartInvoiceClient } from './invoices/new/StartInvoiceClient.tsx';
import { BillingFormClient } from './settings/BillingFormClient.tsx';

// AIV-P5-046, AIV-P5-048, AIV-P5-053: the Billing pages with their controllers. Synthetic customers and figures.
const call = vi.fn();
const router = { push: vi.fn(), replace: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/features/ops/services/invoices.ts', () => ({
  openInvoiceDraft: (input: unknown) => call('open', input),
  saveSettings: (input: unknown) => call('settings', input),
  saveDetails: (input: unknown) => call('details', input),
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
const show = (ui: ReactNode) => render(<IntlProvider {...intl}>{ui}</IntlProvider>);
const plain = (element: HTMLElement) => (element.textContent ?? '').replace(/\u00a0/g, ' ');
const user = userEvent.setup();
const clean = async () => {
  const { violations } = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations.map((v) => v.id)).toEqual([]);
};

beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  vi.clearAllMocks();
  call.mockResolvedValue({ ok: true, value: undefined });
});
afterEach(cleanup);

const COUNTRIES = [
  { key: 'ae', label: 'United Arab Emirates' },
  { key: 'sg', label: 'Singapore' },
];
const list = (rows: InvoiceListRow[], filter: InvoiceFilter = 'all') => (
  <InvoicesClient
    rows={rows}
    counts={
      Object.fromEntries(INVOICE_FILTERS.map((f) => [f, f === 'all' ? rows.length : 0])) as Record<
        InvoiceFilter,
        number
      >
    }
    tiles={invoiceTiles(rows, '2026-12-11')}
    filter={filter}
    page={1}
    pages={1}
    total={rows.length}
    pageSize={10}
    month="2026-11-01"
  />
);

it('the list says how late an invoice is, offers its reminder, and filters through the URL', async () => {
  show(
    list([
      rowFixture({}),
      rowFixture({ id: 'late', number: 'CR-INV-2026-0130', issuedOn: '2026-11-01', overdueDays: 10 }),
    ]),
  );
  const late = screen.getByRole('row', { name: /CR-INV-2026-0130/ });
  expect(plain(late)).toContain('Overdue 10 days');
  expect(within(late).getByRole('link', { name: 'Send a payment reminder for CR-INV-2026-0130' })).toBeTruthy();
  expect(screen.getByText('Issued in Nov 2026')).toBeTruthy();
  await user.click(screen.getByRole('radio', { name: /Overdue/ }));
  expect(router.replace).toHaveBeenCalledWith('/ops/billing/invoices?status=overdue');
  await clean();
});

it('says in words which invoices were credited, in part and in full', () => {
  show(
    list([
      rowFixture({ credited: 'part', creditedMinor: 25_200 }),
      rowFixture({ id: 'whole', number: 'CR-INV-2026-0130', credited: 'whole', creditedMinor: 193_200 }),
    ]),
  );
  expect(plain(screen.getByRole('row', { name: /CR-INV-2026-0142/ }))).toContain('Partly credited');
  expect(within(screen.getByRole('row', { name: /CR-INV-2026-0130/ })).getByText('Credited')).toBeTruthy();
});

it('offers no PDF of a reverse-charge draft, which has no legal wording yet', () => {
  show(
    list([
      rowFixture({ status: 'draft', number: null, vatTreatment: 'reverse_charge' }),
      rowFixture({ id: 'issued', vatTreatment: 'reverse_charge' }),
    ]),
  );
  const downloads = screen.getAllByRole('link', { name: /^Download/ }).map((link) => link.getAttribute('aria-label'));
  expect(downloads).toHaveLength(1);
  expect(downloads[0]).toContain('CR-INV-2026-0142');
});

it('before the first invoice there is no row and no figure', () => {
  show(list([]));
  expect(screen.getByText('There are no invoices yet.')).toBeTruthy();
  expect(screen.getAllByText('Not yet available')).toHaveLength(4);
});

it('the Billing page reads each subscription in one row, and has no revenue figure before one is paid for', async () => {
  const view = {
    mrrMinor: null,
    paying: null,
    trials: 0,
    ending: 0,
    overdue: null,
    drafts: null,
    subscriptions: [
      {
        workspaceId: WORKSPACE,
        customer: 'Example Retail Group',
        planName: 'Business',
        used: 5,
        members: 10,
        netMinor: 145_000,
        period: 'monthly' as const,
        renewsOn: '2027-01-01',
        endsOn: null,
        status: 'overdue' as const,
      },
    ],
    latest: [rowFixture({})],
  };
  show(<BillingOverview view={view} />);
  const row = plain(screen.getByRole('row', { name: /Example Retail Group/ }));
  for (const text of ['Business', '5 of 10', 'AED 1,450', 'Monthly', 'Invoice overdue']) expect(row).toContain(text);
  expect(screen.getAllByText('Not yet available')).toHaveLength(4);
  expect(screen.getByRole('link', { name: 'All invoices' }).getAttribute('href')).toBe('/ops/billing/invoices');
  await clean();
});

it('opens the chosen customer’s draft, and asks for a customer first', async () => {
  call.mockResolvedValue({ ok: true, value: INVOICE });
  show(<StartInvoiceClient customers={[{ id: WORKSPACE, name: 'Gulf Talent Partners' }]} />);
  await user.click(screen.getByRole('button', { name: 'Open the draft' }));
  expect(screen.getByText('Choose a customer.')).toBeTruthy();
  expect(call).not.toHaveBeenCalled();
  await user.click(screen.getByLabelText('Customer'));
  await user.click(screen.getByRole('option', { name: 'Gulf Talent Partners' }));
  await user.click(screen.getByRole('button', { name: 'Open the draft' }));
  expect(router.push).toHaveBeenCalledWith(`/ops/billing/invoices/${WORKSPACE}/${INVOICE}`);
});

it('finance settings read "Set by finance" while empty, and a wrong TRN is said at its field and not saved', async () => {
  show(<BillingFormClient form={{ kind: 'settings', stored: null }} cancelHref="/ops/billing/invoices" />);
  expect(screen.getByLabelText('Legal name').getAttribute('placeholder')).toBe('Set by finance');
  await user.type(screen.getByLabelText('TRN'), '123');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(screen.getByLabelText('TRN').getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByText('A TRN has 15 digits.')).toBeTruthy();
  expect(call).not.toHaveBeenCalled();
  await clean();
});

it('billing details are saved for their own workspace', async () => {
  const stored = documentFixture({}).buyer;
  show(
    <BillingFormClient
      form={{ kind: 'details', workspaceId: WORKSPACE, stored, countries: COUNTRIES }}
      cancelHref="/ops/billing/invoices"
    />,
  );
  await user.clear(screen.getByLabelText('Billing contact'));
  await user.type(screen.getByLabelText('Billing contact'), 'Omar Example');
  await user.type(screen.getByLabelText('Reason for the change'), 'New finance contact');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(call).toHaveBeenCalledWith('details', {
    workspaceId: WORKSPACE,
    details: { ...stored, contactName: 'Omar Example' },
    reason: 'New finance contact',
  });
  expect(await screen.findByText('Billing details saved.')).toBeTruthy();
});

it('a customer in another country has a tax number, not a TRN', async () => {
  show(
    <BillingFormClient
      form={{ kind: 'details', workspaceId: WORKSPACE, stored: null, countries: COUNTRIES }}
      cancelHref="/ops/billing/invoices"
    />,
  );
  const country = screen.getByRole('combobox', { name: 'Billing country' });
  expect(country.textContent).toContain('United Arab Emirates');
  expect(screen.getByLabelText('TRN')).toBeTruthy();
  await user.click(country);
  await user.click(await screen.findByRole('option', { name: 'Singapore' }));
  expect(screen.getByLabelText('Tax number')).toBeTruthy();
});

it('says how a customer is billed, on a card with nothing to choose', async () => {
  show(
    await BillingDetailsCard({
      workspaceId: WORKSPACE,
      details: documentFixture({}).buyer,
      vat: { country: 'United Arab Emirates', treatment: 'standard', rateBp: 500 },
      filled: true,
    }),
  );
  expect(screen.getByText('United Arab Emirates · TRN 100 2345 6789 0003 · AED · VAT: Standard, 5%')).toBeTruthy();
  expect(screen.getByText('Filled from the workspace')).toBeTruthy();
  expect(screen.queryByRole('combobox')).toBeNull();
});
