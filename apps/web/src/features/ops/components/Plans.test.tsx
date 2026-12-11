// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { emptyForm, type Plan, type PlanFormView, type PlanText } from '../domain/plans.ts';
import { PlanForm } from './PlanForm.tsx';
import { PlansList, type PlanRow } from './PlansList.tsx';

// AIV-P5-027: Plans and pricing, and Create a plan. Synthetic plans only.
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
    amount: `AED ${plan.price.amountMinor / 100}`,
    rest: plan.vat === 'included' ? 'a month, VAT included' : 'a month, or AED 14,500 a year, before VAT',
  }),
  includes: (plan) =>
    plan.audience === 'candidate'
      ? 'Needs a verified university email. Normal Plus price after 12 months.'
      : '10 members · 20 live jobs · 14-day free trial',
};
const List = (props: Omit<ComponentProps<typeof PlansList>, 'text'>) => <PlansList {...props} text={text} />;
const Form = (props: Omit<PlanFormView, 'text'>) => <PlanForm {...props} text={text} />;
const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });

const team: Plan = {
  id: 'p1',
  audience: 'workspace',
  name: 'Team',
  description: 'For agencies and small hiring teams.',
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
  status: 'on_sale',
};
const enterprise: Plan = { ...team, id: 'p2', name: 'Enterprise', visibility: 'private', status: 'draft' };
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
  status: 'draft',
};
const rows: PlanRow[] = [team, enterprise, graduates].map((p) => ({
  ...p,
  action: p.status === 'draft' ? <button type="button">Put on sale: {p.name}</button> : null,
}));

describe('Plans and pricing', () => {
  it('counts each audience on its tab and shows the workspace plans first, with their price and basis', () => {
    show(
      <List
        rows={rows}
        audience="workspace"
        onAudienceChange={() => {}}
        notice={null}
        create={<button type="button">Create plan</button>}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Plans and pricing' })).toBeTruthy();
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

  it('reads status in words with the plan: On sale, Draft and Private (a private plan is Private even as a draft)', () => {
    show(<List rows={rows} audience="workspace" onAudienceChange={() => {}} notice={null} create={null} />);
    const table = screen.getByRole('table', { name: 'Workspace plans' });
    expect(within(table).getByText('Team').closest('tr')?.textContent).toContain('On sale');
    expect(within(table).getByText('Enterprise').closest('tr')?.textContent).toContain('Private');
  });

  it('lists a candidate plan with VAT included and its terms, and offers Put on sale for a draft only', () => {
    show(<List rows={rows} audience="candidate" onAudienceChange={() => {}} notice={null} create={null} />);
    const table = screen.getByRole('table', { name: 'Candidate plans' });
    const row = within(table).getByText('Plus for graduates').closest('tr')?.textContent ?? '';
    expect(row).toContain('AED 29');
    expect(row).toContain('a month, VAT included');
    expect(row).toContain('Needs a verified university email. Normal Plus price after 12 months.');
    expect(row).toContain('Draft');
    expect(within(table).getByRole('button', { name: 'Put on sale: Plus for graduates' })).toBeTruthy();
  });

  it('keeps the confirmation of a plan put on sale in view, outside the row that changes', () => {
    show(<List rows={rows} audience="workspace" onAudienceChange={() => {}} create={null} notice="Team is on sale." />);
    expect(screen.getByRole('status').textContent).toContain('Team is on sale.');
  });

  it('says when there is no plan, and reports a tab change', async () => {
    const onChange = vi.fn();
    show(<List rows={[]} audience="workspace" onAudienceChange={onChange} notice={null} create={null} />);
    expect(screen.getByText('No plans saved yet.')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: /Candidate plans/ }));
    expect(onChange).toHaveBeenCalledWith('candidate');
  });
});

const view = (change: Partial<PlanFormView> = {}): Omit<PlanFormView, 'text'> => ({
  values: { ...emptyForm('candidate'), name: 'Plus for graduates', price: '29' },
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

describe('Create a plan', () => {
  it('shows the ranking row as fixed, with no control, and the candidate fields only for candidates', () => {
    show(<Form {...view()} />);
    expect(screen.getByText('Fixed for every plan')).toBeTruthy();
    expect(screen.getByLabelText('Who can buy it')).toBeTruthy();
    expect(screen.queryByLabelText('Members included')).toBeNull();
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toContain('Preview pricing card');
  });

  it('shows the workspace limits for workspaces, and a yearly price only for both periods', () => {
    const values = { ...emptyForm('workspace'), period: 'monthly_and_yearly' as const };
    show(<Form {...view({ values })} />);
    expect(screen.getByLabelText('Members included')).toBeTruthy();
    expect(screen.getByLabelText('Yearly price in AED')).toBeTruthy();
    expect(screen.queryByLabelText('Who can buy it')).toBeNull();
  });

  it('shows a refusal beside its field, named for assistive technology', () => {
    show(<Form {...view({ errors: { price: 'price_invalid' } })} />);
    const price = screen.getByLabelText('Price in AED');
    expect(price.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain('Enter an amount in AED');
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
    await userEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    expect(onSave).toHaveBeenCalledOnce();
  });

  it('says it is saved as a draft, and links to the plans', () => {
    show(<Form {...view({ step: 'saved' })} />);
    expect(screen.getByRole('status').textContent).toContain('Saved as a draft.');
    expect(screen.getByRole('link', { name: 'See it in Plans and pricing' }).getAttribute('href')).toBe(
      '/ops/billing/plans',
    );
  });
});
