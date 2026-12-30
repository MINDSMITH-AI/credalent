// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditLogView, AuditRow } from '../domain/audit.ts';
import { AuditClient } from '@/app/(ops)/ops/audit/AuditClient.tsx';
import { AuditLog } from './AuditLog.tsx';

// AIV-P2-054: the platform audit log, rendered with the console's translations. Synthetic people (personas.md).
vi.mock('next/form', () => ({ default: (props: React.ComponentProps<'form'>) => <form {...props} /> }));
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  // The page gives the log a UTC provider: its days are UTC days, and the zone label says so (AIV-P1-353).
  intl = await intlConfig('en', 'UTC');
});

const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const THEO = '0190d4a2-0000-7000-8000-00000000a002';
const GULF = '0190d4a2-0000-7000-8000-000000000002';
const show = (view: AuditLogView) =>
  render(
    <IntlProvider {...intl}>
      <AuditLog {...view} />
    </IntlProvider>,
  );
const ready = (rows: AuditRow[], extra: { filtered?: boolean; nextHref?: string | null } = {}) =>
  ({ status: 'ready', rows, filtered: false, nextHref: null, ...extra }) as const;
const cellsOf = (row: number) =>
  within(screen.getAllByRole('row')[row] as HTMLElement)
    .getAllByRole('cell')
    .map((c) => c.textContent);

const suspended: AuditRow = {
  id: '0190d4a2-0000-7000-8000-0000000000e1',
  // 23:30 UTC is the next day in Dubai: the page states UTC, not the platform zone.
  occurredAt: new Date('2026-11-18T23:30:00Z'),
  actorId: PIA,
  operatorName: 'Pia Platform',
  action: 'workspace.suspended',
  subject: { type: 'workspace', id: GULF },
  note: 'Pilot ended on 30 November 2026',
  before: { status: 'active' },
  after: { status: 'suspended' },
};
const budget: AuditRow = {
  id: '0190d4a2-0000-7000-8000-0000000000e2',
  occurredAt: new Date('2026-11-19T08:05:00Z'),
  actorId: THEO,
  operatorName: null,
  action: 'ai_budget.changed',
  subject: { type: 'workspace', id: GULF },
  note: 'Pilot cap',
  before: { dailyTokenBudget: 2_000_000 },
  after: { dailyTokenBudget: 500_000 },
};
const opened: AuditRow = {
  ...budget,
  id: 'e3',
  action: 'ops.console_opened',
  subject: null,
  note: null,
  before: null,
  after: null,
};

