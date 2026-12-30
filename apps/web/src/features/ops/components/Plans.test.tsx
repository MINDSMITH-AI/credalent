// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { tap } from '@credalent/ui/testing';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  emptyForm,
  planFeaturesOf,
  type Feature,
  type Plan,
  type PlanFormView,
  type PlanText,
} from '../domain/plans.ts';
import { PlanForm } from './PlanForm.tsx';
import { PlansList, type PlanRow } from './PlansList.tsx';

// AIV-P5-027: Plans, and Create a plan. Synthetic plans only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
// The text comes from the controllers in the app (usePlanText.test.tsx proves its wording); here canned strings show
// that each component places the amount, the rest and the inclusions where the artboard draws them.
const text: PlanText = {
  price: (plan) => ({
    amount: `AED ${(plan.price?.amountMinor ?? 0) / 100}`,
    rest: plan.vat === 'included' ? 'a month, VAT included' : 'a month, or AED 14,500 a year, before VAT',
  }),
  includes: (plan) =>
    plan.audience === 'candidate'
      ? 'Needs a verified university email. Normal Plus price after 12 months.'
      : '10 members · 20 live jobs · 14-day free trial',
  change: () => '',
};
const List = (props: Omit<ComponentProps<typeof PlansList>, 'text'>) => <PlansList {...props} text={text} />;
const Form = (props: Omit<PlanFormView, 'text'>) => <PlanForm {...props} text={text} />;
const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });

const master: Feature[] = [
  { key: 'core.members', label: 'Members', group: 'core', type: 'limit', routes: ['/settings/people'] },
  { key: 'core.jobs', label: 'Live jobs', group: 'core', type: 'limit', routes: ['/jobs'] },
  { key: 'evidence.checks', label: 'Evidence checks', group: 'evidence', type: 'monthly_quota', routes: ['/jobs'] },
  {
    key: 'interviews.live',
    label: 'Live interview assistant',
    group: 'interviews',
    type: 'on_off_addon',
    routes: ['/live'],
  },
  { key: 'packs.client', label: 'Client shortlist page', group: 'branding', type: 'on_off', routes: ['/packs'] },
];
const team: Plan = {
  id: 'p1',
  audience: 'workspace',
  name: 'Team',
  description: 'For agencies and small hiring teams.',
  pricing: 'list',
  price: aed(145_000),
  yearlyPrice: aed(1_450_000),
  period: 'monthly_and_yearly',
  vat: 'excluded',
  trialDays: 14,
  membersIncluded: 10,
  liveJobs: 20,
  extraMember: aed(12_000),
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features: {
    'evidence.checks': { kind: 'number', value: 500 },
    'interviews.live': { kind: 'addon', price: aed(30_000) },
    'packs.client': { kind: 'off' },
  },
  status: 'on_sale',
  isDefault: false,
  updatedAt: '2026-12-01T00:00:00.000Z',
};
const enterprise: Plan = {
  ...team,
  id: 'p2',
  name: 'Enterprise',
  visibility: 'private',
  status: 'draft',
  isDefault: false,
  updatedAt: '2026-12-01T00:00:00.000Z',
  features: { 'evidence.checks': { kind: 'number', value: 5000, overage: aed(400) }, 'packs.client': { kind: 'on' } },
};
const graduates: Plan = {
  ...team,
  id: 'p3',
  audience: 'candidate',
  name: 'Plus for graduates',
  price: aed(2900),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'included',
  trialDays: null,
  membersIncluded: null,
  liveJobs: null,
  extraMember: null,
  eligibility: 'verified_university_email',
  endsAfterMonths: 12,
  features: {},
  status: 'draft',
  isDefault: false,
  updatedAt: '2026-12-01T00:00:00.000Z',
};
const rows: PlanRow[] = [team, enterprise, graduates].map((p) => ({
  ...p,
  action: p.status === 'draft' ? <button type="button">Put on sale: {p.name}</button> : null,
}));

