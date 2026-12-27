import { monthFieldsSchema } from '@credalent/ops';
import { describe, expect, it } from 'vitest';
import { december } from './book.fixture.ts';
import {
  aedText,
  changesOf,
  draftOf,
  filsOf,
  MONTH_FIELD_IDS,
  monthDraftSchema,
  readDraft,
  type FieldId,
} from './monthForm.ts';

const typed = (values: Partial<Record<FieldId, string>>) => {
  const draft = draftOf('2026-12');
  return readDraft({ ...draft, values: { ...draft.values, ...values }, reason: 'December closing figures' });
};

describe('filsOf', () => {
  it.each([
    ['1,234.56', 123_456],
    ['1234.5', 123_450],
    ['0', 0],
    ['0.07', 7],
    [' 100,000,000 ', 10_000_000_000],
    // The digits are joined, never multiplied.
    ['1,000,000.29', 100_000_029],
    ['', null],
    ['abc', null],
    ['1.234', null],
    ['1,23', null],
    ['-5', null],
    ['100000000.01', null],
    ['1e3', null],
  ])('reads %j as %j fils', (text, fils) => {
    expect(filsOf(text)).toBe(fils);
  });

  it('takes a minus sign only where a figure may be below zero', () => {
    expect(filsOf('-2,100', true)).toBe(-210_000);
    expect(Object.is(filsOf('-0', true), 0)).toBe(true);
    expect(aedText(-210_005)).toBe('-2100.05');
  });
});

describe('the month form', () => {
  // The save replaces the whole month, so an untouched form must save exactly what is stored.
  // SAFETY: mutation check: draftOf no longer filled from the stored month -> this test failed
  it('keeps every stored figure it was not asked to change', () => {
    const { month: _, example: __, ...stored } = december;
    const { fields, errors } = readDraft({ ...draftOf('2026-12', december), reason: 'No change at all' });
    expect(errors).toEqual({});
    expect(fields).toEqual(stored);
    expect(changesOf(december, fields)).toEqual([]);
  });

  it('saves an empty group as null, never 0, and keeps a typed 0', () => {
    expect(typed({}).fields).toEqual({ costs: null, bankMinor: null, spend: null, goals: null });
    const { fields, errors } = typed({ bank: '0', 'spend.partner': '0' });
    expect(errors).toEqual({});
    expect(fields).toEqual({ costs: null, bankMinor: 0, spend: { partner: 0 }, goals: null });
    expect(monthFieldsSchema.safeParse(fields).success).toBe(true);
  });

  it('asks for all six costs and all four goals, or none', () => {
    const { errors } = typed({ 'costs.aiCloud': '10', 'goals.newCompanies': '2' });
    expect(Object.keys(errors).toSorted()).toEqual(
      [
        'costs.cardFees',
        'costs.marketing',
        'costs.office',
        'costs.product',
        'costs.support',
        'goals.lostCompanies',
        'goals.profitMinor',
        'goals.salesMinor',
      ].toSorted(),
    );
  });

  it('marks what it cannot read, field by field', () => {
    const { errors } = typed({ bank: 'lots', 'spend.search': '-1', 'goals.newCompanies': '1.5' });
    expect(errors).toMatchObject({ bank: 'signed', 'spend.search': 'amount', 'goals.newCompanies': 'count' });
    expect(readDraft({ ...draftOf('not'), reason: 'short' }).errors).toEqual({ month: 'month', reason: 'reason' });
  });

  it('lists what saving would change', () => {
    const { fields } = typed({ bank: '12' });
    expect(changesOf(december, fields)).toContainEqual({ id: 'bank', before: 124_000_000, after: 1200 });
    expect(changesOf(undefined, fields)).toEqual([{ id: 'bank', before: null, after: 1200 }]);
  });

  it('refuses a draft with a field missing or unknown', () => {
    const draft = draftOf('2026-12', december);
    expect(monthDraftSchema.safeParse(draft).success).toBe(true);
    const { bank: _, ...without } = draft.values;
    expect(monthDraftSchema.safeParse({ ...draft, values: without }).success).toBe(false);
    const unknown = { ...draft.values, 'spend.billboard': '1' };
    expect(monthDraftSchema.safeParse({ ...draft, values: unknown }).success).toBe(false);
    expect(MONTH_FIELD_IDS).toHaveLength(17);
  });
});
