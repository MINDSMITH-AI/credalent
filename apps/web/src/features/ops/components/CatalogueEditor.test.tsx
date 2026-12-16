// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { EditorVersion } from '@credalent/jobs';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import {
  draftModel,
  newCompetencyForm,
  newJobTypeForm,
  type DraftModel,
  type EditorViewModel,
  type Refusal,
} from '../domain/catalogueEditor.ts';
import { CatalogueEditor, JobTypesTable, PackDetail, PacksTable } from './CatalogueEditor.tsx';
import { competencyUseKey } from '@credalent/jobs';

// AIV-P2-045: the catalogue editor’s states, statuses and refusals. Synthetic catalogue text only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);

const v1: EditorVersion = {
  ...CATALOGUE_V1,
  packs: CATALOGUE_V1.packs.map((p) => ({
    ...p,
    competencies: p.competencies.map((c, position) => ({ ...c, position })),
    hints: p.hints.map((h, i) => ({ ...h, position: p.hints.slice(0, i).filter((o) => o.region === h.region).length })),
  })),
};
const payments = v1.packs[0] as EditorVersion['packs'][number];
const draft = {
  ...v1,
  // AIV-P2-047: a retired published job type and one new in the draft, placed second.
  jobTypes: [
    ...v1.jobTypes.slice(0, 1),
    {
      key: 'security_engineering',
      label: { en: 'Security engineering' },
      evidence: { en: 'Threat models, security reviews, fixed vulnerabilities' },
      starterCompetencies: ['Threat modelling', 'Secure code review', 'Incident response', 'Identity and access'],
      codeAnchors: {},
      state: 'published' as const,
      family: null,
    },
    ...v1.jobTypes.slice(1).map((t) => ({
      ...t,
      state: t.key === 'technical_writing_support' ? ('archived' as const) : ('published' as const),
    })),
  ],
  version: 2,
  status: 'draft' as const,
  revision: 5,
  revisedBy: null,
  revisedAt: new Date('2026-11-21T08:00:00Z'),
  packs: [
    {
      ...payments,
      competencies: payments.competencies.map((c, i) => ({
        ...c,
        state: i === 0 ? ('archived' as const) : ('published' as const),
      })),
    },
    // Logistics: its first hint retired. Telecom: no hints for India in the draft (AIV-P2-046).
    ...v1.packs.slice(1).map((p) =>
      p.key === 'logistics_mobility'
        ? {
            ...p,
            hints: p.hints.map((h, i) => ({ ...h, state: i === 0 ? ('archived' as const) : ('published' as const) })),
          }
        : p.key === 'telecom'
          ? { ...p, hints: p.hints.filter((h) => h.region !== 'india') }
          : p,
    ),
    {
      key: 'insurance',
      label: { en: 'Insurance and insurtech' },
      state: 'published' as const,
      hints: [],
      competencies: [],
    },
  ],
};
const model = draftModel({ published: v1, draft }) as DraftModel;
// The whole draft renders ~1,900 nodes, which took over 5 s a test on a busy CI runner: a test renders only the packs
// it reads (none by default; the forms and the job type and region lists need none).
const withPacks = (from: DraftModel, ...keys: string[]): DraftModel => ({
  ...from,
  packs: from.packs.filter((p) => keys.includes(p.key)),
});

const viewModel = (patch: Partial<EditorViewModel> = {}): EditorViewModel => ({
  draft: withPacks(model),
  packForm: null,
  competencyForm: null,
  jobTypeForm: null,
  stateForm: null,
  error: null,
  pending: false,
  onAddPack: vi.fn(),
  onEditPack: vi.fn(),
  onPackChange: vi.fn(),
  onAddCompetency: vi.fn(),
  onEditCompetency: vi.fn(),
  onCompetencyChange: vi.fn(),
  onToggleJobType: vi.fn(),
  onAddJobType: vi.fn(),
  onEditJobType: vi.fn(),
  onJobTypeChange: vi.fn(),
  onRetireJobType: vi.fn(async () => {}),
  onChangeState: vi.fn(),
  onStateChange: vi.fn(),
  onSave: vi.fn(async () => {}),
  onClose: vi.fn(),
  onReload: vi.fn(),
  copiedKey: null,
  onCopyKey: vi.fn(),
  onRetire: vi.fn(async () => {}),
  ...patch,
});

/** A table row by the text it holds. */
const rowOf = (text: string, within_: HTMLElement = document.body) =>
  within(within_).getByText(text, { selector: 'td span, td a' }).closest('tr') as HTMLElement;
const detail = (from: DraftModel, key: string, view = viewModel({ draft: from })) => (
  <PackDetail draft={from} pack={from.packs.find((p) => p.key === key) as DraftModel['packs'][number]} view={view} />
);
const section = (heading: string) =>
  screen.getByRole('heading', { level: 2, name: heading }).closest('section') as HTMLElement;

