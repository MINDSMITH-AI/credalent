import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { describe, expect, it } from 'vitest';
import { checkBilling } from './billingFields.ts';
import { documentFixture, rowFixture } from './invoices.fixture.ts';
import { invoicePaper } from './invoicePaper.ts';
import { filtered, filterOf, invoiceTiles, lastMonth, lineOf, stateOf } from './invoices.ts';

// AIV-P5-048 to AIV-P5-050. Synthetic customers and figures.
const rows = [
  rowFixture({ id: 'd', status: 'draft', number: null, issuedOn: null, dueOn: null, totalMinor: 456_750 }),
  rowFixture({ id: 's' }),
  rowFixture({
    id: 'o',
    customer: 'Example Retail Group',
    issuedOn: '2026-11-01',
    dueOn: '2026-12-01',
    overdueDays: 10,
    totalMinor: 414_750,
  }),
  rowFixture({ id: 'p', status: 'paid', issuedOn: '2026-11-01', dueOn: '2026-12-01', paidOn: '2026-12-01' }),
  rowFixture({ id: 'l', status: 'paid', issuedOn: '2026-10-01', dueOn: '2026-10-31', paidOn: '2026-11-03' }),
  rowFixture({ id: 'c', kind: 'credit_note', number: 'CR-CN-2026-0001', totalMinor: 25_200 }),
];

describe('the invoices list', () => {
  it('says a late invoice is overdue, and filters each kind once', () => {
    expect(rows.map(stateOf)).toEqual(['draft', 'sent', 'overdue', 'paid', 'paid', 'credit_note']);
    expect(filtered(rows, 'sent').map((r) => r.id)).toEqual(['s']);
    expect(filtered(rows, 'all')).toHaveLength(6);
    expect(filterOf('overdue')).toBe('overdue');
    expect(filterOf('x')).toBe('all');
  });

  it('counts what was issued last month, never the draft or the credit note', () => {
    const tiles = invoiceTiles(rows, '2026-12-11');
    expect(tiles.issued).toEqual({ minor: 607_950, count: 2 });
    expect(lastMonth('2027-01-31')).toBe('2026-12');
    expect(tiles.overdue).toEqual({ minor: 414_750, count: 1, customer: 'Example Retail Group', days: 10 });
    expect(tiles.drafts).toBe(1);
    // One of the two paid in the last six months was paid by its due day.
    expect(tiles.onTime).toBe(0.5);
  });

  it('takes what was credited off what is overdue', () => {
    const late = rowFixture({ overdueDays: 2, totalMinor: 193_200, creditedMinor: 25_200, credited: 'part' });
    expect(invoiceTiles([late], '2026-12-11').overdue?.minor).toBe(168_000);
  });

  it('has no figure at all before the first invoice, and no share before the first payment', () => {
    expect(invoiceTiles([], '2026-12-11')).toEqual({ issued: null, overdue: null, drafts: null, onTime: null });
    expect(invoiceTiles([rowFixture({})], '2026-12-11').onTime).toBeNull();
  });
});

describe('a typed line', () => {
  it.each([
    [
      { name: ' Workshop ', quantity: '2', unit: '500.50' },
      { name: 'Workshop', quantity: 2, unitMinor: 50_050 },
    ],
    // Pasted from a document: a right-to-left mark, a tab and an accent in two parts.
    [
      { name: '\u200fCafe\u0301\tday', quantity: '1', unit: '5' },
      { name: 'Café day', quantity: 1, unitMinor: 500 },
    ],
    [{ name: '', quantity: '1', unit: '5' }, null],
    [{ name: 'ورشة عمل', quantity: '1', unit: '5' }, null],
    [{ name: 'Workshop', quantity: '1.5', unit: '5' }, null],
    [{ name: 'Workshop', quantity: '0', unit: '5' }, null],
    [{ name: 'Workshop', quantity: '1', unit: '-5' }, null],
    [{ name: 'Workshop', quantity: '1', unit: '' }, null],
  ])('%o', (typed, line) => expect(lineOf(typed)).toEqual(line));
});

