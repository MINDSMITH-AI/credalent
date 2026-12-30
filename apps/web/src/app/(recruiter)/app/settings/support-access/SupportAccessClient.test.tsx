// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AccessRequestView } from '@/features/settings/domain/supportAccess.ts';
import { approveSupportAccess } from '@/features/settings/services/supportAccess.ts';
import { SupportAccessClient } from './SupportAccessClient.tsx';

// AIV-P5-060: the admin's card, on Settings and on the support request. Synthetic cast: Omar Agency answers.
vi.mock('@/features/settings/services/supportAccess.ts', () => ({
  approveSupportAccess: vi.fn(async () => ({})),
  refuseSupportAccess: vi.fn(async () => ({})),
  endSupportAccess: vi.fn(async () => ({})),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const request: AccessRequestView = {
  id: 'a',
  status: 'requested',
  who: 'Pia P',
  reason: 'Ticket 4418: email not delivered',
  requestedAt: new Date('2026-11-21T05:12:00Z'),
  until: new Date('2026-11-22T05:12:00Z'),
  hours: 24,
  operatorSelf: false,
  workspace: 'Gulf Talent Partners',
};

const show = (value: AccessRequestView = request) =>
  render(
    <IntlProvider {...intl}>
      <SupportAccessClient request={value} />
    </IntlProvider>,
  );
const violations = async () =>
  (await axe.run(document.body, { rules: { region: { enabled: false } } })).violations.map((v) => v.id);

describe('the admin approves after a preview', () => {
  it('"Refuse" comes before "Approve for 24 hours", on screen and for Tab (AIV-P2-248)', async () => {
    const user = userEvent.setup();
    show();
    const [refuse, approve] = screen.getAllByRole('button');
    expect([refuse?.textContent, approve?.textContent]).toEqual(['Refuse', 'Approve for 24 hours']);
    refuse?.focus();
    await user.tab();
    expect(document.activeElement).toBe(approve);
  });

  it('shows the reason, previews the end time and what support can open, and sends only on confirm', async () => {
    const user = userEvent.setup();
    show();
    // The page was loaded earlier: the end is worked out when the preview opens.
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-11-21T05:20:00Z').getTime());
    expect(screen.getByRole('heading').textContent).toBe(
      'Pia P from Credalent support asks to look at your workspace for 24 hours',
    );
    expect(screen.getByText('Their reason: Ticket 4418: email not delivered')).toBeTruthy();
    expect(await violations()).toEqual([]);
    screen.getByRole('button', { name: 'Approve for 24 hours' }).focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Approve for 24 hours?' });
    expect(dialog.textContent).toContain(
      'Credalent support gets read-only access to the setup of Gulf Talent Partners until 22 November 2026 09:20 Gulf time: settings, members and open invitations, jobs and the status of their scoring guides, integrations, which emails were delivered, and the error reference of your request. It will never show candidates, CVs or scores.',
    );
    expect(approveSupportAccess).not.toHaveBeenCalled();
    expect(await violations()).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Approve' }));
    expect(approveSupportAccess).toHaveBeenCalledWith({ id: 'a' });
  });

  it('a refused send keeps the preview and says nothing changed', async () => {
    const user = userEvent.setup();
    vi.mocked(approveSupportAccess).mockResolvedValueOnce({ error: 'not_open' });
    show();
    await user.click(screen.getByRole('button', { name: 'Approve for 24 hours' }));
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('That did not work. Nothing changed.')).toBeTruthy();
  });
});

describe('an admin who is also on Credalent’s team', () => {
  it('is told another admin must answer, with nothing to press', () => {
    show({ ...request, operatorSelf: true });
    expect(screen.getByText(/another admin of this workspace must answer/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('after the answer', () => {
  it('while allowed: the end time and "End access now"', () => {
    show({ ...request, status: 'approved' });
    expect(screen.getByText(/Pia P may look until /)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'End access now' })).toBeTruthy();
  });

  it.each([
    ['refused', 'The last request was refused.'],
    ['ended', 'The last access has ended.'],
    ['lapsed', 'The last request had no answer in 24 hours and lapsed.'],
  ] as const)('%s: says so, with nothing to press', (status, text) => {
    show({ ...request, status });
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
