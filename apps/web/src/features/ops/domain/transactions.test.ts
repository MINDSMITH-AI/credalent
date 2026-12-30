import { describe, expect, it } from 'vitest';
import { rowFixture, WORKSPACE } from './invoices.fixture.ts';
import { transactionFilters, transactionsHref } from './transactionFilters.ts';
import { transactionsOf, transactionsView } from './transactions.ts';

// AIV-P2-246. Synthetic companies and figures: the ticket's own examples.
const PALM = '0190d4a2-0000-4000-8000-00000000b002';
const invoice = rowFixture({
  id: 'i7',
  customer: 'QA Blue Falcon',
  number: 'CR-INV-2026-0007',
  issuedOn: '2026-12-12',
  status: 'paid',
  paidOn: '2026-12-20',
  paidReference: 'TT-88',
  totalMinor: 105_000,
});
const note = (id: string, issuedOn: string) =>
  rowFixture({
    id,
    customer: 'QA Blue Falcon',
    kind: 'credit_note',
    number: `CR-CN-2026-${id}`,
    issuedOn,
    totalMinor: 21_000,
    credits: { id: 'i7', number: 'CR-INV-2026-0007' },
  });
const other = rowFixture({
  id: 'i8',
  workspaceId: PALM,
  customer: 'QA Palm Tech',
  number: 'CR-INV-2026-0008',
  issuedOn: '2026-12-12',
  totalMinor: 105_000,
});
const rows = [invoice, note('0002', '2026-12-15'), other];
const december = { from: '2026-12-01', to: '2026-12-31', page: 1 };
const shown = (view: ReturnType<typeof transactionsView>) =>
  view.rows.map((one) => [one.day, one.type, one.amountMinor]);

describe('transactionsOf', () => {
  // SAFETY: mutation check: the whole draft guard line removed from transactionsOf -> this test failed. Its status half
  // alone fails no test: an undone send has no issued day either.
  it('has no row for a draft, an undone send among them, which keeps its number', () => {
    const drafts = [
      rowFixture({ status: 'draft', number: null, issuedOn: null }),
      rowFixture({ status: 'draft', number: 'CR-INV-2026-0009', issuedOn: null }),
    ];
    expect(transactionsOf(drafts)).toEqual([]);
  });

  it('shows a credit note of nothing as 0, not -0', () => {
    expect(transactionsOf([{ ...note('0004', '2026-12-15'), totalMinor: 0 }])[0]?.amountMinor).toBe(0);
  });

  it('counts in a payment only the credit notes issued on or before the paid day', () => {
    const later = [...rows, note('0003', '2026-12-22')];
    expect(transactionsOf(later).find((one) => one.type === 'payment')?.amountMinor).toBe(84_000);
    expect(transactionsOf([invoice, note('0002', '2026-12-20')])[1]?.amountMinor).toBe(84_000);
  });
});

describe('transactionsView', () => {
  it('lists a payment, a credit note and the invoices, newest first, with totals', () => {
    const view = transactionsView(rows, december);
    expect(shown(view)).toEqual([
      ['2026-12-20', 'payment', 84_000],
      ['2026-12-15', 'credit_note', -21_000],
      ['2026-12-12', 'invoice', 105_000],
      ['2026-12-12', 'invoice', 105_000],
    ]);
    // Same day: by number, whatever order they were read in.
    expect(view.rows.slice(2).map((one) => one.row.number)).toEqual(['CR-INV-2026-0008', 'CR-INV-2026-0007']);
    expect(transactionsView(rows.toReversed(), december).rows).toEqual(view.rows);
    expect(view.totals).toEqual({ invoicedMinor: 210_000, creditedMinor: 21_000, paidMinor: 84_000 });
  });

  it('filters by company and type; the totals follow the company and dates but not the type', () => {
    const palm = transactionsView(rows, { ...december, company: PALM });
    expect(shown(palm)).toEqual([['2026-12-12', 'invoice', 105_000]]);
    expect(palm.totals).toEqual({ invoicedMinor: 105_000, creditedMinor: 0, paidMinor: 0 });
    const notes = transactionsView(rows, { ...december, type: 'credit_note' });
    expect(notes.total).toBe(1);
    expect(notes.totals?.paidMinor).toBe(84_000);
  });

  it('includes both ends of the date range', () => {
    expect(transactionsView(rows, { from: '2026-12-15', to: '2026-12-20', page: 1 }).total).toBe(2);
    expect(transactionsView(rows, { from: '2026-12-16', to: '2026-12-19', page: 1 }).total).toBe(0);
  });

  it('has no totals, not zeros, for a period with nothing in it', () => {
    expect(transactionsView(rows, { from: '2027-01-01', to: '2027-01-31', page: 1 }).totals).toBeNull();
  });

  it('pages 10 at a time, with totals over every page', () => {
    const many = Array.from({ length: 25 }, (_, i) => rowFixture({ id: `r${i}`, totalMinor: 100 }));
    const view = transactionsView(many, { ...december, page: 9 });
    expect([view.page, view.pages, view.rows.length, view.total]).toEqual([3, 3, 5, 25]);
    expect(view.totals?.invoicedMinor).toBe(2_500);
  });
});

describe('transactionFilters', () => {
  it.each([
    ['only From, after this month', { from: '2027-01-10' }, '2027-01-10', '2027-01-31'],
    ['only To, before this month', { to: '2026-11-30' }, '2026-11-01', '2026-11-30'],
    ['From cleared in the form', { from: '', to: '2026-11-15' }, '2026-11-01', '2026-11-15'],
    ['both, the wrong way round', { from: '2026-12-31', to: '2026-11-01' }, '2026-11-01', '2026-12-31'],
  ])('%s', (_name, raw, from, to) => {
    expect(transactionFilters(raw, '2026-12-30')).toMatchObject({ from, to });
  });

  it('defaults to the whole Gulf month of today, and drops what is not a day, a type or an opaque id', () => {
    expect(transactionFilters({}, '2027-02-03')).toEqual({ from: '2027-02-01', to: '2027-02-28', page: 1 });
    const bad = { from: '31/12/2026', to: '', type: 'refund', company: 'QA Palm Tech', page: '-1' };
    expect(transactionFilters(bad, '2026-12-30')).toEqual({ from: '2026-12-01', to: '2026-12-31', page: 1 });
    const asked = { from: '2026-11-01', to: '2026-11-30', type: 'payment', company: WORKSPACE, page: '2' };
    const filters = transactionFilters(asked, '2026-12-30');
    expect(filters).toEqual({ ...asked, page: 2 });
    expect(transactionsHref(filters, 3)).toBe(
      `/ops/billing/transactions?from=2026-11-01&to=2026-11-30&type=payment&company=${WORKSPACE}&page=3`,
    );
  });
});
