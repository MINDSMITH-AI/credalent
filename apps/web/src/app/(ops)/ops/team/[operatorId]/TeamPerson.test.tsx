// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { personMay, type TeamPersonFacts } from '@/features/ops/domain/teamPerson.ts';
import { TeamPersonClient } from './TeamPersonClient.tsx';

// AIV-P2-203: one person in the team (A-TeamPerson.dc.html): the previews, the hand-over and its states. The server
// actions are replaced; what they do is tests/integration/src/ops-team.test.ts. Synthetic people (personas.md).
afterEach(cleanup);
const actions = vi.hoisted(() => ({
  role: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true, waiting: false })),
  pause: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true, waiting: false })),
  signOut: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true, waiting: false })),
  lastDay: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true, waiting: false })),
  remove: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true, waiting: false })),
}));
const push = vi.hoisted(() => vi.fn());
vi.mock('@/features/ops/services/team.ts', () => ({
  changeRoleAction: actions.role,
  pauseAction: actions.pause,
  signOutAction: actions.signOut,
  lastDayAction: actions.lastDay,
  removeAction: actions.remove,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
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

const ID = '0190d4a2-0000-7000-8000-000000000012';
const RANIA = '0190d4a2-0000-7000-8000-0000000000a5';
const TOM = '0190d4a2-0000-7000-8000-0000000000a6';
const PIA = { userId: 'pia', role: 'owner' as const };
const LINA = { userId: 'lina', role: 'admin' as const };
const rania = (over: Partial<TeamPersonFacts> = {}, actor: typeof PIA | typeof LINA = PIA): TeamPersonFacts => {
  const base = {
    id: ID,
    name: 'Rania K',
    email: 'rania.k@example.com',
    role: 'support' as const,
    paused: false,
    lastDay: null,
    configured: false,
    you: false,
    joinedAt: new Date('2026-11-03T08:00:00Z'),
    signedIn: true,
    waiting: { roles: [], remove: false },
    held: [],
    receivers: [
      { id: TOM, name: 'Tom B' },
      { id: 'pia', name: 'Pia Platform' },
    ],
    lately: [],
    userId: RANIA,
    now: new Date('2026-12-26T06:00:00Z'),
    emails: true,
    ...over,
  };
  return {
    ...base,
    may: over.may ?? personMay(actor, { ...base, userId: base.you ? actor.userId : base.userId }),
  };
};
const show = (person: TeamPersonFacts = rania()) =>
  render(
    <IntlProvider {...intl}>
      <TeamPersonClient person={person} />
    </IntlProvider>,
  );
const dialog = (name: string) => screen.getByRole('dialog', { name });
const holding = () => rania({ held: ['CR-2041', 'CR-2043'] });

describe('Scenario: Change a role', () => {
  it('Pia chooses Quality, reads "From Support to Quality." and confirms in the preview', async () => {
    show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Rania K');
    expect(screen.getByText('rania.k@example.com · joined 3 November 2026')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save the change' })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: /^Quality/ }));
    expect(screen.getByText('From Support to Quality.')).toBeTruthy();
    expect(screen.getByText('They are told at once.')).toBeTruthy();
    // The right-hand card follows the role picked.
    expect(screen.getByRole('heading', { name: 'Quality can' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Save the change' }));
    const preview = dialog('Change what Rania K can do?');
    expect(preview.textContent).toContain('From Support to Quality.');
    expect(actions.role).not.toHaveBeenCalled();
    await userEvent.click(within(preview).getByRole('button', { name: 'Save the change' }));
    expect(actions.role).toHaveBeenCalledWith({ operatorId: ID, role: 'quality' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Saved.');
  });

  it('making her an Owner only asks a second person, and says nothing changes until then', async () => {
    actions.role.mockResolvedValueOnce({ ok: true, waiting: true });
    show();
    await userEvent.click(screen.getByRole('radio', { name: /^Owner/ }));
    expect(screen.getByText('Nothing changes until a second owner agrees.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Ask a second person to agree' }));
    await userEvent.click(
      within(dialog('Change what Rania K can do?')).getByRole('button', { name: 'Ask a second person to agree' }),
    );
    expect(screen.getByRole('status').textContent).toBe(
      'A second owner was asked to agree. Nothing changes until they do.',
    );
  });

  it('where no email is sent, the note says to tell them', async () => {
    show(rania({ emails: false }));
    await userEvent.click(screen.getByRole('radio', { name: /^Quality/ }));
    expect(screen.getByText('No email is sent here: tell them yourself.')).toBeTruthy();
  });
});

describe('Scenario: What already waits for a second person is not offered again (AIV-P2-237)', () => {
  it('an asked role and an asked removal say so, with no button for the same ask', async () => {
    show(rania({ waiting: { roles: ['owner'], remove: true } }));
    expect(screen.getByText('A change to Owner is waiting for a second person.')).toBeTruthy();
    // Each note leads to where the request can be taken back.
    expect(screen.getByRole('link', { name: 'Removal is waiting for a second person.' }).getAttribute('href')).toBe(
      '/ops',
    );
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: /^Owner/ }));
    expect(screen.queryByRole('button', { name: 'Ask a second person to agree' })).toBeNull();
    // Another role is another change.
    await userEvent.click(screen.getByRole('radio', { name: /^Quality/ }));
    expect(screen.getByRole('button', { name: 'Save the change' })).toBeTruthy();
  });
});

const page = (person: TeamPersonFacts) => (
  <IntlProvider {...intl}>
    <TeamPersonClient person={person} />
  </IntlProvider>
);

describe('Scenario: The focus follows a confirmed ask (AIV-P2-237)', () => {
  it('moves to the waiting note when the removal button gives way to it', async () => {
    actions.remove.mockResolvedValueOnce({ ok: true, waiting: true });
    const owner = rania({ role: 'owner' });
    const { rerender } = render(page(owner));
    await userEvent.click(screen.getByRole('button', { name: /Remove/ }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Ask a second person to agree' }),
    );
    // The action makes the page fresh, and the request now shows.
    rerender(page({ ...owner, waiting: { roles: [], remove: true } }));
    expect(document.activeElement?.textContent).toBe('Removal is waiting for a second person.');
  });
});

describe('Scenario: Pause and sign out', () => {
  it('"Pause access" and "Sign out everywhere" each ask first, by keyboard, and send the person’s row id only', async () => {
    show();
    expect(screen.getByText('Active')).toBeTruthy();
    screen.getByRole('button', { name: 'Pause access' }).focus();
    await userEvent.keyboard('{Enter}');
    const pause = dialog('Pause access for Rania K?');
    expect(pause.textContent).toContain('They are refused at once.');
    expect(document.activeElement?.textContent).toBe('Cancel');
    within(pause).getByRole('button', { name: 'Pause access' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(actions.pause).toHaveBeenCalledWith({ operatorId: ID, paused: true });
    await userEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }));
    await userEvent.click(
      within(dialog('Sign Rania K out everywhere?')).getByRole('button', { name: 'Sign out everywhere' }),
    );
    expect(actions.signOut).toHaveBeenCalledWith({ operatorId: ID });
    expect(screen.getByRole('status').textContent).toBe('Rania K is signed out everywhere.');
  });

  it('a sign-out that ended the sessions but could not be recorded says exactly that, never "Nothing changed"', async () => {
    actions.signOut.mockResolvedValueOnce({ ok: false, error: 'signed_out_unrecorded' });
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Sign out everywhere' }));
    const preview = dialog('Sign Rania K out everywhere?');
    await userEvent.click(within(preview).getByRole('button', { name: 'Sign out everywhere' }));
    const said = within(preview).getByRole('alert').textContent;
    expect(said).toContain('They were signed out everywhere, but the record of it could not be written.');
    expect(said).not.toContain('Nothing changed');
  });

  it('a paused person reads "Paused" and is offered "Resume access"', async () => {
    show(rania({ paused: true }));
    expect(screen.getByText('Paused')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Resume access' }));
    await userEvent.click(within(dialog('Resume access for Rania K?')).getByRole('button', { name: 'Resume access' }));
    expect(actions.pause).toHaveBeenCalledWith({ operatorId: ID, paused: false });
  });

  it('someone who never signed in has no session to end; a passed last day reads "Access ended"', () => {
    show(rania({ signedIn: false, userId: null, lastDay: '2026-12-20' }));
    expect(screen.getByText('They have not signed in yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign out everywhere' })).toBeNull();
    expect(screen.getByText('Access ended')).toBeTruthy();
    expect(screen.getByText(/last day 20 December 2026/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'See all in the audit log' })).toBeNull();
  });
});

// S4: a last day is one field of the same audited change; an Owner has none.
describe('"For how long?" on a person', () => {
  it('sets a last day through the preview, and refuses a day gone by in the form', async () => {
    show();
    const save = screen.getByRole('button', { name: 'Save the last day' }) as HTMLButtonElement;
    // Nothing chosen differs from what is stored.
    expect(save.disabled).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: 'Until a day' }));
    await userEvent.type(screen.getByLabelText('Last day'), '2026-12-01');
    expect(save.disabled).toBe(true);
    await userEvent.clear(screen.getByLabelText('Last day'));
    await userEvent.type(screen.getByLabelText('Last day'), '2027-01-31');
    await userEvent.click(save);
    const preview = dialog('Change how long Rania K has access?');
    expect(preview.textContent).toContain('Their access stops by itself after 31 January 2027.');
    await userEvent.click(within(preview).getByRole('button', { name: 'Save the last day' }));
    expect(actions.lastDay).toHaveBeenCalledWith({ operatorId: ID, lastDay: '2027-01-31' });
  });

  it('someone with a last day is not offered Owner and is told to clear it first; "No end date" clears it', async () => {
    show(rania({ lastDay: '2027-01-31' }));
    expect((screen.getByRole('radio', { name: /^Owner/ }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/An owner has no last day\. To make them an owner/)).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'No end date' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the last day' }));
    const preview = dialog('Change how long Rania K has access?');
    expect(preview.textContent).toContain('No end date: their access does not stop by itself.');
    await userEvent.click(within(preview).getByRole('button', { name: 'Save the last day' }));
    expect(actions.lastDay).toHaveBeenCalledWith({ operatorId: ID, lastDay: null });
  });

  it('the server’s refusal for an Owner with a last day is said in words; an Owner is offered no last day', async () => {
    actions.role.mockResolvedValueOnce({ ok: false, error: 'last_day' });
    show();
    await userEvent.click(screen.getByRole('radio', { name: /^Quality/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the change' }));
    const preview = dialog('Change what Rania K can do?');
    await userEvent.click(within(preview).getByRole('button', { name: 'Save the change' }));
    expect(within(preview).getByRole('alert').textContent).toBe(
      'An owner has no last day. Clear their last day first. Nothing changed.',
    );
    cleanup();
    show(rania({ role: 'owner', name: 'Sami D' }));
    expect(screen.queryByRole('button', { name: 'Save the last day' })).toBeNull();
  });
});

describe('Scenario Outline: Refused on the server (the page offers only what the rules allow)', () => {
  it('Lina H, an Admin, on an Owner: no role to pick, no pause, sign-out or removal, and a line saying why', () => {
    show(rania({ role: 'owner', name: 'Sami D' }, LINA));
    expect(screen.getByText('Only an owner can change an owner.')).toBeTruthy();
    for (const name of ['Pause access', 'Sign out everywhere', 'Remove from team'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(
      screen
        .getAllByRole('radio')
        .filter((radio) => !(radio as HTMLInputElement).disabled && !(radio as HTMLInputElement).checked),
    ).toEqual([]);
  });

  it('her own page: "(you)", nothing to change, and she may still sign herself out', () => {
    show(rania({ you: true, role: 'admin', name: 'Lina H' }, LINA));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Lina H (you)');
    expect(screen.getByText('This is you. Nobody changes, pauses or removes themselves.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove from team' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out everywhere' })).toBeTruthy();
  });

  it('an Owner named in configuration cannot be changed here', () => {
    show(rania({ role: 'owner', configured: true, name: 'Theo Platform' }));
    expect(screen.getByText('An owner named in configuration cannot be changed here.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove from team' })).toBeNull();
  });
});

describe('Scenario: Removing an Owner needs two people and leaves two', () => {
  it('the button asks a second person; a refusal for two Owners keeps the preview open and says nothing changed', async () => {
    actions.remove.mockResolvedValueOnce({ ok: false, error: 'two_owners' });
    show(rania({ role: 'owner', name: 'Sami D' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove from team' }));
    const preview = dialog('Remove Sami D from the team?');
    expect(preview.textContent).toContain('Nothing changes until a second owner agrees.');
    await userEvent.click(within(preview).getByRole('button', { name: 'Ask a second person to agree' }));
    expect(within(preview).getByRole('alert').textContent).toBe('There must always be two owners. Nothing changed.');
    expect(push).not.toHaveBeenCalled();
  });
});

describe('Scenario: Hand over, then remove', () => {
  it('Pia gives both open requests to Tom B and confirms "Hand over and remove"', async () => {
    show(holding());
    await userEvent.click(screen.getByRole('button', { name: 'Remove from team' }));
    const preview = dialog('Remove Rania K from the team?');
    expect(preview.textContent).toContain('CR-2041, CR-2043');
    expect(preview.textContent).toContain('The shared saved answers need no hand-over.');
    expect(preview.textContent).toContain('What they did stays in the history with their name.');
    const confirm = within(preview).getByRole('button', { name: 'Hand over and remove' }) as HTMLButtonElement;
    // Nobody chosen yet: the removal cannot be confirmed.
    expect(confirm.disabled).toBe(true);
    await userEvent.click(within(preview).getByRole('combobox', { name: 'Give 2 open requests to' }));
    await userEvent.click(screen.getByRole('option', { name: 'Tom B' }));
    expect(confirm.disabled).toBe(false);
    await userEvent.click(confirm);
    expect(actions.remove).toHaveBeenCalledWith({ operatorId: ID, toUserId: TOM });
    expect(push).toHaveBeenCalledWith('/ops/team');
  });

  it('if Tom is removed meanwhile, nothing changes and Pia is told to choose again', async () => {
    actions.remove.mockResolvedValueOnce({ ok: false, error: 'receiver_gone' });
    show(holding());
    await userEvent.click(screen.getByRole('button', { name: 'Remove from team' }));
    const preview = dialog('Remove Rania K from the team?');
    await userEvent.click(within(preview).getByRole('combobox', { name: 'Give 2 open requests to' }));
    await userEvent.click(screen.getByRole('option', { name: 'Tom B' }));
    await userEvent.click(within(preview).getByRole('button', { name: 'Hand over and remove' }));
    expect(within(preview).getByRole('alert').textContent).toBe(
      'The person you chose can no longer take the work. Nothing changed. Choose again.',
    );
    expect(push).not.toHaveBeenCalled();
  });

  it('with no open work, removal is direct: "Keep" cancels, "Remove from team" confirms with nobody named', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Remove from team' }));
    const preview = dialog('Remove Rania K from the team?');
    expect(preview.textContent).toContain('They hold no open requests, so there is nothing to hand over.');
    await userEvent.click(within(preview).getByRole('button', { name: 'Keep' }));
    expect(actions.remove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Remove from team' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove from team' }));
    expect(actions.remove).toHaveBeenCalledWith({ operatorId: ID, toUserId: null });
  });

  it('with open work and nobody else answering support, it says to add someone first', async () => {
    show(rania({ held: ['CR-2041'], receivers: [] }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove from team' }));
    const preview = dialog('Remove Rania K from the team?');
    expect(within(preview).getByRole('alert').textContent).toBe(
      'They hold 1 open request and nobody else answers support now. Add someone who does first.',
    );
    expect((within(preview).getByRole('button', { name: 'Hand over and remove' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});

describe('"Lately"', () => {
  it('Scenario: Nothing yet: a person with no audit entries reads "Nothing yet."', () => {
    show();
    expect(
      within(screen.getByRole('heading', { name: 'Lately' }).closest('div') as HTMLElement).getByText('Nothing yet.'),
    ).toBeTruthy();
  });

  it('lists what they did and when, with the way to the whole log by their opaque id; no axe violation', async () => {
    const { container } = show(
      rania({
        lately: [
          { id: 'e2', action: 'support.team_replied', at: new Date('2026-12-26T05:12:00Z') },
          { id: 'e1', action: 'support.request_assigned', at: new Date('2026-12-25T15:00:00Z') },
        ],
      }),
    );
    expect(screen.getByText('Support request answered').closest('li')?.textContent).toBe(
      'Support request answeredToday 09:12 Gulf time',
    );
    expect(screen.getByText('Support request passed to a person').closest('li')?.textContent).toContain(
      'Yesterday 19:00 Gulf time',
    );
    const all = screen.getByRole('link', { name: 'See all in the audit log' }).getAttribute('href');
    expect(all).toBe(`/ops/audit?actor=${RANIA}`);
    expect(all).not.toContain('@');
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });
});