describe('the draft', () => {
  it('every pack is listed with edit and delete, and opens its sub-items', async () => {
    show(<PacksTable draft={model} view={viewModel()} />);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(9);
    act(() => screen.getByRole('button', { name: 'Edit Telecom' }).focus());
    expect((await screen.findByRole('tooltip')).textContent).toBe('Edit Telecom');
    expect(screen.getByRole('button', { name: 'Retire Telecom' }).querySelector('svg')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Publish|draft/i })).toBeNull();
    expect(screen.getByRole('link', { name: 'Telecom' }).getAttribute('href')).toBe(
      '/ops/master-data/industry-packs/telecom',
    );
  });

  it('a deleted competency stays listed as "Archived" with no actions', () => {
    show(detail(model, 'payments_fintech'));
    const row = rowOf(payments.competencies[0]?.name ?? '', section('Competencies'));
    expect(within(row).getByText('Archived')).toBeTruthy();
    expect(within(row).queryAllByRole('button')).toEqual([]);
  });

  it('Delete takes a second press', async () => {
    const view = viewModel();
    show(<PacksTable draft={model} view={view} />);
    await userEvent.click(screen.getByRole('button', { name: 'Retire Telecom' }));
    expect(view.onRetire).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm retire Telecom' }));
    expect(view.onRetire).toHaveBeenCalledExactlyOnceWith('telecom');
  });

  it('a fairness refusal shows under the field it names, never the refused text elsewhere', () => {
    const error: Refusal = { ok: false, error: 'fairness_origin', field: 'name' };
    show(
      <CatalogueEditor
        view={viewModel({
          competencyForm: { ...newCompetencyForm('insurance'), name: 'UAE nationals preferred' },
          error,
        })}
      />,
    );
    const name = screen.getByLabelText('Name');
    expect(name.getAttribute('aria-invalid')).toBe('true');
    const message = document.getElementById(name.getAttribute('aria-describedby') ?? '');
    expect(message?.textContent).toBe(
      'A competency is something evidence can show, never a nationality or where someone is from.',
    );
    expect(screen.getByText('Desirable', { selector: 'dd' })).toBeTruthy();
  });

  it('Scenario: A stale save: "Theo Platform changed master data. Reload to see the latest."', async () => {
    const view = viewModel({ error: { ok: false, error: 'stale', by: 'Theo Platform' } });
    show(<CatalogueEditor view={view} />);
    expect(screen.getByRole('alert').textContent).toContain(
      'Theo Platform changed master data. Reload to see the latest.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(view.onReload).toHaveBeenCalledOnce();
  });

  it('the core limit refusal names the rule under the default suggestions', () => {
    show(
      <CatalogueEditor
        view={viewModel({
          competencyForm: newCompetencyForm('insurance'),
          error: { ok: false, error: 'core_limit', field: 'core' },
        })}
      />,
    );
    const group = screen.getByRole('group', { name: 'Default suggestion for' });
    expect(within(group).getByRole('alert').textContent).toBe('At most 4 default suggestions per job type in a kit.');
  });
});

describe('job types in the draft (AIV-P2-047)', () => {
  it('Scenario: Adding a job type: "New in draft" at the position chosen; recruiters’ list is not this one', () => {
    show(<JobTypesTable draft={model} view={viewModel()} />);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(11);
    expect(rows[1]?.textContent).toContain('Security engineering');
    expect(rows[1]?.textContent).toContain('New in draft');
    expect(rows[1]?.textContent).toContain('Secure code review');
    expect(rows[0]?.textContent).toContain('Live');
    expect(screen.getByRole('button', { name: 'Retire Security engineering' })).toBeTruthy();
  });

  it('Scenario: A deleted job type stays listed: "Archived" and no controls', () => {
    show(<JobTypesTable draft={model} view={viewModel()} />);
    const row = rowOf('Technical writing and support');
    expect(within(row).getByText('Archived')).toBeTruthy();
    expect(within(row).queryAllByRole('button')).toEqual([]);
    expect(screen.getByRole('button', { name: 'Retire Software engineering' })).toBeTruthy();
  });

  it('Scenario: A job type needs exactly four starters: the refusal shows under the starters', () => {
    const form = { ...newJobTypeForm(model), starters: ['a', 'b', 'c', ''] };
    show(
      <CatalogueEditor
        view={viewModel({ jobTypeForm: form, error: { ok: false, error: 'invalid', field: 'starters' } })}
      />,
    );
    const group = screen.getByRole('group', { name: 'Starter competencies' });
    expect(within(group).getByRole('alert').textContent).toBe('Add exactly four starter competencies.');
    expect(screen.getByLabelText('Starter competency 4').getAttribute('aria-invalid')).toBe('true');
    expect((screen.getByLabelText('Position in Add a job') as HTMLInputElement).value).toBe('11');
  });

  it('Scenario: Error: "That did not go through."', () => {
    show(
      <CatalogueEditor
        view={viewModel({ jobTypeForm: newJobTypeForm(model), error: { ok: false, error: 'failed' } })}
      />,
    );
    expect(screen.getByRole('dialog').querySelector('[role="alert"]')?.textContent).toBe('That did not go through.');
  });
});

