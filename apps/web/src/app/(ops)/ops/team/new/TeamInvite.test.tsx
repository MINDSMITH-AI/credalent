// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TeamInviteClient } from './TeamInviteClient.tsx';

// AIV-P2-202: "Add people to your team" (A-TeamInvite.dc.html): the form, its preview and what sending answers. The
// server action is replaced; what it does is tests/integration/src/ops-team.test.ts. Synthetic people (personas.md).
afterEach(cleanup);
const invite = vi.hoisted(() => vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true, waiting: true })));
const copy = vi.hoisted(() => vi.fn(async (_link: string) => {}));
vi.mock('@/features/ops/services/team.ts', () => ({ inviteOperatorsAction: invite }));
vi.mock('@/features/ops/services/copyLink.ts', () => ({ copyLink: copy }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => vi.clearAllMocks());

const NOW = new Date('2026-12-26T06:00:00Z');
const show = (emails = true) =>
  render(
    <IntlProvider {...intl}>
      <TeamInviteClient onTeam={['rania.k@example.com']} now={NOW} emails={emails} />
    </IntlProvider>,
  );
const type = (text: string) => userEvent.type(screen.getByRole('textbox', { name: 'Work email' }), text);
const sections = () =>
  screen
    .getAllByRole('region')
    .filter((region) => region.getAttribute('aria-labelledby')?.startsWith('ops-role-can'))
    .map((region) => within(region).getByRole('heading').textContent);

describe('Scenario: Invite two people', () => {
  it('previews who gets which role, sends on confirm, and then says what happened', async () => {
    invite.mockResolvedValueOnce({
      ok: true,
      waiting: false,
      people: [
        { email: 'adam@example.com', link: null, sent: true },
        { email: 'priya@example.com', link: null, sent: true },
      ],
    });
    show();
    await type('Adam@example.com, priya@example.com');
    expect(screen.getByText('2 people as Sales')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Send 2 invitations' }));
    const dialog = screen.getByRole('dialog', { name: 'Invite 2 people as Sales?' });
    expect(
      within(within(dialog).getByRole('list', { name: 'Who is invited' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['adam@example.comSales', 'priya@example.comSales']);
    expect(dialog.textContent).toContain('Each gets one email with a link that works for 7 days.');
    // Nothing is sent until the preview is confirmed.
    expect(invite).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send 2 invitations' }));
    expect(invite).toHaveBeenCalledWith({
      emails: ['adam@example.com', 'priya@example.com'],
      role: 'sales',
      lastDay: null,
    });
    expect(screen.getByRole('status').textContent).toContain('2 invitations sent.');
    expect(screen.getByRole('link', { name: 'Back to the team' }).getAttribute('href')).toBe('/ops/team');
  });

  it('by keyboard: the role is chosen with the arrow keys, and Cancel in the preview sends nothing', async () => {
    show();
    await type('adam@example.com');
    screen.getByRole('radio', { name: /^Sales/ }).focus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect((screen.getByRole('radio', { name: /^Support/ }) as HTMLInputElement).checked).toBe(true);
    screen.getByRole('button', { name: 'Send invitation' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: 'Invite 1 person as Support?' })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Cancel');
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(invite).not.toHaveBeenCalled();
  });

  it('where no email is sent, each link is shown once to copy', async () => {
    const link = 'https://credalent.example/invite/team?token=c3lu';
    invite.mockResolvedValueOnce({
      ok: true,
      waiting: false,
      people: [{ email: 'adam@example.com', link, sent: true }],
    });
    show(false);
    await type('adam@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(screen.getByRole('dialog').textContent).toContain('No email is sent here.');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send invitation' }));
    const shown = screen.getByRole('textbox', { name: 'Invitation link for adam@example.com' }) as HTMLInputElement;
    expect(shown.value).toBe(link);
    await userEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(copy).toHaveBeenCalledWith(link);
  });
});

describe('Scenario: Bad input sends nothing (confirming twice)', () => {
  it('an address that already held an open invitation is said to have got nothing new, and is not counted as sent', async () => {
    invite.mockResolvedValueOnce({
      ok: true,
      waiting: false,
      people: [
        { email: 'adam@example.com', link: null, sent: false },
        { email: 'priya@example.com', link: null, sent: true },
      ],
    });
    show();
    await type('adam@example.com, priya@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send 2 invitations' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send 2 invitations' }));
    const status = screen.getByRole('status').textContent;
    expect(status).toContain('1 invitation sent.');
    expect(status).toContain('adam@example.com already has an open invitation. Nothing new was sent.');
  });
});

describe('Scenario: A new Owner needs a second person', () => {
  it('the button reads "Ask a second person to agree", an Owner has no last day, and nothing is sent yet', async () => {
    show();
    await type('sami@example.com');
    await userEvent.click(screen.getByRole('radio', { name: /^Owner/ }));
    expect(screen.getByText('A new owner needs two people.')).toBeTruthy();
    expect(screen.getByText('An owner has no last day.')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Until a day' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Ask a second person to agree' }));
    const dialog = screen.getByRole('dialog', { name: 'Ask a second person to agree to 1 new owner?' });
    expect(dialog.textContent).toContain('Nothing is sent until a second owner agrees.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask a second person to agree' }));
    expect(invite).toHaveBeenCalledWith({ emails: ['sami@example.com'], role: 'owner', lastDay: null });
    expect(screen.getByRole('status').textContent).toBe(
      'A second owner was asked to agree. Nothing is sent until they do.',
    );
  });
});