describe('Scenario: The log lists entries newest first', () => {
  it('shows the day and time (UTC), operator, action chip, target and a one-line change, in the given order', () => {
    show({ table: ready([budget, suspended, opened]) });
    const table = screen.getByRole('table', { name: 'Platform audit log' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Time (UTC)', 'Operator', 'Action', 'Target', 'Changes', 'Details']);
    // AIV-P1-764: the day and the time share one line; nothing in the cell is stacked.
    const time = screen.getAllByRole('row')[1]?.querySelector('td, th');
    expect(time?.querySelector('.block')).toBeNull();
    expect(time?.className).toContain('whitespace-nowrap');
    expect(cellsOf(1).slice(0, 5)).toEqual([
      '19 November 2026 08:05 UTC',
      'Name not set',
      'Daily AI budget changed',
      'Workspace #0190D4A2',
      'Daily AI budget: 2,000,000 → 500,000',
    ]);
    // The avatar's initials are decoration beside the name.
    expect(cellsOf(2).slice(0, 5)).toEqual([
      '18 November 2026 23:30 UTC',
      'PPPia Platform',
      'Suspended',
      'Workspace #0190D4A2',
      'Status: Active → Suspended',
    ]);
    expect(cellsOf(3).slice(2, 5)).toEqual(['Console opened', 'Operations console', '— No change']);
    expect(screen.getAllByRole('link', { name: 'Workspace #0190D4A2' })[0]?.getAttribute('href')).toBe(
      `/ops/workspaces/${GULF}`,
    );
  });

  it('counts several changes in the row, and the arrow opens the reason, the whole id and every value', async () => {
    show({ table: ready([{ ...suspended, after: { status: 'suspended', approvalRequired: true } }, opened]) });
    expect(cellsOf(1)[4]).toBe('2 fields');
    expect(screen.queryByText('Pilot ended on 30 November 2026')).toBeNull();
    const arrow = screen.getAllByRole('button', { name: /^Show details/ })[0] as HTMLElement;
    expect(arrow.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(arrow);
    expect(screen.getByRole('button', { name: /^Hide details/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Pilot ended on 30 November 2026')).toBeTruthy();
    expect(screen.getByText(GULF)).toBeTruthy();
    expect(screen.getByText('Status: Active → Suspended')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /^Hide details/ }));
    expect(screen.queryByText('Pilot ended on 30 November 2026')).toBeNull();
  });
  it('counts only the values that changed, names each arrow for its row and opens by keyboard, with no axe violation', async () => {
    const priced: AuditRow = {
      ...opened,
      id: 'e4',
      action: 'plan.edited',
      // The writer records the name and currency on every edit: they did not change.
      before: { planName: 'Team', planCurrency: 'AED', planYearlyPriceMinor: 1_450_000, planMembers: 5 },
      after: { planName: 'Team', planCurrency: 'AED', planYearlyPriceMinor: 1_500_000, planMembers: 10 },
    };
    const published: AuditRow = { ...opened, id: 'e5', action: 'catalogue.published', after: { catalogueVersion: 4 } };
    const { container } = show({ table: ready([priced, published]) });
    expect(cellsOf(1)[4]).toBe('2 fields');
    expect(cellsOf(2).slice(2, 5)).toEqual([
      'Master data published',
      'Master data version 4',
      'catalogueVersion: — Not recorded → 4',
    ]);
    // The chip's icon is decoration: the action's name is its word.
    expect(
      within(screen.getAllByRole('row')[1] as HTMLElement)
        .getByText('Draft plan edited')
        .querySelector('svg'),
    ).toBeTruthy();
    const arrow = screen.getByRole('button', { name: 'Show details: Draft plan edited, 19 November 2026 08:05 UTC' });
    arrow.focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getAllByRole('listitem').map((item) => item.textContent?.split(':')[0])).toEqual([
      'Yearly price',
      'Members included',
    ]);
    const found = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(found.violations.map((v) => v.id)).toEqual([]);
  });
});

/** The value an option of a filter submits, read from its open list. */
async function optionValue(field: string, option: string) {
  await userEvent.click(screen.getByLabelText(field));
  const value = screen.getByRole('option', { name: option }).dataset.value;
  await userEvent.keyboard('{Escape}');
  return value;
}

describe('Scenario Outline: Filters narrow the list', () => {
  // SAFETY: mutation check: removed the money and rate branches from useChanges' `show` -> this test failed (152250 read as a count)
  it('shows a subscription\u2019s total as money in its own currency and its VAT as a percent, with named fields', async () => {
    const started: AuditRow = {
      id: '0190d4a2-0000-7000-8000-0000000000e9',
      occurredAt: new Date('2026-11-29T09:00:00Z'),
      actorId: PIA,
      operatorName: 'Pia Platform',
      action: 'subscription.created',
      subject: { type: 'subscription', id: GULF },
      note: null,
      before: null,
      after: {
        subscriptionPlanId: 'p-1',
        subscriptionMembers: 10,
        subscriptionVatBp: 500,
        subscriptionTotalMinor: 152_250,
        subscriptionCurrency: 'AED',
      },
    };
    show({ table: ready([started]) });
    await userEvent.click(screen.getByRole('button', { name: /^Show details/ }));
    const change = (screen.getByRole('table').textContent ?? '').replaceAll('\u00a0', ' ');
    expect(change).toContain('First invoice total');
    expect(change).toContain('AED 1,522.50');
    expect(change).toContain('VAT rate');
    expect(change).toContain('5%');
    expect(change).not.toContain('152,250');
    expect(change).not.toContain('subscriptionTotalMinor');
  });

  // SAFETY: mutation check: removed the candidate_account branch from TargetCell -> this test failed (the whole account id was shown)
  // SAFETY: mutation check: removed the candidate_account condition from EntryDetails -> this test failed (the details showed the whole id)
  it('names a candidate account by the end of its id only, never the whole id, in the row and its details', async () => {
    const granted: AuditRow = {
      id: '0190d4a2-0000-7000-8000-0000000000ea',
      occurredAt: new Date('2026-11-29T09:00:00Z'),
      actorId: PIA,
      operatorName: 'Pia Platform',
      action: 'subscription.complimentary_granted',
      subject: { type: 'candidate_account', id: '0190d4a2-0000-7000-8000-0000000000b1' },
      note: 'University partnership: graduate cohort',
      before: null,
      after: null,
    };
    show({ table: ready([granted]) });
    await userEvent.click(screen.getByRole('button', { name: /^Show details/ }));
    const cells = screen.getByRole('table').textContent ?? '';
    expect(cells).toContain('Account ending 00b1');
    expect(cells).not.toContain('0190d4a2-0000-7000-8000-0000000000b1');
  });

  it('is a form whose fields carry only an action key, an opaque operator id, a target id and days', async () => {
    show({
      filters: {
        params: { action: 'workspace.suspended', actor: PIA, from: '2026-11-01', to: '2026-11-20' },
        operators: [{ id: PIA, name: 'Pia Platform' }],
      },
      table: ready([suspended], { filtered: true }),
    });
    const form = screen.getByRole('form', { name: 'Filter the audit log' });
    expect(form.getAttribute('action')).toBe('/ops/audit');
    const posted = (name: string) => form.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value;
    expect(posted('action')).toBe('workspace.suspended');
    expect(await optionValue('Action', 'Suspended')).toBe('workspace.suspended');
    // Scenario: No personal data in URLs: the operator option submits her opaque id, never her name or email.
    expect(posted('actor')).toBe(PIA);
    expect(await optionValue('Operator', 'Pia Platform')).toBe(PIA);
    expect([...form.querySelectorAll('[name]')].map((el) => el.getAttribute('name'))).toEqual([
      'target',
      'action',
      'actor',
      'from',
      'to',
    ]);
    // Only an opaque id is submitted from "Record": the browser refuses typed names or emails.
    const target = new RegExp(`^(?:${screen.getByLabelText('Record').getAttribute('pattern')})$`, 'v');
    expect(target.test(GULF)).toBe(true);
    expect(target.test('pia.platform@example.com')).toBe(false);
    // Days show and read as the full-date token ("8 December 2026"), never the browser's dd/mm/yyyy picker.
    const from = screen.getByLabelText('From (UTC)') as HTMLInputElement;
    expect([from.type, from.placeholder, from.value]).toEqual(['text', '8 December 2026', '1 November 2026']);
    expect((screen.getByLabelText('To (UTC)') as HTMLInputElement).value).toBe('20 November 2026');
    expect(screen.getByRole('link', { name: 'Clear filters' }).getAttribute('href')).toBe('/ops/audit');
  });
});

describe('Scenario: Pagination', () => {
  it('links "Next page" to the next page and shows none on the last page', () => {
    const next = `/ops/audit?action=workspace.suspended&cursor=${suspended.id}`;
    show({ table: ready([suspended], { nextHref: next }) });
    expect(screen.getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe(next);
    cleanup();
    show({ table: ready([suspended]) });
    expect(screen.queryByRole('link', { name: 'Next page' })).toBeNull();
  });

  it('after the first page, Next is disabled on the last page and Previous goes back to the first', () => {
    show({
      filters: { params: { action: 'workspace.suspended', cursor: suspended.id }, operators: [] },
      table: ready([suspended]),
    });
    expect(screen.getByRole('link', { name: 'Previous page' }).getAttribute('href')).toBe(
      '/ops/audit?action=workspace.suspended',
    );
    expect(screen.getByRole('button', { name: 'Next page' }).hasAttribute('disabled')).toBe(true);
  });
});

describe('Scenario Outline: States', () => {
  it.each([
    ['no entry exists', ready([]), 'No operator actions yet.'],
    ['no entry matches', ready([], { filtered: true }), 'No entries match these filters.'],
    ['the read fails', { status: 'error', onRetry: () => {} } as const, 'We could not load the audit log. Try again.'],
    ['the page is loading', { status: 'loading' } as const, 'Loading the audit log…'],
  ])('%s', (_state, table, copy) => {
    show({ table });
    expect(screen.getByText(copy).textContent).toBe(copy);
  });
});

describe('billing entries (AIV-P5-077)', () => {
  const edited: AuditRow = {
    ...opened,
    action: 'plan.edited',
    note: null,
    before: { planCurrency: 'AED', planYearlyPriceMinor: 1_450_000, planExtraMemberMinor: 12_000 },
    after: { planCurrency: 'AED', planYearlyPriceMinor: 1_500_000, planExtraMemberMinor: null },
  };

  it("shows a plan's amounts as money, never as a count", async () => {
    show({ table: ready([edited]) });
    await userEvent.click(screen.getByRole('button', { name: /^Show details/ }));
    expect(screen.getByText(/^Yearly price:/).textContent).toContain('AED\u00a015,000');
    expect(screen.getByText(/^Extra member price:/).textContent).toContain('AED\u00a0120');
  });

  it('labels every value a plan entry can carry, never its raw name', async () => {
    const names = [
      'planName',
      'planAudience',
      'planPricing',
      'planPriceMinor',
      'planCurrency',
      'planPeriod',
      'planVisibility',
      'planStatus',
      'planFeatures',
      'planDescription',
      'planYearlyPriceMinor',
      'planVat',
      'planTrialDays',
      'planMembers',
      'planLiveJobs',
      'planExtraMemberMinor',
      'planEligibility',
      'planEndsAfterMonths',
      'planOnSaleFrom',
    ];
    show({ table: ready([{ ...edited, before: null, after: Object.fromEntries(names.map((name) => [name, 'x'])) }]) });
    await userEvent.click(screen.getByRole('button', { name: /^Show details/ }));
    const lines = screen.getAllByRole('listitem').map((item) => item.textContent ?? '');
    expect(lines).toHaveLength(names.length);
    for (const line of lines) expect(line).not.toMatch(/^plan[A-Z]/);
    expect(lines.some((line) => line.startsWith('Members included:'))).toBe(true);
  });

  it('labels every value a subscription entry can carry, its add-ons and agreed changes too', async () => {
    const names = [
      'workspaceId',
      'subscriptionPlanId',
      'subscriptionMembers',
      'subscriptionPeriod',
      'subscriptionStartsOn',
      'subscriptionPayment',
      'subscriptionVatBp',
      'subscriptionTotalMinor',
      'subscriptionCurrency',
      'subscriptionAddons',
      'subscriptionOverrides',
      'subscriptionEndsOn',
    ];
    show({ table: ready([{ ...edited, before: null, after: Object.fromEntries(names.map((name) => [name, 'x'])) }]) });
    await userEvent.click(screen.getByRole('button', { name: /^Show details/ }));
    const lines = screen.getAllByRole('listitem').map((item) => item.textContent ?? '');
    expect(lines).toHaveLength(names.length);
    for (const line of lines) expect(line).not.toMatch(/^(subscription|workspace)[A-Z]/);
    expect(lines.some((line) => line.startsWith('Add-ons:'))).toBe(true);
    expect(lines.some((line) => line.startsWith('Agreed changes:'))).toBe(true);
  });

  // SAFETY: mutation check: removed the `!row.withheld` guards from EntryDetails -> this test failed (the reason and price were shown)
  it('says a withheld reason and change are not shown during the pilot, in the row and its details', async () => {
    show({ table: ready([{ ...edited, note: 'Agreed with the client', withheld: true }]) });
    await userEvent.click(screen.getByRole('button', { name: /^Show details/ }));
    expect(screen.getAllByText('Not shown during the pilot')).toHaveLength(3);
    const text = screen.getByRole('table').textContent ?? '';
    expect(text).not.toContain('Agreed with the client');
    expect(text).not.toContain('Yearly price');
  });
});

describe('Scenario: A model change entry (AIV-P5-073)', () => {
  it('labels its version and sentence, never their raw names', async () => {
    const row: AuditRow = {
      ...opened,
      action: 'model_change.corrected',
      before: { modelVersion: '2026.11', modelSentence: 'Old words.' },
      after: { modelVersion: '2026.11', modelSentence: 'New words.' },
    };
    show({ table: ready([row]) });
    await userEvent.click(screen.getByRole('button', { name: /details/i }));
    const table = screen.getByRole('table', { name: 'Platform audit log' });
    expect(table.textContent).toContain('What changed');
    expect(table.textContent).not.toContain('modelSentence');
    expect(table.textContent).not.toContain('modelVersion');
  });
});

describe('a From or To that is not a day', () => {
  const submits: boolean[] = [];
  const seen = (event: Event) => {
    // false: the browser would navigate. next/form skips its navigation once a submit is prevented.
    submits.push(!event.defaultPrevented);
    event.preventDefault();
  };
  beforeEach(() => {
    submits.length = 0;
    window.addEventListener('submit', seen);
  });
  afterEach(() => window.removeEventListener('submit', seen));

  it('stops the submit, keeps the text, says the format on the field and lists nothing', async () => {
    render(
      <IntlProvider {...intl}>
        <AuditClient filters={{ params: {}, operators: [] }} table={ready([suspended])} />
      </IntlProvider>,
    );
    const from = screen.getByRole('textbox', { name: 'From (UTC)' });
    await userEvent.type(from, 'rubbish');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(submits).toEqual([false]);
    expect(from).toHaveProperty('value', 'rubbish');
    expect(from.getAttribute('aria-invalid')).toBe('true');
    const line = screen.getByText('Type a day like 8 December 2026.');
    expect(line.closest('[id]')?.id).toBe(from.getAttribute('aria-describedby'));
    await waitFor(() => expect(document.activeElement).toBe(from));
    expect(screen.getByText('Nothing is shown: fix the date and apply the filters again.')).toBeTruthy();
    expect(screen.queryByText('Pia Platform')).toBeNull();

    await userEvent.clear(from);
    await userEvent.type(from, '8 December 2026');
    await userEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(submits).toEqual([false, true]);
    expect(from.getAttribute('aria-invalid')).toBeNull();
  });

  it('marks the field of a hand-typed address, repeats no text and lists nothing', () => {
    show({ filters: { params: {}, operators: [], invalid: { from: true } }, table: ready([suspended]) });
    const from = screen.getByRole('textbox', { name: 'From (UTC)' });
    expect(from).toHaveProperty('value', '');
    expect(from.getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByText('Pia Platform')).toBeNull();
  });
});

describe('stored codes', () => {
  it.each([
    [{ operatorRole: 'view_only' }, 'Role: — Not recorded → View only'],
    [{ operatorAction: 'workspaces.suspend' }, 'Action: — Not recorded → Suspend a workspace'],
    [{ section: 'guides' }, 'Part of the setup opened: — Not recorded → Scoring guides'],
    [{ planPricing: 'by_agreement' }, 'Pricing: — Not recorded → By agreement'],
    [{ subscriptionPeriod: 'yearly' }, 'Billing period: — Not recorded → Yearly'],
    [{ status: 'working' }, 'Status: — Not recorded → Working on it'],
    [{ planName: 'starter' }, 'Plan name: — Not recorded → starter'],
  ])('%o reads in words', (after, text) => {
    show({ table: ready([{ ...suspended, before: null, after }]) });
    expect(cellsOf(1)[4]).toBe(text);
  });
});
