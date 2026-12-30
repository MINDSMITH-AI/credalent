// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnswerJoinInput, JoinFacts, JoinResult, JoinRow } from '@/features/members/domain/join.ts';
import type { Places } from '@/features/members/domain/members.ts';
import { useJoinController } from '@/features/members/hooks/useJoinController.ts';
import { JoinCard, JoinWaiting } from '@/features/members/components/JoinCard.tsx';

// AIV-P2-218: "Let colleagues join by themselves" on Team. The server actions are replaced: what they do is
// tests/integration/src/ask-to-join.test.ts. Synthetic cast only (personas.md).
afterEach(cleanup);
const server = vi.hoisted(() => ({
  switchJoin: vi.fn(async (_input: { on: boolean }): Promise<unknown> => ({ ok: true })),
  answerJoin: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
}));
vi.mock('@/features/members/services/joinRequests.ts', () => server);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  vi.clearAllMocks();
  server.switchJoin.mockResolvedValue({ ok: true });
  server.answerJoin.mockResolvedValue({ ok: true });
});

const row = (name: string, id = name): JoinRow => ({
  id,
  name,
  email: `${name.toLowerCase().replaceAll(' ', '.')}@example.com`,
  label: name,
  asked: { at: new Date('2026-12-27T05:05:00Z'), day: 'today' },
  before: false,
});
const facts = (over: Partial<JoinFacts> = {}): JoinFacts => ({
  on: true,
  domain: 'example.com',
  requests: [],
  jobs: [{ value: 'qa', label: 'QA Automation Engineer' }],
  clients: null,
  ...over,
});
function Harness({ data, places }: { data: JoinFacts; places: Places | null }) {
  const view = useJoinController(data, places);
  return (
    <>
      <JoinWaiting facts={data} />
      <JoinCard view={view} />
    </>
  );
}
const page = (data: JoinFacts, places: Places | null = null) => (
  <IntlProvider {...intl}>
    <Harness data={data} places={places} />
  </IntlProvider>
);
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const answered = () => server.answerJoin.mock.calls.map(([input]) => input as AnswerJoinInput);
const refuse = (result: JoinResult) => server.answerJoin.mockResolvedValue(result);

