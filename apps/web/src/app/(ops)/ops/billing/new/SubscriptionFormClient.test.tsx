// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Feature, Plan } from '@/features/ops/domain/subscriptions.ts';
import { SubscriptionFormClient } from './SubscriptionFormClient.tsx';

// AIV-P5-041: "What they get" on the create form, with its controller. Synthetic plan and workspace only.
const previewSubscription = vi.fn();
const createSubscription = vi.fn();
vi.mock('@/features/ops/services/subscriptions.ts', () => ({
  previewSubscription: (input: unknown) => previewSubscription(input),
  createSubscription: (input: unknown) => createSubscription(input),
  grantComplimentary: vi.fn(),
}));
vi.mock('@/features/ops/services/searchWorkspaces.ts', () => ({
  searchWorkspaces: async () => ({
    rows: [{ id: '0190d4a2-0000-7000-8000-0000000000a1', name: 'Gulf Talent Partners' }],
  }),
}));

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const feature = (key: string, label: string, type: Feature['type']): Feature => ({
  key,
  label,
  group: 'core',
  type,
  routes: ['/jobs'],
});
const master = [
  feature('core.members', 'Members', 'limit'),
  feature('evidence.checks', 'Evidence checks', 'monthly_quota'),
  feature('interviews.live', 'Live interview assistant', 'on_off_addon'),
  feature('packs.client', 'Client shortlist page', 'on_off'),
  // The plan below holds no value for it, as every plan saved before the intake features (migration 0011).
  feature('intake.cvs', 'CVs read', 'monthly_quota'),
];
const team: Plan = {
  id: '0190d4a2-0000-7000-8000-0000000000d1',
  audience: 'workspace',
  name: 'Team',
  description: 'For a hiring team.',
  pricing: 'list',
  price: aed(145_000),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 14,
  membersIncluded: 10,
  liveJobs: 5,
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
  updatedAt: '2026-11-01T00:00:00.000Z',
};

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'UTC');
});
beforeEach(() => {
  vi.clearAllMocks();
  previewSubscription.mockResolvedValue({
    ok: true,
    value: {
      planName: 'Team',
      members: 12,
      period: 'monthly',
      base: aed(145_000),
      extra: { count: 2, amount: aed(24_000) },
      addOns: [{ key: 'interviews.live', label: 'Live interview assistant', amount: aed(30_000) }],
      net: aed(199_000),
      country: 'United Arab Emirates',
      vatTreatment: 'standard',
      vatRateBp: 500,
      vat: aed(9_950),
      total: aed(208_950),
      dueOn: '2026-12-31',
    },
  });
});
afterEach(cleanup);

async function chooseWorkspace(plan: Plan = team) {
  const user = userEvent.setup();
  render(
    <IntlProvider {...intl}>
      <SubscriptionFormClient plans={[plan]} today="2026-11-29" features={master} />
    </IntlProvider>,
  );
  await user.click(screen.getByRole('button', { name: 'Search' }));
  await user.click(await screen.findByRole('button', { name: /^Gulf Talent Partners/ }));
  return user;
}
const row = (name: RegExp) => within(screen.getByRole('row', { name }));
const preview = () => screen.getByRole('button', { name: 'Preview' });

