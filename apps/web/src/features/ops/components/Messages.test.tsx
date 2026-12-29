// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  audienceCount,
  emptyForm,
  formFrom,
  missingFields,
  type ComposeFacts,
  type ComposeView,
  type MessageRowView,
  type MessagesActions,
  type MessagesView,
  type RuleRowView,
  type RulesActions,
} from '../domain/messages.ts';
import { ComposeMessage } from './ComposeMessage.tsx';
import { MessagesList } from './MessagesList.tsx';
import { NotificationRules } from './NotificationRules.tsx';

// AIV-P2-190 to AIV-P2-192: the three console views, with the console's translations.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const violations = async (element: Element) =>
  (await axe.run(element, { rules: { 'color-contrast': { enabled: false } } })).violations.map((v) => v.id);

const facts: ComposeFacts = {
  workspaces: [
    { id: 'a', admin: [0], recruiter: [1, 2, 3], hiring_owner: [4, 5] },
    // Its admin is the first workspace's too.
    { id: 'b', admin: [0], recruiter: [], hiring_owner: [] },
  ],
  names: null,
  problems: [{ id: 'p', title: 'Uploads fail', workspaceIds: ['b'] }],
  mayActNow: false,
  testOn: true,
};

const compose = (over: Partial<ComposeView> = {}): ComposeView => ({
  form: { ...emptyForm, roles: ['admin', 'recruiter'], title: 'New page', body: 'It moves on Sunday.', button: 'Open' },
  count: 5,
  missing: [],
  past: null,
  busy: false,
  error: null,
  tested: false,
  confirming: false,
  onChange: vi.fn(),
  onTest: vi.fn(),
  onReview: vi.fn(),
  onCancel: vi.fn(),
  onConfirm: vi.fn(),
  ...over,
});

