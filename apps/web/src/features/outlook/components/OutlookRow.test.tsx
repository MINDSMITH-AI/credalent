// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { outlookOutcomeOf, type OutlookView } from '../domain/outlook.ts';
import { OutlookRow } from './OutlookRow.tsx';

// AIV-P2-173: "Outlook" in Settings, Integrations, in each of its states.
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const intl = await intlConfig('en', 'Asia/Dubai');
const onConnect = vi.fn(async () => {});
const onDisconnect = vi.fn(async () => {});

function Row({ view }: { view: OutlookView }) {
  const [open, onOpenChange] = useState(false);
  return <OutlookRow view={view} onConnect={onConnect} disconnect={{ open, onOpenChange, onConfirm: onDisconnect }} />;
}
const show = (view: Partial<OutlookView>) =>
  render(
    <IntlProvider {...intl}>
      <Row view={{ available: true, status: 'none', outcome: null, ...view }} />
    </IntlProvider>,
  );
const accessible = async (container: Element) =>
  expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);

it('not connected: says it only reads, and connects from the keyboard', async () => {
  const { container } = show({});
  expect(container.textContent).toContain('Read only: Credalent cannot send, change or delete mail.');
  expect(screen.getByText('Not connected')).toBeTruthy();
  await userEvent.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Connect Outlook' }));
  await userEvent.keyboard('{Enter}');
  expect(onConnect).toHaveBeenCalledOnce();
  await accessible(container);
});

it('Scenario: Disconnect: nothing is deleted until the preview is confirmed', async () => {
  const { container } = show({ status: 'connected', outcome: 'connected' });
  expect(screen.getByText('Connected')).toBeTruthy();
  expect(screen.getByRole('status').textContent).toBe('Outlook connected.');
  expect(container.querySelector('svg')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
  expect(onDisconnect).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog').textContent).toContain('Applications already added stay.');
  await accessible(screen.getByRole('dialog'));
  await userEvent.click(screen.getAllByRole('button', { name: 'Disconnect' }).at(-1) as HTMLElement);
  expect(onDisconnect).toHaveBeenCalledOnce();
});

it('Scenario: Access withdrawn: "Reconnect Outlook", with Disconnect', () => {
  show({ status: 'reconnect' });
  expect(screen.getByRole('button', { name: 'Reconnect Outlook' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Disconnect' })).toBeTruthy();
});

it.each([
  ['failed', 'Outlook was not connected.'],
  ['admin_consent', 'Your Microsoft 365 admin must approve this.'],
])('Scenario Outline: Consent does not complete (%s)', (word, message) => {
  show({ outcome: outlookOutcomeOf(word) });
  expect(screen.getByRole('alert').textContent).toBe(message);
});

it('without the settings there is no button that leads nowhere', () => {
  const { container } = show({ available: false });
  expect(container.textContent).toContain('Outlook is not set up here yet.');
  expect(screen.queryByRole('button')).toBeNull();
});

it('a made-up word in the address says nothing', () => {
  expect([outlookOutcomeOf('connected'), outlookOutcomeOf('hacked'), outlookOutcomeOf(['failed'])]).toEqual([
    'connected',
    null,
    null,
  ]);
});
