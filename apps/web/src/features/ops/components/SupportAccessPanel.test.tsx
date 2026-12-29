// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { accessPanelOf, type SupportAccessPanel as Panel } from '../domain/supportAccess.ts';
import { SupportAccessPanel } from './SupportAccessPanel.tsx';

// AIV-P5-060: the console's "Support access" panel. Synthetic cast: Pia Platform asks Omar Agency.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const until = new Date('2026-11-22T05:20:00Z');
const panel = (over: Partial<Panel> = {}): Panel => ({
  workspaceId: 'w',
  state: 'none',
  until: null,
  admins: ['Omar Agency'],
  mine: true,
  canAsk: true,
  noAdmin: false,
  ...over,
});
const view = () => ({ busy: false, error: undefined, onAsk: vi.fn(), onTakeBack: vi.fn() });
const show = (value: Panel, handlers = view()) => {
  render(
    <IntlProvider {...intl}>
      <SupportAccessPanel panel={value} view={handlers} primary />
    </IntlProvider>,
  );
  return handlers;
};
const violations = async () =>
  (await axe.run(document.body, { rules: { region: { enabled: false } } })).violations.map((v) => v.id);

describe('the operator asks with a reason', () => {
  it('sends the typed reason by keyboard, and passes axe', async () => {
    const user = userEvent.setup();
    const handlers = show(panel());
    screen.getByRole('textbox', { name: 'Reason shown to the workspace admin' }).focus();
    await user.keyboard('Ticket 4418');
    await user.tab();
    await user.keyboard('{Enter}');
    expect(handlers.onAsk).toHaveBeenCalledWith('Ticket 4418');
    expect(await violations()).toEqual([]);
  });

  it('an empty reason says why', async () => {
    show(panel(), { ...view(), error: 'reason_required' } as never);
    expect(screen.getByText('Give a reason. The workspace admin sees it.')).toBeTruthy();
    expect(await violations()).toEqual([]);
  });
});

describe('what the panel reads', () => {
  it('waiting: who it went to, and take it back in place of the form', () => {
    show(panel({ state: 'requested', until }));
    expect(screen.getByRole('status').textContent).toContain(
      'Request sent to Omar Agency. Access starts only if they approve, and ends after 24 hours.',
    );
    expect(screen.getByRole('button', { name: 'Take it back' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('allowed: the end time; another operator cannot take it back', () => {
    show(panel({ state: 'approved', until, mine: false }));
    expect(screen.getByRole('status').textContent).toMatch(/22 November 2026 09:20 Gulf time/);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a workspace that is not active: no form to ask with', () => {
    show(panel({ canAsk: false }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('no admin has joined: says why in place of the form (AIV-P2-237)', () => {
    const value = accessPanelOf('w', null, 'pia', [], true);
    expect(value).toMatchObject({ canAsk: false, noAdmin: true });
    // A suspended workspace has its own reason not to be asked.
    expect(accessPanelOf('w', null, 'pia', [], false)).toMatchObject({ canAsk: false, noAdmin: false });
    // An admin with no name still counts.
    expect(accessPanelOf('w', null, 'pia', [null], true)).toMatchObject({ canAsk: true, noAdmin: false });
    show(value);
    expect(screen.getByText(/No admin of this workspace has joined yet/)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    ['refused', 'Refused by the workspace admin'],
    ['ended', 'Ended by the workspace admin'],
    ['lapsed', 'No answer in 24 hours. Ask again if needed'],
  ] as const)('%s: says so, and offers to ask again', (state, text) => {
    show(panel({ state }));
    expect(screen.getByRole('status').textContent).toContain(text);
    expect(screen.getByRole('button', { name: 'Ask for 24 hours of access' })).toBeTruthy();
  });

  it('tells who ended it from the stored request', () => {
    const access = {
      id: 'a',
      workspaceId: 'w',
      operatorId: 'pia',
      reason: 'r',
      supportRequestId: null,
      status: 'ended' as const,
      requestedAt: until,
      expiresAt: until,
      answeredBy: 'omar',
      answeredAt: until,
      endedAt: until,
    };
    const state = (endedBy: string | null) => accessPanelOf('w', { ...access, endedBy }, 'pia', [], true).state;
    expect([state('omar'), state('pia'), state(null)]).toEqual(['ended', 'taken_back', 'expired']);
  });
});

// AIV-P5-083: the way into the setup view.
const link = () => screen.queryByRole('link', { name: 'Open the setup' });

describe('the link to the setup', () => {
  it('is there for the operator whose own request was approved, and for nobody else', () => {
    show(panel({ state: 'approved', mine: true }));
    expect(link()?.getAttribute('href')).toBe('/ops/workspaces/w/setup');
    cleanup();
    show(panel({ state: 'approved', mine: false }));
    expect(link()).toBeNull();
    cleanup();
    show(panel({ state: 'requested', mine: true }));
    expect(link()).toBeNull();
  });
});
