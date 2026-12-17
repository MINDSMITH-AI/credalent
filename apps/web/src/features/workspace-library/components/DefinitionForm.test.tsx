// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DefinitionFormView, DefinitionValues } from '../domain/definitionForm.ts';
import { DefinitionForm } from './DefinitionForm.tsx';

// AIV-P1-559: a definition's page form. Journey (keyboard, axe): tests/e2e/src/workspace-library.spec.ts.

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const values: DefinitionValues = {
  name: 'Idempotent payment APIs',
  key: 'idempotent payment apis',
  category: '',
  description: 'Writing a retry.',
  levels: ['One', 'Two', 'Three', 'Four', 'Five'],
  indicators: ['Retries carry a key'],
  negativeIndicators: ['A retried charge is applied twice'],
  aliases: [],
};
const view = (patch: Partial<DefinitionFormView> = {}): DefinitionFormView => ({
  formRef: { current: null },
  values,
  shown: {},
  refusal: null,
  pending: false,
  dirty: false,
  guard: { asking: false, onKeepEditing: vi.fn(), onDiscard: vi.fn() },
  onChange: vi.fn(),
  onBlur: vi.fn(),
  onCancel: vi.fn(),
  onSubmit: vi.fn(async () => undefined),
  ...patch,
});
const show = (props: Partial<Parameters<typeof DefinitionForm>[0]> = {}, form = view()) =>
  render(
    <IntlProvider {...intl}>
      <DefinitionForm kind="competency" mode="overrides" stored={false} form={form} {...props} />
    </IntlProvider>,
  );

describe('An override of a platform competency', () => {
  it('shows the platform’s name read-only, the five levels, and the negative indicators as rows to add to', () => {
    show();
    expect(screen.getByRole('textbox', { name: 'Name' }).hasAttribute('readonly')).toBe(true);
    expect(screen.queryByRole('textbox', { name: 'Key' })).toBeNull();
    for (const level of ['Foundation (1 of 5)', 'Expert (5 of 5)']) expect(screen.getByLabelText(level)).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Negative indicator 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a negative indicator' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save override' })).toBeTruthy();
  });

  it('puts the server’s refusal of removed negative indicators first in the footer bar', () => {
    show({}, view({ refusal: 'negative_indicators' }));
    expect(screen.getByRole('alert').textContent).toBe('Negative indicators cannot be removed');
  });

  it('marks unsaved changes, and submits through its button', async () => {
    const onSubmit = vi.fn(async () => undefined);
    show({}, view({ dirty: true, onSubmit }));
    expect(screen.getByRole('status').textContent).toBe('Unsaved changes');
    await userEvent.click(screen.getByRole('button', { name: 'Save override' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});

describe('A new private skill', () => {
  const own = { ...values, name: '', key: '', category: '' as const, indicators: [], negativeIndicators: [] };
  it('asks for a key (fixed once saved), a category and five levels, and says what to fix on a failed submit', () => {
    show(
      { kind: 'skill', mode: 'new' },
      view({ values: own, shown: { name: true, key: true, category: true, description: true, levels: true } }),
    );
    expect(screen.getByRole('textbox', { name: 'Key' }).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('combobox', { name: 'Category' }).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Write a name.')).toBeTruthy();
    expect(screen.getByText('Describe all five levels.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add an alias' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save definition' })).toBeTruthy();
  });

  it('a saved private skill has its key and category fixed', () => {
    show(
      { kind: 'skill', mode: 'new', stored: true },
      view({ values: { ...own, key: 'northwind_scoring', category: 'method' } }),
    );
    expect(screen.getByRole('textbox', { name: 'Key' }).hasAttribute('readonly')).toBe(true);
    expect(screen.getByRole('combobox', { name: 'Category' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getAllByText('Fixed once saved.')).toHaveLength(2);
  });
});
