// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { nativeSelect } from '@credalent/ui/testing';
import type { TemplateFormView, TemplateValues } from '../domain/templateForm.ts';
import { TemplateForm } from './TemplateForm.tsx';

// AIV-P1-559: a job template's page form. Journey (keyboard, axe): tests/e2e/src/workspace-library.spec.ts.

afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const values: TemplateValues = {
  name: 'Applied AI engineer, Senior',
  seniority: 'individual:senior',
  competencies: [{ ref: 'platform|ai_llm|rag design', levelNeeded: 4, weightPercent: '20', type: 'mandatory' }],
  skills: [],
};
const view = (patch: Partial<TemplateFormView> = {}): TemplateFormView => ({
  formRef: { current: null },
  values,
  shown: { rows: {} },
  refusal: null,
  pending: false,
  dirty: false,
  guard: { asking: false, onKeepEditing: vi.fn(), onDiscard: vi.fn() },
  onName: vi.fn(),
  onSeniority: vi.fn(),
  onBlurName: vi.fn(),
  onCompetency: vi.fn(),
  onAddCompetency: vi.fn(),
  onRemoveCompetency: vi.fn(),
  onSkill: vi.fn(),
  onAddSkill: vi.fn(),
  onRemoveSkill: vi.fn(),
  onCancel: vi.fn(),
  onSubmit: vi.fn(async () => undefined),
  ...patch,
});
const options = [
  { value: 'platform|ai_llm|rag design', label: 'RAG design' },
  { value: 'workspace||northwind_review', label: 'Northwind review (Private to this workspace)' },
];
const show = (form = view()) =>
  render(
    <IntlProvider {...intl}>
      <TemplateForm form={form} competencies={options} skills={[]} />
    </IntlProvider>,
  );

describe('The job template form', () => {
  it('shows each competency as a row with its entry, level in words, type and weight', () => {
    show();
    expect(nativeSelect(screen.getByRole('combobox', { name: 'Competency 1' }))).toHaveProperty(
      'value',
      'platform|ai_llm|rag design',
    );
    expect(nativeSelect(screen.getByRole('combobox', { name: 'Level needed for competency 1' }))).toHaveProperty(
      'value',
      '4',
    );
    expect(screen.getAllByRole('option', { name: 'Advanced (4 of 5)', hidden: true }).length).toBeGreaterThan(0);
    expect(screen.getByRole('textbox', { name: 'Weight of competency 1 in percent' })).toHaveProperty('value', '20');
    expect(
      screen.getAllByRole('option', { name: 'Northwind review (Private to this workspace)', hidden: true }).length,
    ).toBeGreaterThan(0);
  });

  it('adds and removes rows through the shared repeating group, and says what to fix', async () => {
    const onAddCompetency = vi.fn();
    const onRemoveCompetency = vi.fn();
    show(
      view({
        onAddCompetency,
        onRemoveCompetency,
        shown: { name: true, rows: { 'competencies.0.weightPercent': true } },
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add a competency' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove competency 1' }));
    expect(onAddCompetency).toHaveBeenCalledOnce();
    expect(onRemoveCompetency).toHaveBeenCalledWith(0);
    expect(screen.getByRole('textbox', { name: 'Template name' }).getAttribute('aria-invalid')).toBe('true');
    expect(
      screen.getByRole('textbox', { name: 'Weight of competency 1 in percent' }).getAttribute('aria-invalid'),
    ).toBe('true');
    expect(screen.getByRole('alert', { name: '' }).textContent).toContain('Add one to thirty competencies');
  });

  it('saves through its one primary button', async () => {
    const onSubmit = vi.fn(async () => undefined);
    show(view({ onSubmit }));
    await userEvent.click(screen.getByRole('button', { name: 'Save job template' }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});