describe('What they get (AIV-P5-041)', () => {
  it('shows the plan’s value of each feature, then this customer’s', async () => {
    await chooseWorkspace();
    expect(screen.getByRole('table', { name: 'What they get Gulf Talent Partners · Team' })).toBeTruthy();
    expect(row(/^Members/).getByText('Plan limit 10')).toBeTruthy();
    expect(row(/^Evidence checks/).getByText('Plan quota 500 · above it, new checks wait')).toBeTruthy();
    expect(row(/^Evidence checks/).getByText('From plan')).toBeTruthy();
    expect(row(/^Client shortlist page/).getByText('Not in Team')).toBeTruthy();
    expect(row(/^Live interview assistant/).getByText('Add-on, AED 300 a month')).toBeTruthy();
  });

  it('adds an add-on and an agreed change by keyboard, and previews the server’s next invoice', async () => {
    const user = await chooseWorkspace();
    await user.clear(screen.getByLabelText('Members'));
    await user.type(screen.getByLabelText('Members'), '12');
    screen.getByRole('button', { name: 'Add Live interview assistant' }).focus();
    await user.keyboard('{Enter}');
    screen.getByRole('button', { name: 'Agree a change to Client shortlist page' }).focus();
    await user.keyboard('{Enter}');
    expect(row(/^Client shortlist page/).getByText('Turned on')).toBeTruthy();
    await user.type(screen.getByLabelText('Agreed until, for Client shortlist page'), '2027-03-01');
    await user.type(screen.getByLabelText('Reason (required, kept in the audit log)'), 'Pilot agreement');
    await user.click(preview());
    expect(previewSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        members: 12,
        addOns: ['interviews.live'],
        overrides: [{ featureKey: 'packs.client', value: { kind: 'on' }, endsOn: '2027-03-01' }],
        reason: 'Pilot agreement',
      }),
    );
    expect(
      screen.getByText(
        'Team AED 1,450 · 2 extra members AED 240 · Live interview assistant AED 300 = AED 1,990 a month before VAT',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Client shortlist page: on until', { exact: false })).toBeTruthy();
    expect(createSubscription).not.toHaveBeenCalled();
  });

  it('says on the row that an agreed change needs a day, and sends nothing', async () => {
    const user = await chooseWorkspace();
    await user.click(screen.getByRole('button', { name: 'Agree a change to Client shortlist page' }));
    await user.click(preview());
    expect(row(/^Client shortlist page/).getByRole('alert').textContent).toBe(
      'An agreed change needs the day it ends.',
    );
    expect(previewSubscription).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove the agreed change to Client shortlist page' }));
    expect(row(/^Client shortlist page/).getByText('From plan')).toBeTruthy();
  });

  it('takes a number for a quota the plan holds no value for, and sends it as a number', async () => {
    const user = await chooseWorkspace();
    expect(row(/^CVs read/).getByText('Not set')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Agree a change to CVs read' }));
    const value = screen.getByLabelText('Agreed value for CVs read');
    expect(value).toHaveProperty('value', '');
    await user.type(value, '300');
    await user.type(screen.getByLabelText('Agreed until, for CVs read'), '2027-03-01');
    await user.type(screen.getByLabelText('Reason (required, kept in the audit log)'), 'Pilot agreement');
    await user.click(preview());
    expect(previewSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        overrides: [{ featureKey: 'intake.cvs', value: { kind: 'number', value: 300 }, endsOn: '2027-03-01' }],
      }),
    );
  });

  it('keeps the keyboard focus: on the new field after "Agree a change", back on the button after "Remove"', async () => {
    const user = await chooseWorkspace();
    const tabTo = async (name: string) => {
      const target = screen.getByRole('button', { name });
      for (let tabs = 0; tabs < 60 && document.activeElement !== target; tabs += 1) await user.tab();
      expect(document.activeElement).toBe(target);
    };
    await tabTo('Agree a change to Evidence checks');
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByLabelText('Agreed value for Evidence checks'));
    await tabTo('Remove the agreed change to Evidence checks');
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Agree a change to Evidence checks' }));
    await tabTo('Agree a change to Client shortlist page');
    await user.keyboard('{Enter}');
    expect(document.activeElement).toBe(screen.getByLabelText('Agreed until, for Client shortlist page'));
  });

  it('shows the seats paid for above a plan limit of 1,000 in the Members row', async () => {
    const user = await chooseWorkspace({ ...team, membersIncluded: 1000 });
    expect(row(/^Members/).getByText('Plan limit 1,000')).toBeTruthy();
    await user.clear(screen.getByLabelText('Members'));
    await user.type(screen.getByLabelText('Members'), '1002');
    expect(row(/^Members/).getByText('1002')).toBeTruthy();
  });

  // The server's numbers for a price that includes VAT: the lines add up to the total, not to the net.
  it('adds the next invoice up to the total where the plan’s price includes VAT', async () => {
    previewSubscription.mockResolvedValue({
      ok: true,
      value: {
        planName: 'Team',
        members: 10,
        period: 'monthly',
        base: aed(105_000),
        extra: null,
        addOns: [],
        net: aed(100_000),
        country: 'United Arab Emirates',
        vatTreatment: 'standard',
        vatRateBp: 500,
        vat: aed(5_000),
        total: aed(105_000),
        dueOn: '2026-12-31',
      },
    });
    // AIV-P5-081: only a plan that sells checks above the quota says they can be added.
    const sold = { ...team.features, 'evidence.checks': { kind: 'number' as const, value: 500, overage: aed(500) } };
    const user = await chooseWorkspace({ ...team, vat: 'included', price: aed(105_000), features: sold });
    await user.type(screen.getByLabelText('Reason (required, kept in the audit log)'), 'Pilot agreement');
    await user.click(preview());
    expect(
      screen.getByText('Team AED 1,050 = AED 1,050 a month including VAT, plus any evidence checks above the quota'),
    ).toBeTruthy();
  });

  it('says a rate with a fraction as it is: 7.5% is never 8%', async () => {
    previewSubscription.mockResolvedValue({
      ok: true,
      value: {
        planName: 'Team',
        members: 10,
        period: 'monthly',
        base: aed(100_000),
        extra: null,
        addOns: [],
        net: aed(100_000),
        country: 'Qatar',
        vatTreatment: 'standard',
        vatRateBp: 750,
        vat: aed(7_500),
        total: aed(107_500),
        dueOn: '2026-12-31',
      },
    });
    const user = await chooseWorkspace();
    await user.type(screen.getByLabelText('Reason (required, kept in the audit log)'), 'Pilot agreement');
    await user.click(preview());
    expect(screen.getByText('VAT at 7.5%')).toBeTruthy();
  });

  // AIV-P5-074: the server reads the VAT from the workspace's billing country.
  it('a customer in a reverse-charge country pays no VAT, and the preview says the wording is not there yet', async () => {
    previewSubscription.mockResolvedValue({
      ok: true,
      value: {
        planName: 'Team',
        members: 10,
        period: 'monthly',
        base: aed(145_000),
        extra: null,
        addOns: [],
        net: aed(145_000),
        country: 'Singapore',
        vatTreatment: 'reverse_charge',
        vatRateBp: 0,
        vat: aed(0),
        total: aed(145_000),
        dueOn: '2026-12-31',
      },
    });
    const user = await chooseWorkspace();
    await user.type(screen.getByLabelText('Reason (required, kept in the audit log)'), 'Pilot agreement');
    await user.click(preview());
    const bill = within(screen.getByLabelText('First invoice'));
    expect(bill.getByText('Singapore')).toBeTruthy();
    expect(bill.getByText('Reverse charge')).toBeTruthy();
    expect(bill.getByText('VAT, reverse charge')).toBeTruthy();
    expect(screen.getByText('Reverse charge wording goes here. The tax adviser has not answered yet.')).toBeTruthy();
  });
});

