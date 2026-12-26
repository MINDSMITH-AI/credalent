// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, expect, it, vi } from 'vitest';
import { outcomeOf, type TeamsView } from '../domain/teams.ts';
import { TeamsSection } from './TeamsSection.tsx';

// AIV-P1-198: "Microsoft Teams" on Your account, in each of its states.
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const intl = await intlConfig('en', 'Asia/Dubai');
const onConnect = vi.fn(async () => {});
const onDisconnect = vi.fn(async () => {});
const show = (view: Partial<TeamsView>) =>
  render(
    <IntlProvider {...intl}>
      <TeamsSection
        view={{ available: true, connection: null, outcome: null, ...view }}
        onConnect={onConnect}
        onDisconnect={onDisconnect}
      />
    </IntlProvider>,
  );

it('says what the connection is for and starts it, from the keyboard', async () => {
  const { container } = show({});
  expect(container.textContent).toContain(
    'Credalent uses this only to create interview meetings in your calendar. It does not read your other events.',
  );
  await userEvent.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Connect Microsoft Teams' }));
  await userEvent.keyboard('{Enter}');
  expect(onConnect).toHaveBeenCalledOnce();
  expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
});

it("connected: the organisation's name, and Disconnect", async () => {
  const { container } = show({ connection: { organisation: 'Meridian Talent' }, outcome: 'connected' });
  expect(container.textContent).toContain('Connected as a work account in Meridian Talent');
  expect(screen.queryByRole('alert')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
  expect(onDisconnect).toHaveBeenCalledOnce();
});

it("Scenario: The customer's admin has not consented", () => {
  show({ outcome: outcomeOf('admin_consent') });
  expect(screen.getByRole('alert').textContent).toContain(
    'Your Microsoft 365 admin must approve Credalent before you can connect Teams. Until then, paste the meeting link when you schedule.',
  );
});

it('without the app registration there is no button that leads nowhere', () => {
  const { container } = show({ available: false });
  expect(container.textContent).toContain('Connecting Microsoft Teams is not available yet.');
  expect(screen.queryByRole('button')).toBeNull();
});

it('a made-up word in the address says nothing', () => {
  expect([outcomeOf('connected'), outcomeOf('hacked'), outcomeOf(['failed']), outcomeOf(undefined)]).toEqual([
    'connected',
    null,
    null,
    null,
  ]);
});
