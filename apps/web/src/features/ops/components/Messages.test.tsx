// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  audienceCount,
  emptyForm,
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
    { id: 'a', admin: 1, recruiter: 3, hiring_owner: 2 },
    { id: 'b', admin: 1, recruiter: 0, hiring_owner: 0 },
  ],
  candidates: 9,
  names: null,
  problems: [{ id: 'p', title: 'Uploads fail', workspaceIds: ['b'] }],
  mayActNow: false,
  testOn: true,
};

const compose = (over: Partial<ComposeView> = {}): ComposeView => ({
  form: { ...emptyForm, roles: ['admin', 'recruiter'], title: 'New page', body: 'It moves on Sunday.', button: 'Open' },
  count: 5,
  complete: true,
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
  it('counts people, never candidates for news or members outside the problem', () => {
    const form = { ...emptyForm, roles: ['admin', 'candidate'] as const };
    expect(audienceCount(facts, { ...form, roles: [...form.roles] })).toBe(2);
    expect(audienceCount(facts, { ...form, roles: [...form.roles], service: true })).toBe(11);
    expect(audienceCount(facts, { ...form, roles: [...form.roles], scope: 'problem', problemId: 'p' })).toBe(1);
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

  it('cannot be sent to more than 500 people', () => {
    show(<ComposeMessage facts={facts} view={compose({ count: 501 })} />);
    expect(screen.getByRole('button', { name: 'Send now' })).toHaveProperty('disabled', true);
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
  week: { messages: 1, sent: 60, seen: 58, pressed: 4 },
});

describe('the sent messages', () => {
  it('shows counts, and offers to end a live one', async () => {
    const actions = listActions();
    const { container } = show(<MessagesList view={list([row()])} actions={actions} />);
    expect(screen.getAllByText(/58 of 60 saw it/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getAllByRole('button', { name: /End .*New page/ })[0] as HTMLElement);
    expect(actions.onEnd).toHaveBeenCalled();
    expect(await violations(container)).toEqual([]);
  });

  it('asks before ending, and says when there is nothing', () => {
    show(<MessagesList view={list([])} actions={listActions({ ending: row() })} />);
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: /^End/ })).toBeTruthy();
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
    const { container } = show(<NotificationRules rules={rules} actions={actions} />);
    const switches = screen.getAllByRole('checkbox');
    (switches[0] as HTMLElement).focus();
    await userEvent.keyboard(' ');
    expect(actions.onSwitch).toHaveBeenCalledWith(expect.objectContaining({ key: 'cv_received' }), false);
    expect(screen.queryByRole('checkbox', { name: /support/i })).toBeNull();
    expect(await violations(container)).toEqual([]);
  });

  it('previews new words with the placeholders filled before saving', () => {
    const editing = { row: rules[0] as RuleRowView, text: '{count} CVs for {job}' };
    show(<NotificationRules rules={rules} actions={ruleActions({ editing })} />);
    expect(screen.getByRole('dialog').textContent).toContain('3 CVs for');
  });
});