describe('turning it on and off', () => {
  it('off: says whose emails may ask, from the admin’s own domain, and "Turn on" sends only that', async () => {
    const { rerender } = render(page(facts({ on: false })));
    expect(screen.getByText('Anyone with an @example.com email can ask, and you say yes or no.')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    await press('Turn on');
    expect(server.switchJoin.mock.calls).toEqual([[{ on: true }]]);
    rerender(page(facts()));
    expect(screen.getByRole('status').textContent).toBe('Colleagues can now ask to join.');
    expect(
      screen.getByText(
        'On. Anyone with an @example.com email can ask to join, and you say yes or no. Nobody is waiting for an answer.',
      ),
    ).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Let colleagues join by themselves');
  });

  it('an admin with a public email address is told why, and offered nothing', () => {
    render(page(facts({ on: false, domain: null })));
    expect(
      screen.getByText('This needs a company email address. You are signed in with one from a public email provider.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('"Turn off" says the requests waiting end, and only its confirm sends it, by keyboard', async () => {
    render(page(facts({ requests: [row('Hana Saleh'), row('Omar Haddad')] })));
    screen.getByRole('button', { name: 'Turn off' }).focus();
    await userEvent.keyboard('{Enter}');
    const card = screen.getByRole('dialog', { name: 'Stop letting colleagues ask?' });
    expect(card.textContent).toContain(
      'People with an @example.com email can no longer ask to join. The 2 requests waiting end.',
    );
    await userEvent.keyboard('{Escape}');
    expect(server.switchJoin).not.toHaveBeenCalled();
    await press('Turn off');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Turn off' }));
    expect(server.switchJoin.mock.calls).toEqual([[{ on: false }]]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a refused or lost change says nothing was changed, and the button is ready again', async () => {
    server.switchJoin.mockRejectedValueOnce(new Error('offline'));
    render(page(facts({ on: false })));
    await press('Turn on');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'That did not go through. Nothing was changed. Try again.',
    );
    await press('Turn on');
    expect(server.switchJoin).toHaveBeenCalledTimes(2);
  });
});

describe('the requests', () => {
  it('a row names the person, their email and when they asked, with "Yes" and "No"; no axe violation', async () => {
    const { container } = render(page(facts({ requests: [row('Hana Saleh')] })));
    expect(screen.getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
      'Hana Saleh',
      'hana.saleh@example.com',
      'Today 09:05 Gulf time',
      'NoYes',
    ]);
    expect(screen.queryByText(/Nobody is waiting/)).toBeNull();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('"No" comes before "Yes, add", on screen and for Tab (AIV-P2-248)', async () => {
    render(page(facts({ requests: [row('Hana Saleh')] })));
    const [no, yes] = within(screen.getByRole('table'))
      .getAllByRole('button')
      .filter((button) => /^(Yes|No)$/.test(button.textContent));
    expect([no?.textContent, yes?.textContent]).toEqual(['No', 'Yes']);
    no?.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(yes);
  });

  // The admin's choice is an informed one: a removed person is said to be one, in words with an icon, before the yes.
  it('someone removed before is marked in their row and in the preview; anyone else is not', async () => {
    render(page(facts({ requests: [{ ...row('Karim M', 'r1'), before: true }, row('Hana Saleh', 'r2')] })));
    const [karim, hana] = screen.getAllByRole('row').slice(1) as [HTMLElement, HTMLElement];
    expect(within(karim).getByText('Was on the team before').parentElement?.querySelector('svg')).toBeTruthy();
    expect(within(hana).queryByText('Was on the team before')).toBeNull();
    await press('Yes, add Karim M');
    expect(screen.getByRole('dialog').textContent).toContain(
      'Was on the team before They were removed from this workspace. “Yes” lets them back in.',
    );
    await userEvent.keyboard('{Escape}');
    await press('Yes, add Hana Saleh');
    expect(screen.getByRole('dialog').textContent).not.toContain('Was on the team before');
  });

  it('a line above the list says how many wait and leads to the card; with nobody waiting there is none', () => {
    const { rerender } = render(page(facts({ requests: [row('Hana Saleh'), row('Omar Haddad')] })));
    expect(screen.getByText(/2 people are asking to join\./)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Answer below' });
    expect(document.querySelector(link.getAttribute('href') ?? '')?.textContent).toBe(
      'Let colleagues join by themselves',
    );
    rerender(page(facts()));
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('off: no request is shown', () => {
    render(page(facts({ on: false, requests: [row('Hana Saleh')] })));
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('more than 10 are pages of 10', async () => {
    render(page(facts({ requests: Array.from({ length: 12 }, (_, i) => row(`Person ${i + 1}`)) })));
    expect(screen.getAllByRole('row')).toHaveLength(11);
    await press('Next page');
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.getByText('11–12 of 12')).toBeTruthy();
  });

  // AGENTS.md 1.5: nobody is added until the person confirms.
  it('"Yes" opens the preview with the role; only its confirm adds them, and the line says so', async () => {
    const { rerender } = render(page(facts({ requests: [row('Hana Saleh', 'r1')] }), { used: 4, limit: 10 }));
    await press('Yes, add Hana Saleh');
    const card = screen.getByRole('dialog', { name: 'Add Hana Saleh to the team?' });
    // Never the owner.
    expect(within(card).getAllByRole('radio')).toHaveLength(4);
    expect(within(card).queryByRole('radio', { name: /^Owner/ })).toBeNull();
    expect(card.textContent).toContain('5 of 10 places after this.');
    expect(answered()).toEqual([]);
    await userEvent.click(within(card).getByRole('radio', { name: /^Workspace admin/ }));
    await press('Yes, add them');
    expect(answered()).toEqual([{ answer: 'yes', requestId: 'r1', role: 'admin', jobIds: [], clientIds: [] }]);
    rerender(page(facts()));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('status').textContent).toBe('Hana Saleh is in the team.');
    // The row is gone, so the keyboard goes on from the card.
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Let colleagues join by themselves'));
  });

  it('an interviewer needs a job: refused until one is ticked, and no place is used', async () => {
    render(page(facts({ requests: [row('Hana Saleh', 'r1')] }), { used: 10, limit: 10 }));
    await press('Yes, add Hana Saleh');
    const card = screen.getByRole('dialog');
    // A recruiter at the limit: the confirm is off and says why.
    expect(card.textContent).toContain('Not enough places.');
    expect((screen.getByRole('button', { name: 'Yes, add them' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(within(card).getByRole('radio', { name: /^Interviewer/ }));
    expect(card.textContent).toContain('Free, no place used.');
    await press('Yes, add them');
    expect((await within(card).findByRole('alert')).textContent).toBe('Choose the jobs this person works on.');
    expect(answered()).toEqual([]);
    await userEvent.click(within(card).getByRole('checkbox', { name: 'QA Automation Engineer' }));
    await press('Yes, add them');
    expect(answered()).toEqual([
      { answer: 'yes', requestId: 'r1', role: 'interviewer', jobIds: ['qa'], clientIds: [] },
    ]);
  });

  it.each<[string, JoinResult]>([
    ['This request is no longer waiting for an answer. Nothing was changed.', { ok: false, error: 'gone' }],
    [
      'All your plan’s places are used. Nothing was changed. Remove someone, or ask Credalent for more.',
      { ok: false, error: 'quota_reached', feature: 'core.members' },
    ],
  ])('a refused yes keeps the preview open and says: %s', async (said, result) => {
    refuse(result);
    render(page(facts({ requests: [row('Hana Saleh')] })));
    await press('Yes, add Hana Saleh');
    await press('Yes, add them');
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toBe(said);
  });

  it('"No" answers at once and adds nobody; a second press while it is sent is ignored', async () => {
    const sent = Promise.withResolvers<unknown>();
    server.answerJoin.mockReturnValueOnce(sent.promise);
    render(page(facts({ requests: [row('Omar Haddad', 'r2')] })));
    const no = screen.getByRole('button', { name: 'No, do not add Omar Haddad' });
    await userEvent.dblClick(no);
    expect(answered()).toEqual([{ answer: 'no', requestId: 'r2' }]);
    sent.resolve({ ok: true });
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('You said no to Omar Haddad. They were not added.'),
    );
  });

  // WCAG 2.5.3: the browser suite's axe rule, which finds nothing in jsdom.
  it('every button’s name contains the words it shows', () => {
    render(page(facts({ requests: [row('Hana Saleh')] })));
    for (const button of screen.getAllByRole('button'))
      expect(button.getAttribute('aria-label') ?? button.textContent).toContain(button.textContent);
  });
});
