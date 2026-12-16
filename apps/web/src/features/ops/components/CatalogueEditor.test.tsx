// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { EditorVersion } from '@credalent/jobs';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { draftModel, type DraftModel, type EditorViewModel } from '../domain/catalogueEditor.ts';
import { CatalogueEditor, JobTypesTable, PackDetail, PacksTable, RegionsTables } from './CatalogueEditor.tsx';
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
  stateForm: null,
  error: null,
  pending: false,
  onChangeState: vi.fn(),
  onStateChange: vi.fn(),
  onSave: vi.fn(async () => {}),
  onClose: vi.fn(),
  onReload: vi.fn(),
  copiedKey: null,
  onCopyKey: vi.fn(),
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
  it('every pack is listed with Edit (a page) and Change state, and opens its sub-items', () => {
    show(<PacksTable draft={model} view={viewModel()} />);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(9);
    expect(screen.getByRole('link', { name: 'Edit Telecom' }).getAttribute('href')).toBe(
      '/ops/master-data/industry-packs/telecom/edit',
    );
    expect(screen.getByRole('link', { name: 'Add a kit' }).getAttribute('href')).toBe(
      '/ops/master-data/industry-packs/new',
    );
    expect(screen.getByRole('button', { name: 'Change state of Telecom' }).querySelector('svg')).toBeTruthy();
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
    expect(within(row).queryAllByRole('link')).toEqual([]);
  });

  it('Scenario: Retire is a state change: there is no separate Retire or Delete action', () => {
    show(<PacksTable draft={model} view={viewModel()} />);
    expect(screen.queryByRole('button', { name: /Retire|Delete|Remove/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Change state of Telecom' })).toBeTruthy();
  });

  it('a competency is added and edited on its own page', () => {
    show(detail(model, 'telecom'));
    expect(screen.getByRole('link', { name: 'Add a competency to Telecom' }).getAttribute('href')).toBe(
      '/ops/master-data/industry-packs/telecom/competencies/new',
    );
    const first = model.packs.find((p) => p.key === 'telecom')?.competencies[0];
    expect(screen.getByRole('link', { name: `Edit ${first?.name}` }).getAttribute('href')).toBe(
      '/ops/master-data/industry-packs/telecom/competencies/0/edit',
    );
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
    expect(screen.getByRole('button', { name: 'Change state of Security engineering' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Edit Security engineering' }).getAttribute('href')).toBe(
      '/ops/master-data/job-types/security_engineering/edit',
    );
  });

  it('Scenario: A deleted job type stays listed: "Archived" and no controls', () => {
    show(<JobTypesTable draft={model} view={viewModel()} />);
    const row = rowOf('Technical writing and support');
    expect(within(row).getByText('Archived')).toBeTruthy();
    expect(within(row).queryAllByRole('button')).toEqual([]);
    expect(screen.getByRole('button', { name: 'Change state of Software engineering' })).toBeTruthy();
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
        use: { workspaces: 3, jobs: 12 },
      },
    });
    show(<CatalogueEditor view={view} />);
    const dialog = screen.getByRole('dialog', { name: 'Change state of Sales' });
    // Scenario: Retire is a state change: it says how many jobs use the entry and that none changes.
    expect(within(dialog).getByText('Used by 12 jobs. Changing its state changes none of them.')).toBeTruthy();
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

  it('says "Not yet available" when the usage read failed, never a made-up zero', () => {
    const shown = { ...model, usage: null };
    show(<JobTypesTable draft={shown} view={viewModel({ draft: shown })} />);
    expect(within(rowOf('Sales')).getByText('Not yet available')).toBeTruthy();
  });
});

describe('regions and regional hints (AIV-P1-568)', () => {
  it('Scenario: Change state of a region or regional hint: each row offers it, and nothing else', async () => {
    const view = viewModel();
    show(<RegionsTables draft={model} view={view} />);
    const region = model.regionEntries[0];
    if (!region) throw new Error('no region');
    await userEvent.click(screen.getByRole('button', { name: `Change state of ${region.label}` }));
    expect(view.onChangeState).toHaveBeenCalledWith(
      { entry: 'region', region: region.key },
      region.label,
      region.status,
    );
    const hint = model.hintEntries[0];
    if (!hint) throw new Error('no hint');
    await userEvent.click(screen.getAllByRole('button', { name: `Change state of ${hint.name}` })[0] as HTMLElement);
    expect(view.onChangeState).toHaveBeenCalledWith(
      { entry: 'regionalHint', packKey: hint.packKey, region: hint.region, position: hint.position },
      hint.name,
      hint.status,
    );
    expect(screen.queryByRole('link', { name: /Edit|Add/ })).toBeNull();
  });
});