describe('Scenario: Access ends by itself', () => {
  it('"Until a day" asks for the last day and sends it; a day in the past is refused in the form', async () => {
    show();
    await type('adam@example.com');
    await userEvent.click(screen.getByRole('radio', { name: 'Until a day' }));
    const day = screen.getByLabelText('Last day');
    await userEvent.type(day, '2026-12-01');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(screen.getByText('Choose today or a later day.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.clear(day);
    await userEvent.type(day, '2027-01-31');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Their access stops by itself after 31 January 2027.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(invite).toHaveBeenCalledWith({ emails: ['adam@example.com'], role: 'sales', lastDay: '2027-01-31' });
  });
});

describe('Scenario: Bad input sends nothing', () => {
  it('names each problem next to the field, and opens no preview', async () => {
    show();
    await type('adam@, priya@example.com, priya@example.com, rania.k@example.com');
    await userEvent.click(screen.getByRole('button', { name: /^Send/ }));
    const field = screen.getByRole('textbox', { name: 'Work email' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const problems = document.getElementById(field.getAttribute('aria-describedby')?.split(' ').at(-1) ?? '');
    expect(problems?.textContent).toBe(
      'adam@ is not a whole email address.priya@example.com is written twice.rania.k@example.com is already on the team.',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(invite).not.toHaveBeenCalled();
  });

  it('a refusal by the server keeps the preview open and says nothing was sent', async () => {
    invite.mockResolvedValueOnce({ ok: false, error: 'on_team' });
    show();
    await type('adam@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send invitation' }));
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe(
      'Someone here is already on the team. Nothing was sent.',
    );
    // An open invitation on other terms is never replaced silently.
    invite.mockResolvedValueOnce({ ok: false, error: 'invited' });
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Send invitation' }));
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toBe(
      'Someone here already has an open invitation on other terms. Take it back first. Nothing was sent.',
    );
  });

  it('with nobody typed the button is off', () => {
    show();
    expect(screen.getByText('Nobody yet')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send invitation' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("the role's lists come from the permission map", () => {
  it('Sales has "can" and "Cannot" and nothing with a second person; Marketing-like roles show all three; no axe violation', async () => {
    const { container } = show();
    expect(sections()).toEqual(['Sales can', 'Cannot']);
    expect(screen.getByText('See workspaces and usage')).toBeTruthy();
    // No page checks it yet, so no role is said to be able to do it.
    expect(screen.queryByText('Set up a new workspace, start a trial')).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: /^Quality/ }));
    expect(sections()).toEqual(['Quality can', 'Only with a second person', 'Cannot']);
    expect(screen.getByText('Publish master data')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: /^Owner/ }));
    expect(sections()).toEqual(['Owner can', 'Only with a second person']);
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });
});