describe('Complimentary Plus needs an end date and a reason (AIV-P5-028)', () => {
  // SAFETY: mutation check: stopped checkCandidateForm at the first problem -> this test failed
  it('with neither, both errors show and nothing goes further', async () => {
    const user = userEvent.setup();
    render(
      <IntlProvider {...intl}>
        <SubscriptionFormClient plans={[team]} today="2026-11-29" features={master} />
      </IntlProvider>,
    );
    await user.click(screen.getByRole('radio', { name: 'A candidate' }));
    await user.type(screen.getByLabelText('Candidate account id'), '0190d4a2-0000-7000-8000-000000004471');
    await user.click(preview());
    for (const label of ['Ends on', 'Reason (required, kept in the audit log)'])
      expect(screen.getByLabelText(label).getAttribute('aria-invalid')).toBe('true');
    // The end date's message is its hint's sentence too, so it shows twice once it is an error.
    expect(screen.getAllByText('Complimentary plans always have an end date.')).toHaveLength(2);
    expect(screen.getByText('Reason (required, kept in the audit log). At least 10 characters.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create subscription' })).toBeNull();
    expect(createSubscription).not.toHaveBeenCalled();
  });
});

const reason = () => screen.getByLabelText('Reason (required, kept in the audit log)');
const heading = () => screen.getByRole('heading', { name: 'Preview: what happens when you confirm' });

describe('The form goes where the operator has to look (AIV-P2-238)', () => {
  it('takes the reader to the empty reason when Preview is refused', async () => {
    previewSubscription.mockResolvedValue({ ok: false, error: 'reason_required' });
    const user = await chooseWorkspace();
    const scrolled = vi.fn();
    reason().scrollIntoView = scrolled;
    await user.click(preview());
    expect(document.activeElement).toBe(reason());
    expect(scrolled).toHaveBeenCalled();
  });

  it('takes the reader to a refusal of the whole "What they get" block', async () => {
    previewSubscription.mockResolvedValue({ ok: false, error: 'addon_not_offered' });
    const user = await chooseWorkspace();
    await user.type(reason(), 'Pilot agreement');
    await user.click(preview());
    expect(document.activeElement?.textContent).toBe('This plan does not offer that as an add-on.');
    expect(document.activeElement?.getAttribute('role')).toBe('alert');
  });

  it('brings a valid preview into view, and after creating links to the workspace', async () => {
    createSubscription.mockResolvedValue({ ok: true });
    const user = await chooseWorkspace();
    await user.type(reason(), 'Pilot agreement');
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    await user.click(preview());
    expect(document.activeElement).toBe(heading());
    expect(scrolled.mock.contexts).toContain(heading());
    // Escape still cancels with the focus on the heading.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'Create subscription' })).toBeNull();
    await user.click(preview());
    // jsdom has none of its own.
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    await user.click(screen.getByRole('button', { name: 'Create subscription' }));
    expect((await screen.findByRole('link', { name: 'See the workspace' })).getAttribute('href')).toBe(
      '/ops/workspaces/0190d4a2-0000-7000-8000-0000000000a1/subscription',
    );
  });
});

it('opens with the workspace the operator came from chosen, and still lets another be searched for', async () => {
  const user = userEvent.setup();
  render(
    <IntlProvider {...intl}>
      <SubscriptionFormClient
        plans={[team]}
        today="2026-11-29"
        features={master}
        workspace={{ id: '0190d4a2-0000-7000-8000-0000000000a2', name: 'Sample Logistics LLC' }}
      />
    </IntlProvider>,
  );
  expect(screen.getByText('Chosen: Sample Logistics LLC')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Search' }));
  await user.click(await screen.findByRole('button', { name: /^Gulf Talent Partners/ }));
  expect(screen.getByText('Chosen: Gulf Talent Partners')).toBeTruthy();
});
