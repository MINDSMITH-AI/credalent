// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { INVOICE, rowFixture, WORKSPACE } from '../domain/invoices.fixture.ts';
import type { InvoiceListRow } from '../domain/invoices.ts';
import type { TransactionFilters } from '../domain/transactionFilters.ts';
import { transactionsView } from '../domain/transactions.ts';
import { Transactions } from './Transactions.tsx';

// AIV-P2-246. Synthetic company and figures.
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const filters: TransactionFilters = { from: '2026-12-01', to: '2026-12-31' };
const page = (rows: InvoiceListRow[], asked: TransactionFilters = filters, formKey = 'first') => (
  <IntlProvider {...intl}>
    <Transactions
      filters={asked}
      companies={[{ id: WORKSPACE, name: 'QA Blue Falcon' }]}
      view={transactionsView(rows, { ...asked, page: 1 })}
      pageSize={10}
      formKey={formKey}
    />
  </IntlProvider>
);
const show = (rows: InvoiceListRow[], asked?: TransactionFilters) => render(page(rows, asked));
const text = () => (document.body.textContent ?? '').replace(/\u00a0/g, ' ');
const clean = async () => {
  const { violations } = await axe.run(document.body, {
    rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
  });
  expect(violations.map((v) => v.id)).toEqual([]);
};

const paid = rowFixture({
  customer: 'QA Blue Falcon',
  number: 'CR-INV-2026-0007',
  status: 'paid',
  paidOn: '2026-12-20',
  paidReference: 'TT-88',
  totalMinor: 105_000,
  credited: 'part',
});
const note = rowFixture({
  id: 'n2',
  customer: 'QA Blue Falcon',
  kind: 'credit_note',
  number: 'CR-CN-2026-0002',
  issuedOn: '2026-12-15',
  totalMinor: 21_000,
  credits: { id: INVOICE, number: 'CR-INV-2026-0007' },
});

it('shows each event with its record link, the totals with their basis, and what is left out; nothing edits or downloads', async () => {
  show([paid, note]);
  const links = within(screen.getByRole('table')).getAllByRole('link');
  expect(links.map((link) => link.textContent)).toEqual([
    'TT-88, for CR-INV-2026-0007',
    'CR-CN-2026-0002, for CR-INV-2026-0007',
    'CR-INV-2026-0007',
  ]);
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    `/ops/billing/invoices/${WORKSPACE}/${INVOICE}`,
    `/ops/billing/invoices/${WORKSPACE}/n2`,
    `/ops/billing/invoices/${WORKSPACE}/${INVOICE}`,
  ]);
  expect(text()).toContain('-AED 210.00');
  expect(text()).toContain('Invoiced, incl. VATAED 1,050.00Observed');
  expect(text()).toContain('Credited, incl. VATAED 210.00Observed');
  expect(text()).toContain('Paid, incl. VATAED 840.00ObservedWorked out, see the note below');
  expect(text()).toContain('the invoice total minus the credit notes issued on or before the paid date');
  expect(text()).toContain('Candidate Plus payments are not listed');
  expect(text()).toContain('Correct a mistake with a credit note');
  // The only controls are the filters: links to records, "Clear filters" and "Apply".
  expect(screen.queryAllByRole('button', { name: /download|export|delete|\bedit/i })).toEqual([]);
  expect(screen.queryAllByRole('link', { name: /download|export|delete|\bedit/i })).toEqual([]);
  await clean();
});

it('an empty period says so, and shows no figure', async () => {
  show([]);
  expect(screen.getByText('There is nothing in this period.')).toBeTruthy();
  expect(screen.getAllByText('Not yet available')).toHaveLength(3);
  expect(text()).not.toContain('AED');
  expect(text()).not.toContain('Worked out');
  await clean();
});

it('a type with nothing in a period that has events does not call the period empty', () => {
  show([paid], { ...filters, type: 'credit_note' });
  expect(screen.getByText('Nothing of this type in this period.')).toBeTruthy();
  expect(screen.queryByText('There is nothing in this period.')).toBeNull();
});

it('a chosen company with nothing in the period is named as the reason', () => {
  show([paid], { ...filters, company: '0190d4a2-0000-4000-8000-00000000b002' });
  expect(screen.getByText('Nothing for this company in this period.')).toBeTruthy();
  expect(screen.getAllByText('Not yet available')).toHaveLength(3);
});

it('a From cleared and applied shows the date used again, though the range is the one already shown', async () => {
  const { rerender } = show([paid]);
  const user = userEvent.setup();
  await user.clear(screen.getByLabelText('From'));
  expect(screen.getByLabelText<HTMLInputElement>('From').value).toBe('');
  // What the server answers: the same corrected filters, in a new render.
  rerender(page([paid], filters, 'second'));
  expect(screen.getByLabelText<HTMLInputElement>('From').value).toBe('2026-12-01');
});

it('the filters are reached and submitted by keyboard, with their values in the form', async () => {
  show([paid]);
  const user = userEvent.setup();
  const from = screen.getByLabelText<HTMLInputElement>('From');
  expect(from.value).toBe('2026-12-01');
  expect(screen.getByLabelText<HTMLInputElement>('To').value).toBe('2026-12-31');
  await user.tab();
  expect(document.activeElement).toBe(from);
  const form = from.closest('form');
  expect(form?.getAttribute('action')).toBe('/ops/billing/transactions');
  expect([...new FormData(form ?? undefined).keys()]).toEqual(['from', 'to', 'type', 'company']);
  expect(screen.getByRole('button', { name: 'Apply' }).getAttribute('type')).toBe('submit');
});
