import { describe, expect, it } from 'vitest';
import { billingDetailsSchema, financeSettingsSchema } from './billingDetails.ts';
import {
  billingPeriod,
  checkManualLines,
  creditOf,
  daysOverdue,
  numberIn,
  seriesOf,
  subscriptionLines,
  totalsOf,
  type StoredLine,
  paidMinor,
} from './invoice.ts';
import type { FirstInvoice } from './workspaceSubscription.ts';

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' }) as const;

describe('totalsOf', () => {
  it('adds the lines and puts VAT on the subtotal', () => {
    expect(
      totalsOf(
        [
          { quantity: 1, unitMinor: 149_000 },
          { quantity: 2, unitMinor: 12_000 },
        ],
        500,
      ),
    ).toEqual({ subtotalMinor: 173_000, vatMinor: 8_650, totalMinor: 181_650 });
  });

  it('rounds half a fils up, in whole numbers', () => {
    expect(totalsOf([{ quantity: 1, unitMinor: 10 }], 500).vatMinor).toBe(1);
    expect(totalsOf([{ quantity: 1, unitMinor: 9 }], 500).vatMinor).toBe(0);
  });
});

describe('numbers', () => {
  it('invoices and credit notes run in their own yearly series', () => {
    expect(numberIn(seriesOf('invoice', '2026-12-31'), 142)).toBe('CR-INV-2026-0142');
    expect(numberIn(seriesOf('credit_note', '2027-01-01'), 1)).toBe('CR-CN-2027-0001');
    expect(numberIn('CR-INV-2026', 12_345)).toBe('CR-INV-2026-12345');
  });
});

describe('daysOverdue', () => {
  const sent = { kind: 'invoice', status: 'sent', dueOn: '2026-12-15' } as const;
  it.each([
    ['2026-12-15', 0], // due today is not late
    ['2026-12-16', 1],
    ['2027-01-04', 20],
  ])('on %s it is %i days late', (today, days) => {
    expect(daysOverdue(sent, today)).toBe(days);
  });
  it('a paid invoice, a draft and a credit note are never late', () => {
    expect(daysOverdue({ ...sent, status: 'paid' }, '2027-01-04')).toBe(0);
    expect(daysOverdue({ ...sent, status: 'draft', dueOn: null }, '2027-01-04')).toBe(0);
    expect(daysOverdue({ ...sent, kind: 'credit_note' }, '2027-01-04')).toBe(0);
  });
});

describe('billingPeriod', () => {
  const monthly = { startsOn: '2026-11-15', period: 'monthly' } as const;
  it('is the month in progress, counted from the start day', () => {
    expect(billingPeriod(monthly, '2026-11-14')).toBeNull();
    expect(billingPeriod(monthly, '2026-11-15')).toEqual({
      startsOn: '2026-11-15',
      endsOn: '2026-12-14',
      planDue: true,
      usageMonth: null,
    });
    expect(billingPeriod(monthly, '2026-12-14')?.startsOn).toBe('2026-11-15');
    expect(billingPeriod(monthly, '2026-12-15')).toEqual({
      startsOn: '2026-12-15',
      endsOn: '2027-01-14',
      planDue: true,
      usageMonth: '2026-11',
    });
  });

  it('a start on the 31st comes back to the 31st after a short month', () => {
    const last = { startsOn: '2027-01-31', period: 'monthly' } as const;
    expect(billingPeriod(last, '2027-02-28')).toMatchObject({ startsOn: '2027-02-28', endsOn: '2027-03-30' });
    expect(billingPeriod(last, '2027-03-31')).toMatchObject({ startsOn: '2027-03-31', usageMonth: '2027-02' });
  });

  it('a yearly plan is due on its anniversary, and its usage every month', () => {
    const yearly = { startsOn: '2026-11-01', period: 'yearly' } as const;
    expect(billingPeriod(yearly, '2026-11-20')).toMatchObject({ planDue: true, endsOn: '2027-10-31' });
    expect(billingPeriod(yearly, '2026-12-01')).toEqual({
      startsOn: '2026-12-01',
      endsOn: '2026-12-31',
      planDue: false,
      usageMonth: '2026-11',
    });
    expect(billingPeriod(yearly, '2027-11-01')).toMatchObject({ planDue: true, endsOn: '2028-10-31' });
  });

  it('a month that starts on or after the end day is never billed', () => {
    expect(billingPeriod({ ...monthly, endsOn: '2026-12-15' }, '2026-12-20')).toBeNull();
    expect(billingPeriod({ ...monthly, endsOn: '2026-12-16' }, '2026-12-20')?.startsOn).toBe('2026-12-15');
  });
});

