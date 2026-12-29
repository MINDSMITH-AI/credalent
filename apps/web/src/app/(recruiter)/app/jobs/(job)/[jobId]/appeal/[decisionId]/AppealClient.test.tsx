// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppealPage, SendAppealResult } from '@/features/listing-appeal/domain/appeal.ts';
import { AppealClient } from './AppealClient.tsx';

// AIV-P5-062 (#1372): the owner's appeal page with its real controller. Synthetic: Sample Logistics LLC's listing.
const send = vi.fn(async (_input: unknown): Promise<SendAppealResult> => ({ ok: true }));
const refresh = vi.fn();
vi.mock('@/features/listing-appeal/services/sendAppeal.ts', () => ({ sendAppeal: (input: unknown) => send(input) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const page: AppealPage = {
  jobId: '0190d4a2-0000-7000-8000-0000000005b1',
  decisionId: '0190d4a2-0000-7000-8000-0000000005f1',
  decision: 'removed',
  decidedOn: '18 Nov 2026',
  reason: 'States an age limit of 30',
  until: '18 Dec 2026',
  passed: false,
  appeal: null,
};
const show = (over: Partial<AppealPage> = {}) =>
  render(
    <IntlProvider {...intl}>
      <AppealClient page={{ ...page, ...over }} />
    </IntlProvider>,
  );
const field = () => screen.getByRole('textbox', { name: 'Why should this decision change? (required)' });

describe('Scenario: The owner appeals a decision', () => {
  it('shows the decision and its reason, and sends the explanation', async () => {
    const { container } = show();
    expect(screen.getByText('States an age limit of 30')).toBeTruthy();
    expect((await axe.run(container)).violations).toEqual([]);
    await userEvent.type(field(), 'The age limit was removed on 20 Nov');
    await userEvent.click(screen.getByRole('button', { name: 'Send appeal' }));
    expect(send).toHaveBeenCalledWith({
      jobId: page.jobId,
      decisionId: page.decisionId,
      explanation: 'The age limit was removed on 20 Nov',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('a blank explanation is not sent, and the field is focused with what to write', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Send appeal' }));
    expect(document.activeElement).toBe(field());
    expect(screen.getByText('Write why the decision should change.')).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['already_appealed', 'This decision has already been appealed.'],
    ['appeal_window', 'The time to appeal this decision has passed.'],
    ['failed', 'Your appeal was not sent. Try again.'],
  ] as const)('%s says so and keeps what was typed', async (error, message) => {
    send.mockResolvedValueOnce({ ok: false, error });
    show();
    await userEvent.type(field(), 'Fixed');
    await userEvent.click(screen.getByRole('button', { name: 'Send appeal' }));
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect((field() as HTMLTextAreaElement).value).toBe('Fixed');
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('Scenario: An appeal that is not accepted', () => {
  it('after 30 days there is no form, only that the time has passed', () => {
    show({ passed: true });
    expect(screen.getByText('The time to appeal this decision has passed.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('an appeal that was sent shows its explanation, then its outcome and reason, and no form', () => {
    const appeal = { sentOn: '21 Nov 2026', explanation: 'Fixed', outcome: null, outcomeReason: null };
    show({ appeal });
    expect(screen.getByText(/^Waiting for a person at Credalent/)).toBeTruthy();
    cleanup();
    show({ appeal: { ...appeal, outcome: 'kept', outcomeReason: 'Still there' } });
    expect(screen.getByText('The decision stays')).toBeTruthy();
    expect(screen.getByText('Still there')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});
