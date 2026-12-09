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
      retired: false,
    },
    ...v1.jobTypes.slice(1).map((t) => ({ ...t, retired: t.key === 'technical_writing_support' })),
  ],
  version: 2,
  status: 'draft' as const,
  revision: 5,
  revisedBy: null,
  revisedAt: new Date('2026-11-21T08:00:00Z'),
  packs: [
    {
      ...payments,
      competencies: payments.competencies.map((c, i) => ({ ...c, retired: i === 0 })),
    },
    // Logistics: its first hint retired. Telecom: no hints for India in the draft (AIV-P2-046).
    ...v1.packs
      .slice(1)
      .map((p) =>
        p.key === 'logistics_mobility'
          ? { ...p, hints: p.hints.map((h, i) => ({ ...h, retired: i === 0 })) }
          : p.key === 'telecom'
            ? { ...p, hints: p.hints.filter((h) => h.region !== 'india') }
            : p,
      ),
    { key: 'insurance', label: { en: 'Insurance and insurtech' }, retired: false, hints: [], competencies: [] },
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

  it('a deleted competency stays listed as "Retired" with no actions', () => {
    show(detail(model, 'payments_fintech'));
    const row = rowOf(payments.competencies[0]?.name ?? '', section('Competencies'));
    expect(within(row).getByText('Retired')).toBeTruthy();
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
    expect(within(group).getByRole('alert').textContent).toBe('At most 4 default suggestions per job type in a pack.');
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

  it('Scenario: A deleted job type stays listed: "Retired" and no controls', () => {
    show(<JobTypesTable draft={model} view={viewModel()} />);
    const row = rowOf('Technical writing and support');
    expect(within(row).getByText('Retired')).toBeTruthy();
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

  it('Scenario: Error: "That did not go through. Nothing was changed."', () => {
    show(
      <CatalogueEditor
        view={viewModel({ jobTypeForm: newJobTypeForm(model), error: { ok: false, error: 'failed' } })}
      />,
    );
    expect(screen.getByRole('dialog').querySelector('[role="alert"]')?.textContent).toBe(
      'That did not go through. Nothing was changed.',
    );
  });
});
