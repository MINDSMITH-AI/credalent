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
import { CatalogueEditor } from './CatalogueEditor.tsx';

// AIV-P2-045, AIV-P1-555: a refusal outside a form and the Change state dialog. The lists are MasterDataLists.test.tsx.
// Synthetic catalogue text only.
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
      defaults: [],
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

describe('the frame of a list', () => {
  it('Scenario: A stale save: "Theo Platform changed master data. Reload to see the latest."', async () => {
    const view = viewModel({ error: { ok: false, error: 'stale', by: 'Theo Platform' } });
    show(<CatalogueEditor view={view} />);
    expect(screen.getByRole('alert').textContent).toContain(
      'Theo Platform changed master data. Reload to see the latest.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(view.onReload).toHaveBeenCalledOnce();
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
});
