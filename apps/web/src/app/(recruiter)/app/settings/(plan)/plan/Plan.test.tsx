// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanUsageView } from '@/features/plan-usage/domain/planUsage.ts';
import { BillingArea } from '../../(form)/BillingArea.tsx';
import PlanForbidden from '../forbidden.tsx';
import PlanError from './error.tsx';
import PlanLayout from './layout.tsx';
import PlanLoading from './loading.tsx';
import { PlanUsageClient } from './PlanUsageClient.tsx';

// AIV-P5-080: Plan and usage (S-PlanUsage.dc.html), each state. The figures are planUsage.test.ts, who may read them and
// whose they are is tests/integration/src/feature-guards.test.ts. Synthetic cast (personas.md).
afterEach(cleanup);
const state = vi.hoisted(() => ({ pilot: false, refused: false }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/flags', () => ({ pilotMode: () => state.pilot }));
vi.mock('@/server/workspace', () => ({
  settingsLocked: async () => false,
  getWorkspaces: () => ({
    authorize: async () => {
      if (state.refused) throw new Error('403');
    },
  }),
  inActiveWorkspace: async (fn: (ctx: object) => Promise<unknown>) => ({ value: await fn({}) }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('404');
  },
}));
vi.mock('@/features/shell/services/request.ts', () => ({ workspaceGate: async () => null }));
vi.mock('@/features/status-page/hooks/withReportedError.tsx', () => ({
  withReportedError: (_area: string, Component: unknown) => Component,
}));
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
beforeEach(() => Object.assign(state, { pilot: false, refused: false }));

const ID = '0190d4a2-0000-7000-8000-0000000000a1';
const view: PlanUsageView = {
  name: 'Team',
  subscribed: true,
  includes: [
    { key: 'core.members', label: 'Members', limit: 10, monthly: false },
    { key: 'core.jobs', label: 'Live jobs', limit: 'unlimited', monthly: false },
    { key: 'evidence.checks', label: 'Evidence checks', limit: 500, monthly: true },
    { key: 'brand.workspace', label: 'Your logo and colours', limit: null, monthly: false },
  ],
  rows: [
    { id: 'members', used: 5, limit: 10, state: 'within' },
    { id: 'jobs', used: 3, limit: null, state: 'unlimited' },
    { id: 'checks', used: 480, limit: 500, state: 'near' },
    { id: 'cvs', used: null, limit: null, state: 'unavailable' },
  ],
  // Midnight of 1 December in the Gulf.
  restartsAt: '2026-11-30T20:00:00.000Z',
  workspaceId: ID,
};
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const page = (over: Partial<PlanUsageView> = {}) => show(<PlanUsageClient view={{ ...view, ...over }} />);
const row = (name: string) => screen.getByText(name, { selector: 'td b' }).closest('tr') as HTMLElement;
const violations = async (container: Element) =>
  (await axe.run(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } }))
    .violations;

