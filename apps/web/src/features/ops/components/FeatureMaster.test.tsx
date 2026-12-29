// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Feature, FeatureFormView } from '../domain/featureMaster.ts';
import type { Plan } from '../domain/plans.ts';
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

const plan = (over: Partial<Plan> & Pick<Plan, 'id' | 'name'>): Plan => ({
  audience: 'workspace',
  description: 'Synthetic plan.',
  pricing: 'list',
  price: { amountMinor: 145_000, currency: 'AED' },
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 0,
  membersIncluded: 10,
  liveJobs: 5,
  extraMember: null,
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features: {},
  status: 'on_sale',
  isDefault: false,
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});
const plans: Plan[] = [
  plan({
    id: 'team',
    name: 'Team',
    features: {
      'evidence.checks': { kind: 'number', value: 2000 },
      'intake.cvs': { kind: 'number', value: 0 },
      'lang.arabic': { kind: 'addon', price: { amountMinor: 30_000, currency: 'AED' } },
    },
  }),
  plan({
    id: 'business',
    name: 'Business',
    status: 'draft',
    membersIncluded: 25,
    features: { 'evidence.checks': { kind: 'off' }, 'lang.arabic': { kind: 'on' } },
  }),
];
const master = (over: { plans?: Plan[]; add?: ReactNode; counts?: Record<string, number> } = {}) => (
  <FeatureMaster
    rows={rows}
    add={over.add ?? null}
    plans={over.plans ?? plans}
    workspacesPerFeature={over.counts ?? { 'core.members': 5, 'evidence.checks': 3, 'lang.arabic': 2 }}
  />
);
const rowOf = (key: string) => screen.getByText(key).closest('tr') as HTMLTableRowElement;
// The plan cells and the Workspaces count, between the Type and the Routes columns and after the routes.
const cells = (key: string) => [...rowOf(key).children].map((cell) => cell.textContent);

describe('Scenario: The list shows the master', () => {
  it('shows the tiles with their basis, counting the workspace plans by name', () => {
    show(master({ add: <button type="button">Add a feature</button> }));
    expect(screen.getByRole('heading', { level: 1, name: 'Feature master' })).toBeTruthy();
    // AIV-P1-765: in the bottom bar.
    expect(screen.getByText('Add a feature').closest('[data-page-bar]')).toBeTruthy();
    expect(screen.getByText('In 4 groups')).toBeTruthy();
    expect(screen.getByText('Arabic interview guides', { selector: 'p > span' })).toBeTruthy();
    expect(screen.getByText('Plans use them').parentElement?.textContent).toContain('2');
    // AIV-P1-764: sentence-case tiles, no explainer card. AIV-P1-770: Master data opens the page.
    for (const label of ['Features', 'Add-ons', 'Routes guarded']) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.queryByText('How a feature reaches the app')).toBeNull();
    const crumbs = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(crumbs.getByRole('link', { name: 'Master data' }).getAttribute('href')).toBe('/ops/master-data');
    // A draft is marked in the tile as in its column header.
    expect(screen.getByText('Team, Business (draft)')).toBeTruthy();
    for (const label of ['Included', 'Add-on', 'Not in plan', 'Numbers are limits'])
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
  });

  it('lists each feature with its key, type and routes under its group', () => {
    show(master());
    const table = screen.getByRole('table', { name: 'Features by plan' });
    const text = rowOf('evidence.checks').textContent ?? '';
    expect(text).toContain('Evidence checks');
    expect(text).toContain('Monthly quota');
    expect(text).toContain('/jobs/:id/evidence');
    expect(text).toContain('POST /api/evidence/check');
    expect(within(table).getByRole('rowheader', { name: 'Evidence' })).toBeTruthy();
    expect(within(table).getByRole('rowheader', { name: 'Intake' })).toBeTruthy();
  });

  it('shows what each plan stored, and the workspaces that have each feature as the server counted them', () => {
    show(master());
    expect(screen.getByRole('columnheader', { name: 'Team' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Business (draft)' })).toBeTruthy();
    // The counts carry their basis (AGENTS.md 1.7), stated once in the column header.
    expect(screen.getByRole('columnheader', { name: /^Workspaces/ }).textContent).toContain('Observed');
    // Members is the plan row's own number.
    expect(cells('core.members').slice(2, 4)).toEqual(['10', '25']);
    expect(cells('core.members').at(-2)).toBe('5');
    expect(cells('evidence.checks').slice(2, 4)).toEqual(['2,000', '–Not in plan']);
    expect(cells('evidence.checks').at(-2)).toBe('3');
    expect(cells('lang.arabic').slice(2, 4)).toEqual(['+Add-on', 'Included']);
    expect(cells('lang.arabic').at(-2)).toBe('2');
    // A value never stored is said, not drawn as "Not in plan"; a feature the count does not name has no workspace.
    expect(cells('intake.cvs').slice(2, 4)).toEqual(['0', 'Not set']);
    expect(cells('intake.cvs').at(-2)).toBe('0');
  });

  it('reads unlimited members as "Any" (AIV-P5-076)', () => {
    show(master({ plans: [plan({ id: 'team', name: 'Team', membersIncluded: 'unlimited' })] }));
    expect(cells('core.members')[2]).toBe('Any');
  });

  it('says so when no workspace plan is saved: no plan column and a count of zero', () => {
    show(master({ plans: [], counts: {} }));
    expect(screen.getByText('No workspace plans saved yet')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Team' })).toBeNull();
    expect(cells('core.members').at(-2)).toBe('0');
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
