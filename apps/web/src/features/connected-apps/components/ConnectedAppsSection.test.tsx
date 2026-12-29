// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { doublePresses, tap } from '@credalent/ui/testing';
import { cleanup, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConnectedAppsView } from '../domain/connectedApps.ts';
import { ConnectedAppsSection } from './ConnectedAppsSection.tsx';

afterEach(cleanup);

const app = (id: string, name: string, connectedAt: string) => ({
  id,
  name,
  connectedAt: new Date(connectedAt),
  lastUsedAt: new Date('2026-12-05T06:30:00.000Z'),
});

// AIV-P1-228: what each connection's row shows.
describe('Connected apps', () => {
  it('lists each connection with when it was connected and last used, in the workspace time zone', async () => {
    const intl = await intlConfig('en', 'Asia/Dubai');
    const view = {
      apps: [app('1', 'Claude', '2026-12-03T06:00:00.000Z'), app('2', 'ChatGPT', '2026-12-04T06:00:00.000Z')],
      confirming: null,
      disconnected: null,
      onDisconnect: vi.fn(),
    } as unknown as ConnectedAppsView;
    render(
      <IntlProvider {...intl}>
        <ConnectedAppsSection view={view} />
      </IntlProvider>,
    );
    const rows = within(screen.getByRole('table', { name: 'Apps connected to your account' })).getAllByRole('row');
    expect(rows[1]?.textContent).toMatch(/Claude.*connected 3 December 2026 · last used 5 Dec.*10:30 \(Gulf time\)/);
    expect(rows[2]?.textContent).toMatch(/ChatGPT.*connected 4 December 2026 · last used /);
    expect(screen.getByRole('button', { name: 'Disconnect Claude' })).toBeTruthy();
  });
});

// AIV-P1-768: at 390 px the confirm button can sit where the button that opened the dialog was.
const confirm = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Disconnect' });

// SAFETY: mutation check: `onePress` taken off "Disconnect" -> both cases failed
it.each(doublePresses)('a %s on a row\'s "Disconnect" opens the dialog and applies nothing', async (_, gesture) => {
  const onConfirm = vi.fn(async () => {});
  const intl = await intlConfig('en', 'Asia/Dubai');
  const at = '2026-12-03T06:00:00.000Z';
  const claude = { id: '1', name: 'Claude', connectedAt: at, lastUsedAt: at };
  function Page() {
    const [confirming, setConfirming] = useState<ConnectedAppsView['confirming']>(null);
    const view: ConnectedAppsView = {
      apps: [claude],
      confirming,
      pending: false,
      failed: false,
      disconnected: null,
      onDisconnect: () => setConfirming(claude),
      onCancel: () => setConfirming(null),
      onConfirm,
    };
    return <ConnectedAppsSection view={view} />;
  }
  render(
    <IntlProvider {...intl}>
      <Page />
    </IntlProvider>,
  );
  await gesture(screen.getByRole('button', { name: 'Disconnect Claude' }), confirm);
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(onConfirm).not.toHaveBeenCalled();
  // A later, separate press.
  await tap(confirm(), 'mouse');
  expect(onConfirm).toHaveBeenCalledOnce();
});
