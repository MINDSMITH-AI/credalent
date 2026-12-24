// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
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