describe('Plan and usage', () => {
  it('Scenario: Within limits', async () => {
    const { container } = page();
    expect(screen.getByRole('heading', { level: 1, name: 'Plan and usage' })).toBeTruthy();
    // The header hides its actions slot while that holds no button, so the mark must sit outside it.
    expect(screen.getByText('Read only').closest('[data-page-actions]')).toBeNull();
    const plan = within(screen.getByRole('region', { name: 'Your plan' }));
    expect(plan.getByText('Team')).toBeTruthy();
    expect(plan.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Members: 10',
      'Live jobs: no limit',
      'Evidence checks: 500 a month',
      'Your logo and colours',
    ]);
    expect(row('Members').textContent).toBe('Members5 of 10Within the limitObserved');
    // The Team page lists more people than this counts.
    expect(screen.getByText(/Hiring owners and interviewers are free and not counted/)).toBeTruthy();
    expect(row('Live jobs').textContent).toBe('Live jobs3 (unlimited)No limitObserved');
    expect(row('Evidence checks').textContent).toBe('Evidence checks480 of 500Near the limitObserved');
    expect(screen.getByText('Evidence checks start again on 1 December 2026, Gulf time')).toBeTruthy();
    expect(screen.queryByText(/used up/i)).toBeNull();
    expect(container.textContent).not.toMatch(/AED|price|checkout|invoice/i);
    expect(await violations(container)).toEqual([]);
  });

  it('says how to ask for a change: Help and support, reached by keyboard, with the workspace ID', async () => {
    page();
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement?.textContent).toBe('Settings');
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Help and support' }));
    expect(document.activeElement?.getAttribute('href')).toBe('/app/help');
    expect(screen.getByText(ID)).toBeTruthy();
  });

  it('Scenario Outline: At a limit or quota, in words and with an icon', async () => {
    const { container } = page({
      rows: view.rows.map((r) => (r.limit === null ? r : { ...r, used: r.limit, state: 'up' })),
    });
    for (const [name, text] of [
      ['Members', '10 of 10'],
      ['Evidence checks', '500 of 500'],
    ] as const) {
      expect(row(name).textContent).toContain(text);
      expect(within(row(name)).getByText('Used up').querySelector('svg')).toBeTruthy();
    }
    expect(screen.getByRole('status').textContent).toBe(
      'Evidence checks are used up for this month. New checks wait until 1 December 2026, Gulf time, or until your limit changes.',
    );
    expect(await violations(container)).toEqual([]);
  });

  it('a plan with no checks promises none next month', () => {
    page({ rows: [{ id: 'checks', used: 0, limit: 0, state: 'up' }] });
    expect(row('Evidence checks').textContent).toContain('Used up');
    expect(screen.queryByText(/New checks wait/)).toBeNull();
  });

  it('a quota whose plan lets more run says so, and nothing waits', () => {
    page({ rows: [{ id: 'checks', used: 512, limit: 500, state: 'over' }] });
    expect(row('Evidence checks').textContent).toContain('All used, checks still run');
    expect(screen.queryByText(/New checks wait/)).toBeNull();
  });

  it('Scenario: No subscription reads the default plan, and with none marked everything is included', () => {
    const { unmount } = page({ name: 'Starter', subscribed: false });
    expect(screen.getByText('Starter')).toBeTruthy();
    expect(screen.getByText('No subscription')).toBeTruthy();
    unmount();
    page({ name: null, subscribed: false });
    expect(screen.getByText('All features')).toBeTruthy();
  });

  it('Scenario: A missing figure reads "Not yet available", never 0', () => {
    page();
    expect(row('CVs read').textContent).toContain('Not yet available');
    expect(row('CVs read').textContent).not.toMatch(/\d/);
  });
});

describe('its other states', () => {
  it('loading is announced; a failed read says nothing was changed and can be tried again', async () => {
    const loading = show(await PlanLoading());
    expect(screen.getByText('Loading your plan…')).toBeTruthy();
    expect(await violations(loading.container)).toEqual([]);
    loading.unmount();
    const retry = vi.fn();
    const { container } = show(<PlanError error={null} retry={retry} />);
    expect(screen.getByRole('heading', { name: 'We could not load your plan. Try again.' })).toBeTruthy();
    expect(screen.getByText('Nothing was changed.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(await violations(container)).toEqual([]);
  });

  it('Scenario: Other roles are refused, with the owner named as who may see it', async () => {
    state.refused = true;
    await expect(PlanLayout({ children: 'page' })).rejects.toThrow('403');
    const { container } = show(await PlanForbidden());
    expect(screen.getByRole('heading', { level: 1, name: 'You do not have access' })).toBeTruthy();
    expect(screen.getByText('Plan and usage is for the workspace’s owner. Ask them.')).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });

  it('Settings links the owner to it, and tells anyone else whose it is', () => {
    const { unmount } = show(<BillingArea pilot={false} seesPlan />);
    expect(screen.getByRole('link', { name: 'See plan and usage' }).getAttribute('href')).toBe('/app/settings/plan');
    unmount();
    show(<BillingArea pilot={false} seesPlan={false} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Only the workspace’s owner can see the plan and its usage.')).toBeTruthy();
  });

  // SAFETY: mutation check: removed the pilotMode() check from the layout -> this test failed (the page was rendered)
  it('Scenario: The pilot has no such page: not found, whoever asks', () => {
    state.pilot = true;
    state.refused = true;
    expect(() => PlanLayout({ children: 'page' })).toThrow('404');
    show(<BillingArea pilot seesPlan />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