describe('subscriptionLines', () => {
  const first: FirstInvoice = {
    planName: 'Team',
    members: 12,
    period: 'monthly',
    base: aed(149_000),
    extra: { count: 2, amount: aed(24_000) },
    addOns: [{ key: 'interviews.live', label: 'Live interviews', amount: aed(30_000) }],
    net: aed(203_000),
    country: 'United Arab Emirates',
    vatTreatment: 'standard',
    vatRateBp: 500,
    vat: aed(10_150),
    total: aed(213_150),
    dueOn: '2026-12-31',
  };
  const plan = { included: 10, vatIncluded: false };

  it('come to what the subscription was priced at', () => {
    const lines = subscriptionLines(first, plan, null);
    expect(lines.map(({ kind, quantity, unitMinor }) => [kind, quantity, unitMinor])).toEqual([
      ['plan_monthly', 1, 149_000],
      ['extra_members', 2, 12_000],
      ['addon', 1, 30_000],
    ]);
    expect(totalsOf(lines, 500)).toEqual({ subtotalMinor: 203_000, vatMinor: 10_150, totalMinor: 213_150 });
  });

  it('usage above the quota is a line per unit, or one line when its price changed inside the month', () => {
    expect(subscriptionLines(null, plan, { units: 4, amount: aed(2_000) })).toEqual([
      { kind: 'overage', name: null, included: null, quantity: 4, unitMinor: 500 },
    ]);
    expect(subscriptionLines(null, plan, { units: 3, amount: aed(2_000) })).toMatchObject([
      { quantity: 1, unitMinor: 2_000 },
    ]);
    expect(subscriptionLines(null, plan, { units: 0, amount: aed(0) })).toEqual([]);
  });

  it('refuses another currency: amounts never mix', () => {
    expect(() =>
      subscriptionLines(null, plan, { units: 1, amount: { amountMinor: 500, currency: 'SAR' as 'AED' } }),
    ).toThrow('line_invalid');
  });
});

describe('checkManualLines', () => {
  it('trims the words and keeps whole numbers only', () => {
    expect(checkManualLines([{ name: ' Onboarding ', quantity: 1, unitMinor: 50_000 }])).toMatchObject([
      { kind: 'manual', name: 'Onboarding' },
    ]);
  });
  it.each([
    [{ name: ' ', quantity: 1, unitMinor: 1 }],
    [{ name: 'x', quantity: 0, unitMinor: 1 }],
    [{ name: 'x', quantity: 1.5, unitMinor: 1 }],
    [{ name: 'x', quantity: 1, unitMinor: -1 }],
    [{ name: 'x', quantity: 1, unitMinor: 0.5 }],
    [{ name: 'x', quantity: 1, unitMinor: Number.NaN }],
    [{ name: 'x'.repeat(121), quantity: 1, unitMinor: 1 }],
  ])('refuses %j', (line) => {
    expect(() => checkManualLines([line])).toThrow('line_invalid');
  });
});

const line = (id: string, quantity: number, unitMinor: number): StoredLine => ({
  id,
  kind: 'manual',
  name: id,
  included: null,
  quantity,
  unitMinor,
});

describe('creditOf', () => {
  const invoice = { lines: [line('a', 3, 10), line('b', 1, 1_000)], vatRateBp: 500, vatMinor: 52 };
  const none = { quantities: {}, vatMinor: 0 };

  it('takes quantities of the invoice’s own lines at its own price', () => {
    expect(creditOf(invoice, none, [{ lineId: 'b', quantity: 1 }])).toMatchObject({
      whole: false,
      lines: [{ creditsLineId: 'b', quantity: 1, unitMinor: 1_000 }],
      totals: { subtotalMinor: 1_000, vatMinor: 50, totalMinor: 1_050 },
    });
  });

  it('parts and the rest come to exactly the invoice, VAT included', () => {
    const first = creditOf(invoice, none, [{ lineId: 'a', quantity: 1 }]);
    expect(first.totals.vatMinor).toBe(1);
    const rest = creditOf(invoice, { quantities: { a: 1 }, vatMinor: 1 }, 'all');
    expect(rest).toMatchObject({ whole: true, totals: { subtotalMinor: 1_020, vatMinor: 51 } });
  });

  // SAFETY: mutation check: `whole ? vatLeft :` removed -> this test failed
  it('the last part takes the VAT that rounding left behind', () => {
    // 18 fils carry 1 of VAT; each 9 alone would carry none.
    const small = { lines: [line('a', 2, 9)], vatRateBp: 500, vatMinor: 1 };
    expect(creditOf(small, none, [{ lineId: 'a', quantity: 1 }]).totals.vatMinor).toBe(0);
    expect(creditOf(small, { quantities: { a: 1 }, vatMinor: 0 }, 'all').totals.vatMinor).toBe(1);
  });

  // SAFETY: mutation check: the `quantity > left(line)` refusal removed -> this test failed
  it('never takes back more than was charged', () => {
    expect(() => creditOf(invoice, none, [{ lineId: 'b', quantity: 2 }])).toThrow('credit_too_much');
    expect(() => creditOf(invoice, { quantities: { b: 1 }, vatMinor: 50 }, [{ lineId: 'b', quantity: 1 }])).toThrow(
      'credit_too_much',
    );
  });

  it('refuses nothing, a line of another invoice, a line named twice and a part of a unit', () => {
    expect(() => creditOf(invoice, none, [])).toThrow('credit_invalid');
    expect(() => creditOf(invoice, none, [{ lineId: 'z', quantity: 1 }])).toThrow('credit_invalid');
    expect(() =>
      creditOf(invoice, none, [
        { lineId: 'a', quantity: 2 },
        { lineId: 'a', quantity: 2 },
      ]),
    ).toThrow('credit_invalid');
    expect(() => creditOf(invoice, none, [{ lineId: 'a', quantity: 0.5 }])).toThrow('credit_invalid');
    expect(() => creditOf(invoice, { quantities: { a: 3, b: 1 }, vatMinor: 52 }, 'all')).toThrow('credit_invalid');
  });
});

