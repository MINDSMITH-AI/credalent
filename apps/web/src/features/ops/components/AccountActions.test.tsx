// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import axe from 'axe-core';
import {
  planChangeSchema,
  type ChangePlanView,
  type EndSubscriptionView,
  type ExtendTrialView,
} from '../domain/account.ts';
import { AccountActions } from './AccountActions.tsx';
import { ChangePlan } from './ChangePlan.tsx';
import { EndSubscription } from './EndSubscription.tsx';
import { ExtendTrial } from './ExtendTrial.tsx';

// AIV-P5-057: the two account dialogs, rendered with the console's translations.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });

const plan = (over: Partial<ChangePlanView> = {}): ChangePlanView => ({
  plans: [{ id: 'team', name: 'Team' }],
  renewsOn: '2026-12-01',
  open: true,
  onOpenChange: vi.fn(),
  planId: 'team',
  onPlanChange: vi.fn(),
  members: '10',
  onMembersChange: vi.fn(),
  when: 'renewal',
  onWhenChange: vi.fn(),
  onPreview: vi.fn(),
  previewing: false,
  preview: null,
  refusal: null,
  reason: '',
  onReasonChange: vi.fn(),
  canConfirm: false,
  onConfirm: vi.fn(async () => true),
  done: false,
  ...over,
});
const trial = (over: Partial<ExtendTrialView> = {}): ExtendTrialView => ({
  name: 'Trial Agency (example)',
  endsOn: '2026-12-10',
  newEndsOn: '2026-12-24',
  open: true,
  onOpenChange: vi.fn(),
  days: 14,
  onDaysChange: vi.fn(),
  reason: '',
  onReasonChange: vi.fn(),
  canConfirm: false,
  onConfirm: vi.fn(async () => {}),
  done: false,
  ...over,
});

