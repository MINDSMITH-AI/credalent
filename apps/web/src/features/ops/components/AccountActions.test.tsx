// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { planChangeSchema, type ChangePlanView, type ExtendTrialView } from '../domain/account.ts';
import { ChangePlan } from './ChangePlan.tsx';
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

  it('says how many seats are in use when too few are asked for', () => {
    show(<ChangePlan {...plan({ refusal: { error: 'seats_in_use', seats: 5 } })} />);
    expect(screen.getByRole('alert').textContent).toBe(
      '5 seats are used by members and open invitations. Choose at least 5, or the workspace admin removes members or revokes invitations first.',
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