describe('billing details', () => {
  const settings = {
    legalName: 'Credalent Example FZ-LLC',
    address: '1 Example Street, Dubai',
    trn: '100 0000 0000 0003',
    accountName: 'Credalent Example FZ-LLC',
    iban: 'AE07 0331 2345 6789 0123 456',
    billingEmail: 'billing@example.com',
  };
  it('a typed TRN and IBAN lose their spaces, and a wrong digit is refused', () => {
    expect(financeSettingsSchema.parse(settings)).toMatchObject({
      trn: '100000000000003',
      iban: 'AE070331234567890123456',
    });
    expect(financeSettingsSchema.safeParse({ ...settings, trn: `${settings.trn}1` }).success).toBe(false);
    expect(financeSettingsSchema.safeParse({ ...settings, iban: 'AE08 0331 2345 6789 0123 456' }).success).toBe(false);
  });
  it('a customer may have no TRN, but not a wrong one', () => {
    const details = {
      legalName: 'Gulf Talent Partners LLC',
      address: '2 Example Street, Dubai',
      countryKey: 'ae',
      trn: null,
      contactName: 'Maya Haddad',
      contactEmail: 'finance@gulftalent.example.com',
    };
    expect(billingDetailsSchema.safeParse(details).success).toBe(true);
    const refused = billingDetailsSchema.safeParse({ ...details, legalName: ' ', trn: '123' });
    expect(refused.error?.issues.map(({ path }) => path[0])).toEqual(['legalName', 'trn']);
    expect(billingDetailsSchema.safeParse(null).success).toBe(false);
  });
  it('a customer in another country has its own tax number, as it is written there', () => {
    const details = {
      legalName: 'Sample Logistics Pte Ltd',
      address: '3 Example Street, Singapore',
      countryKey: 'sg',
      trn: ' 201912345-K ',
      contactName: 'Maya Haddad',
      contactEmail: 'finance@example.com',
    };
    expect(billingDetailsSchema.parse(details).trn).toBe('201912345-K');
    expect(billingDetailsSchema.parse({ ...details, trn: '100 2345-6789 0003' }).trn).toBe('100 2345-6789 0003');
    expect(billingDetailsSchema.parse({ ...details, countryKey: 'ae', trn: '100 2345-6789 0003' }).trn).toBe(
      '100234567890003',
    );
    expect(billingDetailsSchema.safeParse({ ...details, countryKey: 'SG' }).success).toBe(false);
  });
});

// AIV-P2-246: the paid amount is not stored, so it is worked out.
const note = (issuedOn: string | null) => ({ issuedOn, totalMinor: 21_000 });
describe('paidMinor', () => {
  // SAFETY: mutation check: `<=` made `<` in paidMinor -> "one issued on the paid day" failed
  it.each([
    ['no credit note', [], 105_000],
    ['one issued before the paid day', [note('2026-12-15')], 84_000],
    ['one issued on the paid day', [note('2026-12-20')], 84_000],
    ['one issued after it', [note('2026-12-22')], 105_000],
    ['before and after', [note('2026-12-15'), note('2026-12-22')], 84_000],
    ['one never issued', [note(null)], 105_000],
    ['taken back in full', [{ issuedOn: '2026-12-15', totalMinor: 105_000 }], 0],
  ])('%s', (_name, notes, expected) => expect(paidMinor(105_000, '2026-12-20', notes)).toBe(expected));
});