describe('Change plan or seats', () => {
  it('before a preview there is no reason field and Confirm is disabled; the keyboard reaches Preview', async () => {
    const view = plan();
    show(<ChangePlan {...view} />);
    expect(screen.queryByRole('textbox', { name: 'Reason' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Confirm' }) as HTMLButtonElement).disabled).toBe(true);
    screen.getByRole('button', { name: 'Preview' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(view.onPreview).toHaveBeenCalled();
  });

  it('the preview shows the next invoice before VAT against today, and asks for a reason', () => {
    show(
      <ChangePlan
        {...plan({
          preview: {
            from: { planName: 'Team', members: 10 },
            to: { planName: 'Business', members: 25 },
            effectiveOn: '2026-12-01',
            renewsOn: '2026-12-01',
            currentNext: aed(145_000),
            next: aed(395_000),
            replaces: null,
            endedAddOns: [],
            basedOn: 0,
          },
        })}
      />,
    );
    expect(screen.getByText('Next invoice AED 3,950 before VAT instead of AED 1,450')).toBeDefined();
    expect(screen.getByRole('textbox', { name: 'Reason' })).toBeDefined();
  });

  it.each([
    [false, 'This replaces the change to Business, 25 seats, on 1 Feb.'],
    [true, 'This cancels the change to Business, 25 seats, on 1 Feb.'],
  ])('says what happens to a change still to come (cancels: %s)', (cancels, words) => {
    show(
      <ChangePlan
        {...plan({
          preview: {
            from: { planName: 'Team', members: 6 },
            to: { planName: 'Team', members: cancels ? 6 : 7 },
            replaces: { planName: 'Business', members: 25, effectiveOn: '2027-02-01', cancels },
            effectiveOn: '2027-01-10',
            renewsOn: '2027-02-01',
            currentNext: aed(395_000),
            next: aed(145_000),
            endedAddOns: [],
            basedOn: 1,
          },
        })}
      />,
    );
    expect(screen.getByText(words)).toBeDefined();
  });

  it('names the plan once when only the seats change', () => {
    const preview = {
      from: { planName: 'QA Team Monthly', members: 7 },
      to: { planName: 'QA Team Monthly', members: 10 },
      replaces: null,
      effectiveOn: '2026-12-29',
      renewsOn: '2027-01-29',
      currentNext: aed(145_000),
      next: aed(181_000),
      endedAddOns: [],
      basedOn: 0,
    };
    show(<ChangePlan {...plan({ preview })} />);
    expect(screen.getByText('QA Team Monthly, 7 to 10 seats, from 29 December 2026.')).toBeTruthy();
  });

  it('says how many seats are in use when too few are asked for', () => {
    show(<ChangePlan {...plan({ refusal: { error: 'seats_in_use', seats: 5 } })} />);
    expect(screen.getByRole('alert').textContent).toBe(
      '5 seats are used by the owner, admins, recruiters and the open invitations for those roles. Hiring owners and interviewers use none. Choose at least 5, or the workspace admin removes people or revokes invitations first.',
    );
  });

  it('the request drops an amount the browser sends', () => {
    const fields = {
      workspaceId: '0190d4a2-0000-7000-8000-0000000000a1',
      planId: '0190d4a2-0000-7000-8000-0000000000a2',
      members: 25,
      when: 'renewal',
    };
    expect(planChangeSchema.parse({ ...fields, nextInvoiceAmountMinor: 100 })).toEqual(fields);
  });
});

// AIV-P5-079
const ending = (over: Partial<EndSubscriptionView> = {}): EndSubscriptionView => ({
  ended: false,
  today: '2026-12-20',
  open: true,
  onOpenChange: vi.fn(),
  endsOn: '',
  onEndsOnChange: vi.fn(),
  onPreview: vi.fn(),
  previewing: false,
  preview: null,
  refusal: null,
  reason: '',
  onReasonChange: vi.fn(),
  canConfirm: false,
  onConfirm: vi.fn(async () => true),
  done: false,
  ...over,
});

describe('End subscription', () => {
  it('before a preview there is no reason field and Confirm is disabled; the keyboard reaches the day and Preview', async () => {
    const view = ending();
    show(<EndSubscription {...view} />);
    expect(screen.queryByRole('textbox', { name: 'Reason' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Confirm' }) as HTMLButtonElement).disabled).toBe(true);
    const day = screen.getByLabelText('Ends on');
    expect(day.getAttribute('min')).toBe('2026-12-20');
    day.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Preview' }));
    await userEvent.keyboard('{Enter}');
    expect(view.onPreview).toHaveBeenCalled();
  });

  it('names the plan read from that day and what locks, says nothing is removed, and asks for a reason', async () => {
    const { baseElement } = show(
      <EndSubscription
        {...ending({
          endsOn: '2027-01-01',
          preview: {
            planName: 'Team',
            endsOn: '2027-01-01',
            defaultPlanName: 'Starter',
            locks: [
              { key: 'packs.client', label: 'Client shortlist page', to: 'off' },
              { key: 'evidence.checks', label: 'Evidence checks', to: 50 },
            ],
          },
        })}
      />,
    );
    expect(screen.getByText('Team ends on 1 January 2027. From that day the workspace reads Starter.')).toBeTruthy();
    expect(screen.getByText('Client shortlist page: off')).toBeTruthy();
    expect(screen.getByText('Evidence checks: 50')).toBeTruthy();
    expect(
      screen.getByText('Members, jobs, candidates, scores and ranking stay as they are. Nothing is deleted.'),
    ).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Reason' })).toBeTruthy();
    const found = await axe.run(baseElement, { rules: { 'color-contrast': { enabled: false } } });
    expect(found.violations.map((v) => v.id)).toEqual([]);
  });

  it('says when a number is no lower but what is above it will wait instead of being sold', () => {
    const lock = { key: 'evidence.checks', label: 'Evidence checks', to: 1000, waits: true as const };
    const preview = { planName: 'Team', endsOn: '2027-01-01', defaultPlanName: 'Starter', locks: [lock] };
    show(<EndSubscription {...ending({ preview })} />);
    expect(screen.getByText('Evidence checks: 1,000, and above it new ones wait instead of being sold')).toBeTruthy();
  });

  it('says when no default plan is marked, and that nothing locks', () => {
    const preview = { planName: 'Team', endsOn: '2027-01-01', defaultPlanName: null, locks: [] };
    show(<EndSubscription {...ending({ preview })} />);
    expect(
      screen.getByText(
        'Team ends on 1 January 2027. No default plan is marked, so every feature stays on with no limit.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Nothing locks on that day.')).toBeTruthy();
  });

  it('shows a refused day beside the day, named for assistive technology', () => {
    show(<EndSubscription {...ending({ endsOn: '2026-12-19', refusal: { error: 'ends_on_invalid' } })} />);
    const day = screen.getByLabelText('Ends on');
    expect(day.getAttribute('aria-invalid')).toBe('true');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Choose today or a later day.');
    expect(day.getAttribute('aria-describedby')?.split(' ')).toContain(alert.querySelector('p')?.id);
  });

  // The page refreshes once ended and the action goes: the confirmation must still be there to read.
  it('once ended, only the confirmation stays: no way to open the dialog again', () => {
    show(<EndSubscription {...ending({ ended: true, open: false, done: true })} />);
    expect(screen.getByRole('status').textContent).toContain('The subscription will end on the day you chose.');
    expect(screen.queryByRole('button', { name: 'End subscription' })).toBeNull();
  });

  it('a workspace with no subscription is offered the way to start one', () => {
    show(<AccountActions workspaceId="0190d4a2-0000-7000-8000-0000000000a1" subscription={null} trialEndsOn={null} />);
    expect(screen.getByRole('link', { name: 'Start a subscription' }).getAttribute('href')).toBe(
      '/ops/billing/new?workspace=0190d4a2-0000-7000-8000-0000000000a1',
    );
  });

  it('the account card says the day an ended subscription ends', () => {
    const subscription = {
      id: 'sub-1',
      planId: 'team',
      planName: 'Team',
      members: 10,
      period: 'monthly' as const,
      renewsOn: '2027-01-01',
      endsOn: '2027-01-01',
      pending: null,
      basedOn: 0,
    };
    show(
      <AccountActions
        workspaceId="0190d4a2-0000-7000-8000-0000000000a1"
        subscription={subscription}
        trialEndsOn={null}
      />,
    );
    expect(
      screen.getByText('The subscription ends on 1 January 2027. From that day the workspace reads the default plan.'),
    ).toBeTruthy();
    // No renewal is named for a subscription that ends.
    expect(screen.getByText('Team, 10 seats.')).toBeTruthy();
    expect(screen.queryByText(/Renews on/)).toBeNull();
  });
});

describe('Extend trial', () => {
  it('shows the old and new end day', () => {
    show(<ExtendTrial {...trial()} />);
    expect(screen.getByText('Extend the trial of Trial Agency (example) from 10 Dec to 24 Dec.')).toBeDefined();
  });

  it('says why more than 30 days in all is refused, and keeps Confirm disabled', () => {
    show(<ExtendTrial {...trial({ newEndsOn: null })} />);
    expect(screen.getByRole('alert').textContent).toBe(
      'A trial can be extended by 30 days in total. Start a subscription instead.',
    );
    expect((screen.getByRole('button', { name: 'Confirm' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
