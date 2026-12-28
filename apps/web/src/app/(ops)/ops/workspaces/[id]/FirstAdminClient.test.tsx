// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FirstAdminResult } from '@/features/ops/domain/firstAdmin.ts';
import { FirstAdminClient } from './FirstAdminClient.tsx';

// AIV-P5-084: "Send again" and "Change address" on a workspace nobody has joined. Synthetic cast only.
const resend = vi.fn<(input: unknown) => Promise<FirstAdminResult>>();
const change = vi.fn<(input: unknown) => Promise<FirstAdminResult>>();
vi.mock('@/features/ops/services/firstAdmin.ts', () => ({
  resendFirstAdminAction: (input: unknown) => resend(input),
  changeFirstAdminAction: (input: unknown) => change(input),
}));

const WORKSPACE = '0190d4a2-0000-7000-8000-00000000c001';
const invitation = {
  id: '0190d4a2-0000-7000-8000-00000000b001',
  email: 'omar.agnecy@example.com',
  expiresAt: new Date('2026-12-08T09:00:00.000Z'),
  expired: false,
};

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  resend.mockResolvedValue({ ok: true, link: null });
  change.mockResolvedValue({ ok: true, link: null });
});

const show = (shown: typeof invitation | null = invitation) => {
  const page = (now: typeof invitation | null) => (
    <IntlProvider {...intl}>
      <FirstAdminClient workspaceId={WORKSPACE} invitation={now} />
    </IntlProvider>
  );
  const view = render(page(shown));
  return { ...view, refresh: (now: typeof invitation | null) => view.rerender(page(now)) };
};
const button = (name: string) => screen.getByRole('button', { name });
const inDialog = () => within(screen.getByRole('dialog'));

describe('the first admin’s invitation', () => {
  it('says the address and when its link ends, or that it has ended', async () => {
    const view = show();
    expect(screen.getByText(invitation.email)).toBeTruthy();
    expect(screen.getByText('Link ends 8 December 2026 (Gulf time)')).toBeTruthy();
    view.refresh({ ...invitation, expired: true });
    expect(screen.getByText('Link ended 8 December 2026 (Gulf time)')).toBeTruthy();
    expect((await axe.run(view.container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
  });

  // SAFETY: mutation check: "Send again" sent on the first press, without the card -> this test failed
  it('Scenario: Send again: previewed, and two presses send one', async () => {
    show();
    await userEvent.click(button('Send again'));
    expect(inDialog().getByText(`A new link goes to ${invitation.email}. The old link stops working.`)).toBeTruthy();
    expect(resend).not.toHaveBeenCalled();
    await userEvent.dblClick(inDialog().getByRole('button', { name: 'Send new link' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(resend).toHaveBeenCalledExactlyOnceWith({
      workspaceId: WORKSPACE,
      invitationId: invitation.id,
      seen: '2026-12-08T09:00:00.000Z',
    });
    expect(screen.getByRole('status').textContent).toContain('A new invitation is on its way.');
  });

  it('Scenario: Change a mistyped address: checked, then previewed with both addresses, then sent', async () => {
    show();
    await userEvent.click(button('Change address'));
    await userEvent.type(inDialog().getByLabelText('New email address'), 'omar.agency');
    await userEvent.click(inDialog().getByRole('button', { name: 'Preview' }));
    expect(inDialog().getByRole('alert').textContent).toBe('Enter an email address.');
    await userEvent.type(inDialog().getByLabelText('New email address'), '@example.com');
    await userEvent.click(inDialog().getByRole('button', { name: 'Preview' }));
    expect(
      inDialog().getByText(
        `The invitation to ${invitation.email} is withdrawn and its link stops working. A new one goes to omar.agency@example.com.`,
      ),
    ).toBeTruthy();
    expect(change).not.toHaveBeenCalled();
    await userEvent.click(inDialog().getByRole('button', { name: 'Change address' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(change).toHaveBeenCalledExactlyOnceWith({
      workspaceId: WORKSPACE,
      invitationId: invitation.id,
      email: 'omar.agency@example.com',
    });
  });

  it('where sending is off, shows the link once: the next press clears it', async () => {
    resend.mockResolvedValue({ ok: true, link: 'https://app.credalent.example/invite?token=synthetic' });
    // `setup` gives jsdom a clipboard.
    const user = userEvent.setup();
    show();
    await userEvent.click(button('Send again'));
    await userEvent.click(inDialog().getByRole('button', { name: 'Send new link' }));
    const link = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Invitation link' });
    expect(link.value).toBe('https://app.credalent.example/invite?token=synthetic');
    await user.click(button('Copy link'));
    expect(await navigator.clipboard.readText()).toBe(link.value);
    await userEvent.click(button('Send again'));
    await userEvent.click(inDialog().getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox', { name: 'Invitation link' })).toBeNull();
  });

  it('Scenario: Someone has joined: says so, and offers neither action', async () => {
    resend.mockResolvedValue({ ok: false, error: 'joined' });
    const view = show();
    await userEvent.click(button('Send again'));
    await userEvent.click(inDialog().getByRole('button', { name: 'Send new link' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    view.refresh(null);
    expect(screen.getByRole('alert').textContent).toBe(
      'Someone has joined this workspace, so its team manages invitations now. Nothing changed.',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });
});