const withStates = (states: Record<string, 'draft' | 'deprecated'>): DraftModel => ({
  ...model,
  jobTypeEntries: model.jobTypeEntries.map((t) => (states[t.key] ? { ...t, status: states[t.key] ?? t.status } : t)),
});

describe('lifecycle, usage and duplicates (AIV-P1-555)', () => {
  it('a draft and a deprecated definition say so with a word, and offer "Change state"; an archived one offers nothing', () => {
    show(<JobTypesTable draft={withStates({ sales: 'draft', data_ml: 'deprecated' })} view={viewModel()} />);
    expect(within(rowOf('Sales')).getByText('Draft')).toBeTruthy();
    expect(within(rowOf('Data and machine learning')).getByText('Deprecated')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change state of Sales' })).toBeTruthy();
    expect(within(rowOf('Technical writing and support')).queryAllByRole('button')).toEqual([]);
  });

  it('"Change state" names the entry, so the dialog changes that one', async () => {
    const view = viewModel();
    show(<JobTypesTable draft={model} view={view} />);
    await userEvent.click(screen.getByRole('button', { name: 'Change state of Sales' }));
    expect(view.onChangeState).toHaveBeenCalledWith({ entry: 'jobType', jobTypeKey: 'sales' }, 'Sales', 'live');
  });

  it('the state dialog offers only the moves the lifecycle allows, with a reason box', async () => {
    const view = viewModel({
      stateForm: {
        target: { entry: 'jobType', jobTypeKey: 'sales' },
        name: 'Sales',
        from: 'published',
        to: '',
        reason: '',
      },
    });
    show(<CatalogueEditor view={view} />);
    const dialog = screen.getByRole('dialog', { name: 'Change state of Sales' });
    expect(
      within(dialog)
        .getAllByRole('radio')
        .map((r) => r.getAttribute('value')),
    ).toEqual(['deprecated', 'archived']);
    await userEvent.click(within(dialog).getByRole('radio', { name: /Deprecated/ }));
    expect(view.onStateChange).toHaveBeenCalledWith({ to: 'deprecated' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason' }), 'R');
    expect(view.onStateChange).toHaveBeenCalledWith({ reason: 'R' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Change state' }));
    expect(view.onSave).toHaveBeenCalled();
  });

  it('"Used by" shows workspaces and jobs as counts with the basis Observed, and nothing else', () => {
    const usage = { jobTypes: { sales: { workspaces: 31, jobs: 412 } }, packs: {}, competencies: {} };
    const shown = { ...model, usage };
    show(<JobTypesTable draft={shown} view={viewModel({ draft: shown })} />);
    expect(screen.getByRole('columnheader', { name: /Used by/ }).textContent).toContain('Observed');
    expect(within(rowOf('Sales')).getByText('31 workspaces · 412 jobs')).toBeTruthy();
    expect(within(rowOf('Software engineering')).getByText('0 workspaces · 0 jobs')).toBeTruthy();
  });

  it("a competency's usage is found by its pack and name", () => {
    const first = model.packs[0]?.competencies[1];
    if (!first || !model.packs[0]) throw new Error('no competency');
    const usage = {
      jobTypes: {},
      packs: {},
      competencies: { [competencyUseKey(model.packs[0].key, first.name)]: { workspaces: 2, jobs: 5 } },
    };
    show(detail({ ...model, usage }, model.packs[0].key));
    expect(screen.getByText('2 workspaces · 5 jobs')).toBeTruthy();
  });

  it('a duplicate looks like the existing entry, with a link, and asks for a reason to go on', async () => {
    const view = viewModel({
      packForm: { previousKey: null, key: 'telecom_two', label: 'Telecom ', keyEditable: true },
      error: { ok: false, error: 'duplicate', field: 'label', duplicateOf: 'Telecom' },
    });
    show(<CatalogueEditor view={view} />);
    const alert = screen.getByText(/Looks like/).closest('p') as HTMLElement;
    expect(within(alert).getByRole('link', { name: 'Telecom' }).getAttribute('href')).toBe(
      '/ops/master-data/industry-packs',
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'Why add it anyway' }), 'x');
    expect(view.onPackChange).toHaveBeenCalledWith({ duplicateReason: 'x' });
  });

  it('says "Not yet available" when the usage read failed, never a made-up zero', () => {
    const shown = { ...model, usage: null };
    show(<JobTypesTable draft={shown} view={viewModel({ draft: shown })} />);
    expect(within(rowOf('Sales')).getByText('Not yet available')).toBeTruthy();
  });

  it('a competency duplicate links to the kit that holds it, not the kit being edited', () => {
    const view = viewModel({
      competencyForm: newCompetencyForm('telecom'),
      error: { ok: false, error: 'duplicate', field: 'name', duplicateOf: 'Ledger', duplicateIn: 'payments_fintech' },
    });
    show(<CatalogueEditor view={view} />);
    expect(screen.getByRole('link', { name: 'Ledger' }).getAttribute('href')).toBe(
      '/ops/master-data/industry-packs/payments_fintech',
    );
  });
});
