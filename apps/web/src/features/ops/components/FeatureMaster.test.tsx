// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Feature, FeatureFormView } from '../domain/featureMaster.ts';
import { FeatureForm } from './FeatureForm.tsx';
import { FeatureMaster } from './FeatureMaster.tsx';

// AIV-P5-039: the feature master list and its add and edit card. Synthetic features only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

const features: Feature[] = [
  { key: 'core.members', label: 'Members', group: 'core', type: 'limit', routes: ['/settings/people'] },
  {
    key: 'intake.cvs',
    label: 'CVs read',
    group: 'intake',
    type: 'monthly_quota',
    routes: ['/jobs/:id/import'],
  },
  {
    key: 'evidence.checks',
    label: 'Evidence checks',
    group: 'evidence',
    type: 'monthly_quota',
    routes: ['/jobs/:id/evidence', 'POST /api/evidence/check'],
  },
  {
    key: 'lang.arabic',
    label: 'Arabic interview guides',
    group: 'interviews',
    type: 'addon',
    routes: ['/interviews/:id/guide?lang=ar'],
  },
];
const rows = features.map((f) => ({ ...f, edit: <button type="button">Edit {f.label}</button> }));

describe('Scenario: The list shows the master', () => {
  it('shows the tiles with their basis, and says plans are not yet available instead of a figure', () => {
    show(<FeatureMaster rows={rows} add={<button type="button">Add a feature</button>} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Feature master' })).toBeTruthy();
    expect(screen.getByText('Add a feature')).toBeTruthy();
    expect(screen.getByText('In 4 groups')).toBeTruthy();
    expect(screen.getByText('Arabic interview guides', { selector: 'p > span' })).toBeTruthy();
    // The plan tile has no figure: "Not yet available", never a 0.
    expect(screen.getByText('plans use them').parentElement?.textContent).toContain('Not yet available');
  });

  it('lists each feature with its key, type and routes under its group, and no plan figure', () => {
    show(<FeatureMaster rows={rows} add={null} />);
    const table = screen.getByRole('table', { name: 'Features by plan' });
    const checks = within(table).getByText('evidence.checks').closest('tr');
    expect(checks).toBeTruthy();
    const text = checks?.textContent ?? '';
    expect(text).toContain('Evidence checks');
    expect(text).toContain('Monthly quota');
    expect(text).toContain('/jobs/:id/evidence');
    expect(text).toContain('POST /api/evidence/check');
    expect(within(table).getByRole('rowheader', { name: 'Evidence' })).toBeTruthy();
    expect(within(table).getByRole('rowheader', { name: 'Intake' })).toBeTruthy();
    expect(within(table).getAllByText('Not yet available').length).toBeGreaterThan(0);
  });
});

const view = (over: Partial<FeatureFormView> = {}): FeatureFormView => ({
  mode: 'add',
  name: '',
  open: true,
  onOpenChange: vi.fn(),
  values: { label: '', key: '', group: '', type: '', routes: '' },
  onChange: vi.fn(),
  errors: {},
  failure: null,
  reason: '',
  onReasonChange: vi.fn(),
  canConfirm: false,
  onConfirm: vi.fn(async () => true),
  done: null,
  ...over,
});

describe('Scenario: Add a feature after a preview', () => {
  it('shows a preview of the new row and says nothing is saved until Confirm', () => {
    show(
      <FeatureForm
        {...view({
          values: {
            label: 'Interview transcripts',
            key: 'interviews.transcripts',
            group: 'interviews',
            type: 'on_off',
            routes: '/interviews/:id',
          },
        })}
      />,
    );
    const preview = screen.getByRole('region', { name: 'Preview' });
    expect(preview.textContent).toContain('Interview transcripts');
    expect(preview.textContent).toContain('interviews.transcripts');
    expect(preview.textContent).toContain('Interviews · On or off');
    expect(screen.getByText(/Nothing is saved before that/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Confirm' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it.each([
    ['key_invalid', 'key', 'Use lower case words joined by a dot.'],
    ['key_taken', 'key', 'This key is already in the master.'],
    ['type_invalid', 'type', 'Choose a type.'],
  ] as const)('shows %s beside the %s field, marked invalid', (code, field, message) => {
    show(<FeatureForm {...view({ errors: { [field]: code } })} />);
    expect(screen.getByText(message)).toBeTruthy();
    const input = screen.getByLabelText(field === 'key' ? 'Key' : 'Type');
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('sends each typed value to the controller', async () => {
    const onChange = vi.fn();
    show(<FeatureForm {...view({ onChange })} />);
    await userEvent.type(screen.getByLabelText('Label'), 'A');
    expect(onChange).toHaveBeenCalledWith('label', 'A');
  });
});

describe('Scenario: Renaming changes the label only', () => {
  it('shows the key but does not let it be edited', () => {
    show(
      <FeatureForm
        {...view({
          mode: 'edit',
          name: 'Live jobs',
          values: { label: 'Live jobs', key: 'core.jobs', group: 'core', type: 'limit', routes: '/jobs' },
        })}
      />,
    );
    const key = screen.getByLabelText('Key') as HTMLInputElement;
    expect(key.value).toBe('core.jobs');
    expect(key.disabled).toBe(true);
    // The card keeps the stored name while the label is retyped.
    expect(screen.getByRole('dialog', { name: 'Edit Live jobs?' })).toBeTruthy();
    expect(screen.getByText('The key cannot be changed.')).toBeTruthy();
  });
});