describe('Plans', () => {
  it('counts each audience on its tab and shows the workspace plans first, with their price and basis', () => {
    show(
      <List
        features={master}
        deleted={{ count: 0, list: null }}
        rows={rows}
        audience="workspace"
        onAudienceChange={() => {}}
        notice={null}
        create={<button type="button">Create plan</button>}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Plans' })).toBeTruthy();
    // AIV-P1-765: the Add is in the bottom bar.
    expect(screen.getByRole('button', { name: 'Create plan' }).closest('[data-page-bar]')).toBeTruthy();
    // AIV-P1-764: the title is the menu's word, and a page the menu opens has no breadcrumb.
    expect(screen.queryByRole('navigation', { name: 'Breadcrumb' })).toBeNull();
    expect(screen.getByRole('radio', { name: /Workspace plans/ }).closest('label')?.textContent).toContain('2');
    expect(screen.getByRole('radio', { name: /Candidate plans/ }).closest('label')?.textContent).toContain('1');
    const table = screen.getByRole('table', { name: 'Workspace plans' });
    const row = within(table).getByText('Team').closest('tr')?.textContent ?? '';
    expect(row).toContain('AED 1450');
    expect(row).toContain('a month, or AED 14,500 a year, before VAT');
    expect(row).toContain('10 members · 20 live jobs · 14-day free trial');
    // No subscription is stored yet: "Not yet available", never a 0.
    expect(row).toContain('Not yet available');
  });

  it('marks the default plan with its word, and no axe violation', async () => {
    const { container } = show(
      <List
        features={master}
        deleted={{ count: 0, list: null }}
        rows={rows.map((row) => ({ ...row, isDefault: row.id === team.id }))}
        audience="workspace"
        onAudienceChange={() => {}}
        notice={null}
        create={null}
      />,
    );
    const table = screen.getByRole('table', { name: 'Workspace plans' });
    expect(within(table).getByText('Team').closest('tr')?.textContent).toContain('Default plan');
    expect(within(table).getByText('Enterprise').closest('tr')?.textContent).not.toContain('Default plan');
    const found = await axe.run(container, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(found.violations).toEqual([]);
  });

  it('reads status in words with the plan, and a private plan says both that it is private and whether it is on sale', () => {
    show(
      <List
        features={master}
        deleted={{ count: 0, list: null }}
        rows={[...rows, { ...enterprise, id: 'p4', name: 'Partner', status: 'on_sale', action: null }]}
        audience="workspace"
        onAudienceChange={() => {}}
        notice={null}
        create={null}
      />,
    );
    const table = screen.getByRole('table', { name: 'Workspace plans' });
    const statusOf = (name: string) => within(table).getByText(name).closest('tr')?.textContent ?? '';
    expect(statusOf('Team')).toContain('On sale');
    expect(statusOf('Team')).not.toContain('Private');
    expect(statusOf('Enterprise')).toContain('Draft');
    expect(statusOf('Enterprise')).toContain('Private');
    expect(statusOf('Partner')).toContain('On sale');
    expect(statusOf('Partner')).toContain('Private');
    // Each word has its own icon (status never by colour alone).
    for (const word of ['Draft', 'Private'])
      expect(
        within(within(table).getByText('Enterprise').closest('tr') as HTMLElement)
          .getByText(word)
          .querySelector('svg'),
      ).toBeTruthy();
  });

  it('lists a candidate plan with VAT included and its terms, and offers Put on sale for a draft only', () => {
    show(
      <List
        features={master}
        deleted={{ count: 0, list: null }}
        rows={rows}
        audience="candidate"
        onAudienceChange={() => {}}
        notice={null}
        create={null}
      />,
    );
    const table = screen.getByRole('table', { name: 'Candidate plans' });
    const row = within(table).getByText('Plus for graduates').closest('tr')?.textContent ?? '';
    expect(row).toContain('AED 29');
    expect(row).toContain('a month, VAT included');
    expect(row).toContain('Needs a verified university email. Normal Plus price after 12 months.');
    expect(row).toContain('Draft');
    expect(within(table).getByRole('button', { name: 'Put on sale: Plus for graduates' })).toBeTruthy();
  });

  it('keeps the confirmation of a plan put on sale in view, outside the row that changes', () => {
    show(
      <List
        features={master}
        deleted={{ count: 0, list: null }}
        rows={rows}
        audience="workspace"
        onAudienceChange={() => {}}
        create={null}
        notice="Team is on sale."
      />,
    );
    expect(screen.getByRole('status').textContent).toContain('Team is on sale.');
  });

  it('draws what each workspace plan includes from what it stored, with the plan row for Members and Live jobs', () => {
    show(
      <List
        features={master}
        deleted={{ count: 0, list: null }}
        rows={rows}
        audience="workspace"
        onAudienceChange={() => {}}
        notice={null}
        create={null}
      />,
    );
    const table = screen.getByRole('table', { name: 'What each workspace plan includes' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Feature', 'Team', 'Enterprise']);
    const cells = (label: string) =>
      [...(within(table).getByText(label).closest('tr')?.querySelectorAll('td') ?? [])].map((c) =>
        c.textContent.replaceAll('\u00a0', ' '),
      );
    expect(cells('Members')).toEqual(['Members', '10', '10']);
    // AIV-P5-081: Team waits at the quota, Enterprise sells checks above it at its own price.
    expect(cells('Evidence checks')).toEqual([
      'Evidence checks',
      '500 · Above it, new checks wait.',
      '5,000 · Above it, AED 4 each.',
    ]);
    expect(cells('Live interview assistant')).toEqual(['Live interview assistant', 'Add-on', 'Not set']);
    expect(cells('Client shortlist page')).toEqual(['Client shortlist page', 'Not included', 'Included']);
  });

  it('draws no feature table for candidate plans', () => {
    show(
      <List
        features={master}
        deleted={{ count: 0, list: null }}
        rows={rows}
        audience="candidate"
        onAudienceChange={() => {}}
        notice={null}
        create={null}
      />,
    );
    expect(screen.queryByRole('table', { name: 'What each workspace plan includes' })).toBeNull();
  });

  it('says when there is no plan, and reports a tab change', async () => {
    const onChange = vi.fn();
    show(
      <List
        features={master}
        deleted={{ count: 0, list: null }}
        rows={[]}
        audience="workspace"
        onAudienceChange={onChange}
        notice={null}
        create={null}
      />,
    );
    expect(screen.getByText('No plans saved yet.')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: /Candidate plans/ }));
    expect(onChange).toHaveBeenCalledWith('candidate');
  });
});

const view = (change: Partial<PlanFormView> = {}): Omit<PlanFormView, 'text'> => ({
  formRef: { current: null },
  values: { ...emptyForm('candidate', master), name: 'Plus for graduates', price: '29' },
  editing: null,
  changes: null,
  features: planFeaturesOf(master),
  masterCount: master.length,
  onFeatureChange: vi.fn(),
  onAddonPriceChange: vi.fn(),
  onOverageChange: vi.fn(),
  onChange: vi.fn(),
  onAudienceChange: vi.fn(),
  errors: {},
  step: 'edit',
  preview: null,
  onPreview: vi.fn(),
  onBack: vi.fn(),
  onSave: vi.fn(async () => {}),
  saving: false,
  failure: null,
  ...change,
});

const barOf = () => document.querySelector<HTMLElement>('[data-page-bar]') as HTMLElement;

describe('Create a plan', () => {
  // AIV-P1-765: one bar on both steps, for a new plan and for a draft being edited.
  it.each([
    ['a new plan', null],
    ['a draft', { name: 'Team' }],
  ])('has the bar on both steps, for %s', async (_case, editing) => {
    const onPreview = vi.fn();
    const onSave = vi.fn(async () => {});
    const names = () => [...barOf().querySelectorAll('a, button')].map((b) => b.textContent);
    const { rerender } = show(<Form {...view({ editing, onPreview, onSave })} />);
    expect(names()).toEqual(['Cancel', 'Preview pricing card']);
    await userEvent.click(within(barOf()).getByRole('button', { name: 'Preview pricing card' }));
    expect(onPreview).toHaveBeenCalledOnce();
    rerender(
      <IntlProvider {...intl}>
        <Form {...view({ editing, step: 'preview', preview: team, onSave })} />
      </IntlProvider>,
    );
    expect(document.querySelectorAll('[data-page-bar]')).toHaveLength(1);
    expect(names()).toEqual(['Back to edit', 'Save']);
    expect(onSave).not.toHaveBeenCalled();
  });

  // AIV-P1-767: the preview opens at once and "Save" takes the place of the button pressed.
  // SAFETY: mutation check: `onePress` taken off "Save" -> both cases failed
  it.each([
    [
      'double click',
      (preview: HTMLElement, save: () => HTMLElement) => {
        fireEvent.click(preview, { detail: 1 });
        fireEvent.click(save(), { detail: 2 });
      },
    ],
    [
      'double tap',
      async (preview: HTMLElement, save: () => HTMLElement) => {
        await tap(preview);
        await tap(save());
      },
    ],
  ])('a %s on "Preview pricing card" saves nothing', async (_, gesture) => {
    const onSave = vi.fn(async () => {});
    function Previewing() {
      const [step, setStep] = useState<'edit' | 'preview'>('edit');
      return <Form {...view({ step, preview: team, onPreview: () => setStep('preview'), onSave })} />;
    }
    show(<Previewing />);
    await gesture(screen.getByRole('button', { name: 'Preview pricing card' }), () =>
      screen.getByRole('button', { name: 'Save' }),
    );
    expect(onSave).not.toHaveBeenCalled();
  });

  // AIV-P1-764: the breadcrumb starts at the menu's section, and the draft rule is said once, before any preview.
  it('opens under "Plans" and says once that a plan starts as a draft', () => {
    show(<Form {...view()} />);
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(crumbs.textContent).not.toContain('Billing');
    expect(within(crumbs).getByRole('link', { name: 'Plans' }).getAttribute('href')).toBe('/ops/billing/plans');
    expect(
      screen.getAllByText('Saved plans start as drafts. Nobody can buy a draft until you put it on sale.'),
    ).toHaveLength(1);
  });

  it('shows the ranking row as fixed, with no control, and the candidate fields only for candidates', () => {
    show(<Form {...view()} />);
    expect(screen.getByText('Fixed for every plan')).toBeTruthy();
    expect(screen.getByLabelText('Who can buy it')).toBeTruthy();
    expect(screen.queryByLabelText('Members included')).toBeNull();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toContain('Preview pricing card');
  });

  it('shows the workspace limits for workspaces, and a yearly price only for both periods', () => {
    const values = { ...emptyForm('workspace', master), period: 'monthly_and_yearly' as const };
    show(<Form {...view({ values })} />);
    expect(screen.getByLabelText('Members included')).toBeTruthy();
    expect(screen.getByLabelText('Yearly price in AED')).toBeTruthy();
    expect(screen.queryByLabelText('Who can buy it')).toBeNull();
  });

  it('lists a number field per limit or quota and Off, On and Add-on per switch, from the master', async () => {
    const onFeatureChange = vi.fn();
    const values = {
      ...emptyForm('workspace', master),
      features: { 'evidence.checks': '500', 'interviews.live': 'addon', 'packs.client': 'off' },
    };
    show(<Form {...view({ values, onFeatureChange })} />);
    expect(screen.getByText('Features, from the feature master')).toBeTruthy();
    expect(screen.getByLabelText('Evidence checks')).toBeTruthy();
    expect(screen.queryByLabelText('Members')).toBeNull();
    const live = screen.getByRole('radiogroup', { name: 'Live interview assistant' });
    expect(
      within(live)
        .getAllByRole('radio')
        .map((r) => r.getAttribute('aria-label') ?? r.closest('label')?.textContent),
    ).toEqual(['Off', 'On', 'Add-on']);
    const client = screen.getByRole('radiogroup', { name: 'Client shortlist page' });
    expect(within(client).getAllByRole('radio')).toHaveLength(2);
    // An add-on asks its price; picking On sends the choice by key.
    expect(screen.getByLabelText('Add-on price in AED a month')).toBeTruthy();
    await userEvent.click(within(client).getByRole('radio', { name: /On/ }));
    expect(onFeatureChange).toHaveBeenCalledWith('packs.client', 'on');
  });

  // AIV-P5-081
  it('asks whether evidence checks are sold above the quota, and the price of one only when they are', async () => {
    const onOverageChange = vi.fn();
    const values = emptyForm('workspace', master);
    const { rerender } = show(<Form {...view({ values, onOverageChange })} />);
    const above = screen.getByRole('radiogroup', { name: 'Above the quota' });
    expect(screen.queryByLabelText('Price of one check above it, in AED')).toBeNull();
    await userEvent.click(within(above).getByRole('radio', { name: /Sold above it/ }));
    expect(onOverageChange).toHaveBeenCalledWith('evidence.checks', '');
    rerender(
      <IntlProvider {...intl}>
        <Form {...view({ values: { ...values, overagePrices: { 'evidence.checks': '5' } }, onOverageChange })} />
      </IntlProvider>,
    );
    expect(screen.getByLabelText('Price of one check above it, in AED')).toBeTruthy();
    expect(screen.getByText('Above it, AED 5 each.')).toBeTruthy();
    await userEvent.click(within(above).getByRole('radio', { name: /New checks wait/ }));
    expect(onOverageChange).toHaveBeenLastCalledWith('evidence.checks', null);
  });

  it('names a refused overage price on the price field, not the quota', () => {
    const values = { ...emptyForm('workspace', master), overagePrices: { 'evidence.checks': '0' } };
    show(<Form {...view({ values, errors: { features: { 'evidence.checks': 'feature_overage_price' } } })} />);
    expect(screen.getByLabelText('Price of one check above it, in AED').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText('Evidence checks').getAttribute('aria-invalid')).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe(
      'Enter the price of one check above the quota in AED, such as 5.',
    );
  });

  it('shows a refused feature value beside that feature only', () => {
    const values = emptyForm('workspace', master);
    show(<Form {...view({ values, errors: { features: { 'evidence.checks': 'feature_negative' } } })} />);
    expect(screen.getByLabelText('Evidence checks').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Enter 0 or more.');
  });

  it('names the add-on price refusal on the price field, for assistive technology', () => {
    const values = {
      ...emptyForm('workspace', master),
      features: { 'evidence.checks': '5', 'interviews.live': 'addon' },
    };
    show(<Form {...view({ values, errors: { features: { 'interviews.live': 'feature_addon_price' } } })} />);
    const price = screen.getByLabelText('Add-on price in AED a month');
    expect(price.getAttribute('aria-invalid')).toBe('true');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Enter the add-on price in AED, such as 300.');
    const refusal = alert.querySelector('p');
    expect(price.getAttribute('aria-describedby')?.split(' ')).toContain(refusal?.id);
  });

  it('shows a refusal beside its field, named for assistive technology', () => {
    show(<Form {...view({ errors: { price: 'price_invalid' } })} />);
    const price = screen.getByLabelText('Price in AED');
    expect(price.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain('Enter a price of 0 or more');
  });

  it('previews the card with the price and the draft note, and saves only on "Save as draft"', async () => {
    const onSave = vi.fn(async () => {});
    const preview = {
      ...graduates,
      id: undefined,
      status: undefined,
    } as never;
    show(<Form {...view({ step: 'preview', preview, onSave })} />);
    expect(screen.getByText('AED 29')).toBeTruthy();
    expect(screen.getByText('a month, VAT included')).toBeTruthy();
    expect(screen.getByText(/Nobody can buy a draft until you put it on sale/)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledOnce();
  });

  it('a failed save is said in the bottom bar (AIV-P1-761)', () => {
    show(<Form {...view({ step: 'preview', preview: graduates, failure: 'failed' })} />);
    expect(screen.getByRole('alert').closest('[data-page-bar]')).toBeTruthy();
  });

  it('says it is saved as a draft, and links to the plans', () => {
    show(<Form {...view({ step: 'saved' })} />);
    expect(screen.getByRole('status').textContent).toContain('Saved as a draft.');
    expect(screen.getByRole('link', { name: 'See it in Plans' }).getAttribute('href')).toBe('/ops/billing/plans');
  });
});

const workspaceView = (values: Partial<PlanFormView['values']>, change: Partial<PlanFormView> = {}) =>
  view({ values: { ...emptyForm('workspace', master), ...values }, ...change });

describe('free trial, by agreement and unlimited (AIV-P5-076)', () => {
  it('hides the price, the period and the extra member for a free trial, and offers 7 or 14 days', async () => {
    show(<Form {...workspaceView({ pricing: 'free_trial', trial: '14' })} />);
    for (const label of ['Price in AED', 'Billing period', 'Extra member'])
      expect(screen.queryByLabelText(label)).toBeNull();
    await userEvent.click(screen.getByLabelText('Free trial'));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['7 days', '14 days']);
  });

  it('hides the free trial too for a plan by agreement', () => {
    show(<Form {...workspaceView({ pricing: 'by_agreement' })} />);
    for (const label of ['Price in AED', 'Billing period', 'Extra member', 'Free trial'])
      expect(screen.queryByLabelText(label)).toBeNull();
  });

  it('has an Unlimited box beside each limit that disables it, and no extra member for unlimited members', async () => {
    const onChange = vi.fn();
    show(<Form {...workspaceView({ members: 'unlimited', liveJobs: '5' }, { onChange })} />);
    expect((screen.getByLabelText('Members included') as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByLabelText('Extra member')).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Unlimited: Live jobs' }));
    expect(onChange).toHaveBeenCalledWith('liveJobs', 'unlimited');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Unlimited: Members included' }));
    expect(onChange).toHaveBeenCalledWith('members', '');
  });
});

describe('editing a draft (AIV-P5-077)', () => {
  const editing = { name: 'Starter' };

  it('titles the form with the saved name, locks who buys it and asks a reason', () => {
    show(<Form {...view({ editing })} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Edit Starter' })).toBeTruthy();
    expect(screen.getByText('This plan is a draft. Nobody can buy it until you put it on sale.')).toBeTruthy();
    expect(screen.queryByRole('radiogroup', { name: 'Who buys it' })).toBeNull();
    expect(screen.getByText('Who buys it').parentElement?.textContent).toBe('Who buys itCandidates');
    expect(screen.getByLabelText('Reason')).toBeTruthy();
    expect(
      screen.getByText(
        'No plan can change how candidates are scored or ranked, and recruiters never see who pays for Plus.',
      ),
    ).toBeTruthy();
  });

  it('lists what changed under the card and saves with "Save changes"', async () => {
    const onSave = vi.fn(async () => {});
    show(<Form {...view({ editing, step: 'preview', preview: graduates, changes: ['Live jobs: 5 → 8'], onSave })} />);
    expect(screen.getByText('Live jobs: 5 → 8')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledOnce();
  });

  it('cannot save when nothing changed', () => {
    show(<Form {...view({ editing, step: 'preview', preview: graduates, changes: [] })} />);
    expect(screen.getByText('Nothing has changed.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