describe('write a message', () => {
  it('counts each person once, and no members outside the problem', () => {
    const form = { ...emptyForm, roles: ['admin' as const, 'recruiter' as const] };
    expect(audienceCount(facts, form)).toBe(4);
    expect(audienceCount(facts, { ...form, scope: 'problem', problemId: 'p' })).toBe(1);
  });

  it('asks who should know first, and offers no candidates yet', () => {
    show(<ComposeMessage facts={facts} view={compose({ count: 0, form: emptyForm })} />);
    expect(screen.getByText('Choose who should know first.')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /^Candidates: not available yet/ })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Send now' })).toHaveProperty('disabled', true);
  });

  it('says why the buttons are off: the empty fields, and why nobody is reached', () => {
    const form = { ...compose().form, button: '' };
    show(<ComposeMessage facts={facts} view={compose({ form, missing: ['button'] })} />);
    expect(screen.getByText('Still to fill in: Button.')).toBeTruthy();
    for (const name of ['Send now', 'Send me a test']) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveProperty('disabled', true);
      expect(button.getAttribute('aria-describedby')).toBeTruthy();
    }
    expect(missingFields({ ...form, when: 'later', day: '2026-12-28', time: '' })).toEqual(['button', 'time']);
  });

  it.each([
    [{ scope: 'chosen' as const }, 'Choose at least one workspace first.'],
    [{ scope: 'problem' as const }, 'Choose which problem first.'],
    [{ roles: ['admin' as const] }, 'Nobody you chose is in those workspaces.'],
  ])('a count of nobody with %o says why', (over, why) => {
    show(<ComposeMessage facts={facts} view={compose({ count: 0, form: { ...compose().form, ...over } })} />);
    expect(screen.getByText(why)).toBeTruthy();
  });

  it('counts each role in the chosen workspaces only', () => {
    const form = { ...compose().form, scope: 'chosen' as const, workspaceIds: ['b'] };
    show(<ComposeMessage facts={{ ...facts, names: [] }} view={compose({ form })} />);
    expect(screen.getByRole('checkbox', { name: 'Workspace admins: 1 person' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Recruiters: 0 people' })).toBeTruthy();
  });

  it('shows a candidate a list row only, with no banner, email or button', () => {
    const form = { ...compose().form, roles: ['candidate' as const], kind: 'act_now' as const };
    show(<ComposeMessage facts={facts} view={compose({ form })} />);
    const row = screen.getByRole('region', { name: 'Candidates’ list' });
    expect(row.textContent).not.toContain('Open');
    for (const name of ['Bell', 'Banner on every page', 'Email'])
      expect(screen.queryByRole('region', { name })).toBeNull();
  });

  it('keeps the draft when the send fails, and says so', () => {
    show(<ComposeMessage facts={facts} view={compose({ error: 'failed' })} />);
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveProperty('value', 'New page');
    expect(screen.getAllByRole('status').some((s) => /did not work/i.test(s.textContent ?? ''))).toBe(true);
  });

  it('offers no Settings to hiring owners, and says "act now" ignores email choices', () => {
    const form = { ...compose().form, roles: ['hiring_owner' as const], kind: 'act_now' as const };
    show(<ComposeMessage facts={{ ...facts, mayActNow: true }} view={compose({ form })} />);
    expect(screen.queryByRole('option', { name: 'Settings', hidden: true })).toBeNull();
    expect(screen.getByText(/turned news, or its email, off/)).toBeTruthy();
  });

  it('prefills "Send again", without what this operator may not pick', () => {
    const sent = {
      ...compose().form,
      problemId: null,
      scope: 'chosen' as const,
      workspaceIds: ['a'],
      kind: 'act_now' as const,
      sendAt: new Date('2026-11-16T06:00:00Z'),
      status: 'sent' as const,
    };
    const form = formFrom(sent, 'from', { mayActNow: true, chooseWorkspaces: true });
    expect(form).toMatchObject({ title: 'New page', body: 'It moves on Sunday.', workspaceIds: ['a'], when: 'now' });
    expect(formFrom(sent, 'from', { mayActNow: false, chooseWorkspaces: false })).toMatchObject({
      title: 'New page',
      kind: 'needs_you',
      roles: [],
      workspaceIds: [],
    });
    expect(formFrom(sent, 'edit', { mayActNow: true, chooseWorkspaces: true })).toMatchObject({
      when: 'later',
      day: '2026-11-16',
      time: '10:00',
    });
    // A held one's time has passed: it is offered to go now.
    expect(formFrom({ ...sent, status: 'held' }, 'edit', { mayActNow: true, chooseWorkspaces: true })).toMatchObject({
      when: 'now',
      day: '',
    });
  });

  it('previews the bell and the email, and hides "act now" from a role that may not send it', async () => {
    const view = compose();
    const { container } = show(<ComposeMessage facts={facts} view={view} />);
    expect(screen.getByRole('region', { name: 'Bell' }).textContent).toContain('It moves on Sunday.');
    expect(screen.queryByRole('region', { name: 'Banner' })).toBeNull();
    expect(screen.queryByRole('radio', { name: /act now/i })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(view.onReview).toHaveBeenCalled();
    expect(await violations(container)).toEqual([]);
  });

  // AIV-P2-226: a button that only asks says so.
  it('Scenario Outline: 500 people is "Send now"; 501 reads "Ask a second person to send", also for a planned one', async () => {
    const { rerender } = show(<ComposeMessage facts={facts} view={compose({ count: 500 })} />);
    expect(screen.getByRole('button', { name: 'Send now' })).toHaveProperty('disabled', false);
    expect(screen.queryByText(/second person/)).toBeNull();
    const view = compose({ count: 501 });
    rerender(
      <IntlProvider {...intl}>
        <ComposeMessage facts={facts} view={view} />
      </IntlProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Send now' })).toBeNull();
    expect(screen.getByText('More than 500 people. Nothing is sent until a second person agrees.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Ask a second person to send' }));
    expect(view.onReview).toHaveBeenCalled();
    const planned = compose({ count: 501, form: { ...view.form, when: 'later', day: '2026-12-28', time: '09:00' } });
    rerender(
      <IntlProvider {...intl}>
        <ComposeMessage facts={facts} view={planned} />
      </IntlProvider>,
    );
    expect(screen.getByRole('button', { name: 'Ask a second person to send' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Plan it' })).toBeNull();
  });

  it('the preview of a message to more than 500 says that it only asks, with no axe violation', async () => {
    const view = compose({ count: 620, confirming: true });
    const { baseElement } = show(<ComposeMessage facts={facts} view={view} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(
      'Nothing is sent or planned yet. A second person has 24 hours to read it and agree.',
    );
    expect(await violations(baseElement)).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask a second person to send' }));
    expect(view.onConfirm).toHaveBeenCalled();
  });
});

const row = (over: Partial<MessageRowView> = {}): MessageRowView => ({
  id: 'm1',
  title: 'New page',
  body: 'It moves on Sunday.',
  kind: 'act_now',
  roles: ['admin'],
  scope: 'all',
  status: 'sent',
  live: true,
  sendAt: new Date('2026-11-16T06:00:00Z'),
  expected: 60,
  sent: 60,
  seen: 58,
  pressed: 4,
  ...over,
});
const listActions = (over: Partial<MessagesActions> = {}): MessagesActions => ({
  ending: null,
  error: null,
  busy: false,
  onFilterChange: vi.fn(),
  onEnd: vi.fn(),
  onCancelEnd: vi.fn(),
  onConfirmEnd: vi.fn(),
  ...over,
});
const list = (rows: MessageRowView[]): MessagesView => ({
  rows,
  filter: 'all',
  page: 1,
  total: rows.length,
  held: false,
  stopped: false,
  week: { messages: 1, sent: 60, counted: 60, seen: 58, pressed: 4 },
});

describe('the sent messages', () => {
  it('shows counts, and offers to end a live one', async () => {
    const actions = listActions();
    const { container } = show(<MessagesList view={list([row()])} actions={actions} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show details of New page' }));
    expect(screen.getAllByText(/58 of 60 saw it/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole('button', { name: /^End it: New page/ })[0] as HTMLElement);
    expect(actions.onEnd).toHaveBeenCalled();
    expect(await violations(container)).toEqual([]);
  });

  it('closed, a row is one line with no words of the message and no figures', () => {
    show(<MessagesList view={list([row()])} actions={listActions()} />);
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    expect(table.textContent).not.toContain('It moves on Sunday.');
    expect(table.textContent).not.toContain('saw it');
    expect(screen.getByRole('columnheader', { name: 'When (Gulf time)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show details of New page' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
  });

  it('opened by its arrow, a row says only what the line does not, and closes again', () => {
    show(<MessagesList view={list([row()])} actions={listActions()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show details of New page' }));
    const table = screen.getByRole('table');
    expect(table.textContent).toContain('It moves on Sunday.');
    expect(table.textContent).toContain('58 of 60 saw it');
    expect(table.textContent).toContain('Shown in:');
    fireEvent.click(screen.getByRole('button', { name: 'Hide details of New page' }));
    expect(table.textContent).not.toContain('It moves on Sunday.');
  });

  it('a message held part way says how many were told and can only be ended', () => {
    const part = row({ status: 'held', live: false, sent: 40, seen: 1, pressed: 0 });
    show(<MessagesList view={{ ...list([part]), stopped: true }} actions={listActions()} />);
    expect(screen.getByRole('table').textContent).toContain('40 told');
    expect(screen.getByText(/End it, then send it again to fewer people/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Edit/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Send again/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'End it: New page' })).toBeTruthy();
  });

  it('asks before ending, and says a queued email cannot be recalled', () => {
    show(<MessagesList view={list([row()])} actions={listActions({ ending: row() })} />);
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: /^End/ })).toBeTruthy();
    expect(dialog.getByText(/cannot be recalled/)).toBeTruthy();
  });

  it('says when there is nothing, and what is not available yet', () => {
    const week = { messages: 0, sent: 0, counted: 0, seen: 0, pressed: 0 };
    show(<MessagesList view={{ ...list([]), week }} actions={listActions()} />);
    expect(screen.getByText(/No messages yet/i)).toBeTruthy();
    expect(screen.getAllByText(/not yet available/i)).toHaveLength(4);
  });

  it('shows no figure for an audience under five, offers End on a sent one and none on an ended one', () => {
    const rows = [
      row({ sent: 1, seen: null, pressed: null, expected: 1, kind: 'good_to_know', live: false }),
      row({ id: 'm2', title: 'Old', status: 'ended', live: false }),
      row({ id: 'm3', title: 'Big', status: 'held', live: false, sent: 0 }),
    ];
    show(
      <MessagesList
        view={{ ...list(rows), held: true, week: { messages: 1, sent: 1, counted: 0, seen: null, pressed: null } }}
        actions={listActions()}
      />,
    );
    expect(screen.queryByText(/1 of 1/)).toBeNull();
    expect(screen.getAllByText('Too few to show')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Show details of New page' }));
    expect(screen.getAllByText('Too few to show')).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: /^End it: New page/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^End it: Old/ })).toBeNull();
    expect(screen.getAllByText('Ended').length).toBeGreaterThan(0);
    expect(screen.getByText(/would pass 500/)).toBeTruthy();
  });
});

const rules: RuleRowView[] = [
  { key: 'cv_received', enabled: true, words: null },
  { key: 'support_access', enabled: true, words: null },
  { key: 'ai_limit', enabled: true, words: null },
];
const ruleActions = (over: Partial<RulesActions> = {}): RulesActions => ({
  editing: null,
  error: null,
  busy: false,
  onSwitch: vi.fn(),
  onEdit: vi.fn(),
  onText: vi.fn(),
  onClose: vi.fn(),
  onSave: vi.fn(),
  ...over,
});

describe('the automatic messages', () => {
  it('switches a rule by keyboard, and gives a locked or unbuilt one no switch', async () => {
    const actions = ruleActions();
    const { container } = show(<NotificationRules rules={rules} mayChange actions={actions} />);
    // Each says its state in a word, then its rule.
    expect(screen.getAllByRole('checkbox', { name: /^(On|Off): \S/ })).toHaveLength(
      screen.getAllByRole('checkbox').length,
    );
    const switches = screen.getAllByRole('checkbox');
    (switches[0] as HTMLElement).focus();
    await userEvent.keyboard(' ');
    expect(actions.onSwitch).toHaveBeenCalledWith(expect.objectContaining({ key: 'cv_received' }), false);
    expect(screen.queryByRole('checkbox', { name: /support/i })).toBeNull();
    expect(await violations(container)).toEqual([]);
  });

  // WCAG 2.5.3: what is spoken starts with what is seen.
  it('names each "Edit text" button by its visible words first', () => {
    show(<NotificationRules rules={rules} mayChange actions={ruleActions()} />);
    for (const button of screen.getAllByRole('button', { name: /^Edit/ }))
      expect(button.getAttribute('aria-label')?.startsWith(button.textContent ?? '')).toBe(true);
  });

  it('keeps the typed words when a save fails', () => {
    const editing = { row: rules[0] as RuleRowView, text: '{count} CVs' };
    show(<NotificationRules rules={rules} mayChange actions={ruleActions({ editing, error: 'failed' })} />);
    expect(within(screen.getByRole('dialog')).getByRole('textbox')).toHaveProperty('value', '{count} CVs');
    expect(screen.getByRole('dialog').textContent).toContain('did not save');
  });

  it('changes nothing for an operator who is not an Owner or Admin', () => {
    show(<NotificationRules rules={rules} mayChange={false} actions={ruleActions()} />);
    expect(screen.getAllByRole('checkbox').every((box) => (box as HTMLInputElement).disabled)).toBe(true);
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  });

  it('previews new words with the placeholders filled before saving', () => {
    const editing = { row: rules[0] as RuleRowView, text: '{count} CVs for {job}' };
    show(<NotificationRules rules={rules} mayChange actions={ruleActions({ editing })} />);
    expect(screen.getByRole('dialog').textContent).toContain('3 CVs for');
  });
});

describe('the companies of a chosen list', () => {
  it('are named in the details, with how many more', async () => {
    const companies = { names: ['Gulf Talent Partners', 'Demo Hiring Co', 'Harbour Talent'], more: 2 };
    const view: MessagesView = {
      rows: [row({ scope: 'chosen', companies })],
      filter: 'all',
      page: 1,
      total: 1,
      week: { messages: 0, sent: 0, counted: 0, seen: null, pressed: null },
      held: false,
      stopped: false,
    };
    show(<MessagesList view={view} actions={listActions()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Show details of New page' }));
    expect(
      screen.getByText('Workspaces: Gulf Talent Partners, Demo Hiring Co, Harbour Talent, and 2 more.'),
    ).toBeTruthy();
  });
});

describe('a past time', () => {
  it('is said on its field', () => {
    const form = { ...compose().form, when: 'later' as const, day: '2020-01-01', time: '10:00' };
    show(<ComposeMessage facts={facts} view={compose({ form, error: 'past_time', past: 'day' })} />);
    const day = screen.getByLabelText('Day');
    expect(day.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getAllByText('Choose a time in the future.')).toHaveLength(1);
  });
});