describe('the billing forms', () => {
  const settings = {
    legalName: 'Credalent Example FZ-LLC',
    address: 'Example Tower\nDubai',
    trn: '100 2345 6789 0003',
    accountName: 'Credalent Example FZ-LLC',
    iban: 'ae07 0331 2345 6789 0123 456',
    billingEmail: 'billing@example.com',
  };
  const reason = 'First entry of our details';

  it('reads a TRN and an IBAN typed with spaces', () => {
    expect(checkBilling('settings', settings, reason)).toMatchObject({
      ok: true,
      settings: { trn: '100234567890003', iban: 'AE070331234567890123456' },
    });
  });

  it('names the field that is wrong', () => {
    expect(checkBilling('settings', { ...settings, trn: '123', iban: 'AE08 0331', legalName: ' ' }, 'short')).toEqual({
      ok: false,
      errors: { trn: 'trn', iban: 'iban', legalName: 'required', reason: 'reason' },
    });
  });

  it('refuses letters the PDF cannot print, and says so', () => {
    expect(checkBilling('settings', { ...settings, legalName: 'شركة المثال' }, reason)).toEqual({
      ok: false,
      errors: { legalName: 'letters' },
    });
    expect(
      checkBilling('settings', { ...settings, legalName: '\u200fSociété Exemple – “Łódź”' }, reason),
    ).toMatchObject({
      ok: true,
    });
  });

  it('takes a customer with no TRN, and refuses a contact with no email', () => {
    const details = {
      legalName: 'Gulf Talent Partners',
      address: 'Dubai',
      trn: '',
      contactName: 'Maya Haddad',
      countryKey: 'ae',
    };
    expect(
      checkBilling('details', { ...details, contactEmail: 'finance@gulftalent.example.com' }, reason),
    ).toMatchObject({ ok: true, details: { trn: null } });
    expect(checkBilling('details', details, reason)).toMatchObject({ ok: false });
  });

  it('holds only a UAE customer to a 15-digit TRN', () => {
    const { buyer } = documentFixture({});
    const values = { ...buyer, trn: '201912345K' };
    expect(checkBilling('details', values, reason)).toEqual({ ok: false, errors: { trn: 'trn' } });
    expect(checkBilling('details', { ...values, countryKey: 'sg' }, reason)).toMatchObject({
      ok: true,
      details: { countryKey: 'sg', trn: '201912345K' },
    });
    expect(checkBilling('details', { ...values, countryKey: 'sg', trn: 'x'.repeat(41) }, reason)).toEqual({
      ok: false,
      errors: { trn: 'tooLong' },
    });
  });
});

const words = async (change: Parameters<typeof documentFixture>[0]) =>
  invoicePaper(documentFixture(change), await getTranslations(defaultLocale, defaultTimeZone));

describe('what an invoice prints', () => {
  it('prints a sent invoice from what it was issued with', async () => {
    const paper = await words({});
    expect(paper).toMatchObject({ title: 'Tax invoice', watermark: null, number: 'CR-INV-2026-0142' });
    expect(paper.state).toBe('Due 10 January 2027');
    expect(paper.rows.map((r) => [r.title, r.quantity, r.vat, r.amount.replace(/\s/g, ' ')])).toEqual([
      ['Team plan, monthly', '1', '5%', 'AED 1,450.00'],
      ['Extra members', '2', '5%', 'AED 240.00'],
      ['Evidence checks above the plan', '30', '5%', 'AED 150.00'],
    ]);
    // Usage is billed after its month.
    expect(paper.rows[2]?.detail).toBe('Used in Nov 2026');
    expect(paper.totals.map(({ label, value }) => `${label} ${value.replace(/\s/g, ' ')}`)).toEqual([
      'Subtotal AED 1,840.00',
      'VAT 5% AED 92.00',
      'Total due AED 1,932.00',
    ]);
    expect(paper.pay?.lines.at(-1)).toBe('Reference: CR-INV-2026-0142');
    expect(paper.contact).toBe('Billing contact: Maya Haddad · finance@gulftalent.example.com');
  });

  it('marks a draft, and says what finance has not filled in', async () => {
    const paper = await words({
      status: 'draft',
      number: null,
      issuedOn: null,
      dueOn: null,
      seller: null,
      buyer: null,
    });
    expect(paper.watermark).toBe('Draft');
    expect(paper.number).toBe('Given when sent');
    expect(paper.pay?.lines[1]).toBe('IBAN: set by finance');
    expect(paper.contact).toBeNull();
  });

  it('prints a reverse-charge draft with no VAT, the customer’s own tax number and a placeholder for the wording', async () => {
    const { buyer } = documentFixture({});
    const paper = await words({
      status: 'draft',
      vatTreatment: 'reverse_charge',
      vatRateBp: 0,
      vatMinor: 0,
      totalMinor: 184_000,
      buyer: buyer && { ...buyer, countryKey: 'sg', trn: '201912345K' },
    });
    expect(paper.rows[0]?.vat).toBe('None');
    expect(paper.totals.map(({ label, value }) => `${label} ${value.replace(/\s/g, ' ')}`)).toEqual([
      'Subtotal AED 1,840.00',
      'VAT, reverse charge AED 0.00',
      'Total due AED 1,840.00',
    ]);
    expect(paper.blocks[1]?.lines.at(-1)).toBe('Tax number 201912345K');
    expect(paper.placeholder?.label).toBe('Placeholder');
    expect((await words({})).placeholder).toBeNull();
  });

  it('prints a credit note against its invoice, with nothing to pay', async () => {
    const paper = await words({ kind: 'credit_note', credits: { id: 'x', number: 'CR-INV-2026-0142' }, dueOn: null });
    expect(paper).toMatchObject({ title: 'Tax credit note', state: 'Against invoice CR-INV-2026-0142', pay: null });
    expect(paper.totals.at(-1)?.label).toBe('Total credited');
  });
});
