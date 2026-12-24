// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConnectorView } from '../domain/connector.ts';
import { IntegrationsSection } from './IntegrationsSection.tsx';

afterEach(cleanup);

describe('ChatGPT and Claude row', () => {
  it('states everything that leaves the UAE, as the turn-on preview does (ADR-021)', async () => {
    const intl = await intlConfig('en', 'Asia/Dubai');
    const view = { enabled: false, open: false, onOpenChange: vi.fn() } as unknown as ConnectorView;
    render(
      <IntlProvider {...intl}>
        <IntegrationsSection view={view} canEdit={false} workspace="Gulf Talent Partners" />
      </IntlProvider>,
    );
    expect(
      screen.getByText(/What leaves the UAE .*candidate names and stages.*interviewer’s name/).textContent,
    ).toMatch(/What never leaves: contact details, CVs, files/);
  });

  it('a member who may not change it reads the state, with no switch', async () => {
    const intl = await intlConfig('en', 'Asia/Dubai');
    const view = { enabled: true, open: false, onOpenChange: vi.fn() } as unknown as ConnectorView;
    render(
      <IntlProvider {...intl}>
        <IntegrationsSection view={view} canEdit={false} workspace="Gulf Talent Partners" />
      </IntlProvider>,
    );
    expect(screen.getByText('On', { exact: true })).toBeTruthy();
    expect(screen.getByText('Only an admin can turn this on or off.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Turn (on|off)$/ })).toBeNull();
  });
});
