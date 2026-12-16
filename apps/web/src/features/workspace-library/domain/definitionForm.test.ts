import { describe, expect, it } from 'vitest';
import { definitionInputSchema, type LibraryDefinition } from '@credalent/jobs';
import { check, initialValues, openForm, toInput, type PlatformValues } from './definitionForm.ts';

// AIV-P1-559: what the definition form sends. An override sends only what the person changed from the platform's text, so
// a field left alone keeps standing for the platform; a shorter list of negative indicators is sent as it is, for the
// server to refuse. Synthetic text only.

const platform: PlatformValues = {
  description: 'Writing a retry so a payment is never taken twice.',
  levels: ['One', 'Two', 'Three', 'Four', 'Five'],
  indicators: ['Retries carry a key'],
  negativeIndicators: ['A retried charge is applied twice', 'Keys are reused across payments'],
  aliases: [],
};
const override = { kind: 'competency', mode: 'overrides', packKey: 'payments_fintech' } as const;
const open = (patch = {}) => ({
  ...initialValues(override, 'Idempotent payment APIs', 'idempotent payment apis', null, platform, null),
  ...patch,
});

describe('toInput for an override', () => {
  it('opens with the platform text and sends nothing for what was left alone', () => {
    expect(open().description).toBe(platform.description);
    const input = toInput(override, open(), platform);
    expect(input).toMatchObject({
      description: null,
      levels: [null, null, null, null, null],
      indicators: null,
      negativeIndicators: null,
    });
    expect(definitionInputSchema.safeParse(input).success).toBe(true);
  });

  it('sends the changed description and the one changed level only', () => {
    const levels = [...open().levels];
    levels[2] = 'Three, in our words';
    const input = toInput(override, open({ description: 'Our meaning.', levels }), platform);
    expect(input).toMatchObject({
      description: 'Our meaning.',
      levels: [null, null, 'Three, in our words', null, null],
    });
  });

  // SAFETY: mutation check: sent null for a list that differs from the platform's -> this test failed (the removal was not sent, so not refused)
  it('sends a shorter negative-indicator list whole, so the server can refuse the removal', () => {
    const input = toInput(override, open({ negativeIndicators: ['A retried charge is applied twice'] }), platform);
    expect(input).toMatchObject({ negativeIndicators: ['A retried charge is applied twice'] });
    expect(toInput(override, open({ negativeIndicators: [] }), platform)).toMatchObject({ negativeIndicators: [] });
  });

  it('a skill takes aliases and no indicators; a competency the other way', () => {
    const skill = { kind: 'skill', mode: 'extends', packKey: '' } as const;
    const values = { ...open({ aliases: ['AOAI'] }), indicators: ['x'] };
    expect(toInput(skill, values, null)).toMatchObject({
      aliases: ['AOAI'],
      indicators: null,
      negativeIndicators: null,
    });
    expect(toInput(override, open(), platform)).toMatchObject({ aliases: null });
  });
});

describe('check', () => {
  const own = { kind: 'skill', mode: 'new', packKey: '' } as const;
  const blank = initialValues(own, '', '', null, null, null);

  it('a private skill needs a name, a key, a category, a description and five levels', () => {
    expect(check(toInput(own, blank, null))).toEqual({
      name: true,
      key: true,
      category: true,
      description: true,
      levels: true,
    });
    const filled = {
      ...blank,
      name: 'Northwind scoring rubric',
      key: 'northwind_scoring',
      category: 'method' as const,
      description: 'Scores a panel interview.',
      levels: ['a', 'b', 'c', 'd', 'e'],
    };
    expect(check(toInput(own, filled, null))).toEqual({});
  });

  it('an override needs nothing but a valid shape', () => {
    expect(check(toInput(override, open(), platform))).toEqual({});
  });
});

describe('openForm', () => {
  const stored: LibraryDefinition = {
    id: '0190d4a2-0000-7000-8000-00000000f559',
    ...override,
    key: 'idempotent payment apis',
    name: 'Idempotent payment APIs',
    category: null,
    description: 'Our meaning.',
    levels: [null, null, 'Ours', null, null],
    indicators: null,
    negativeIndicators: null,
    aliases: null,
    updatedAt: new Date('2026-12-17T09:00:00Z'),
  };
  const view = {
    ref: { kind: 'competency', packKey: 'payments_fintech', key: 'idempotent payment apis' },
    name: 'Idempotent payment APIs',
    platform: { ...platform, category: null },
  } as const;

  it('a stored override shows its own text over the platform’s, and is read-only in identity', () => {
    const form = openForm({ ...view, definition: stored }, { kind: 'skill', mode: 'new' });
    expect(form.stored).toBe(true);
    expect(form.identity).toMatchObject({ id: stored.id, mode: 'overrides' });
    expect(form.initial.description).toBe('Our meaning.');
    expect(form.initial.levels).toEqual(['One', 'Two', 'Ours', 'Four', 'Five']);
    expect(form.initial.negativeIndicators).toEqual(platform.negativeIndicators);
  });

  it('a new extension starts empty, an override from the platform text, a private one blank', () => {
    expect(openForm({ ...view, definition: null }, { kind: 'competency', mode: 'extends' }).initial.description).toBe(
      '',
    );
    expect(openForm({ ...view, definition: null }, { kind: 'competency', mode: 'overrides' }).initial.description).toBe(
      platform.description,
    );
    expect(openForm(null, { kind: 'skill', mode: 'overrides' }).identity).toEqual({
      kind: 'skill',
      mode: 'new',
      packKey: '',
    });
  });
});
