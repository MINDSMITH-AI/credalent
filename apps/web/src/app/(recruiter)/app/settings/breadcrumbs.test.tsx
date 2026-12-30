// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DataRequestsPage from './data-requests/page.tsx';
import SupportAccessPage from './support-access/page.tsx';

// AIV-P1-778 (F41): the two admin pages under Settings lead back to it.
vi.mock('@/features/shell/services/request.ts', () => ({ requireScreen: async () => ({}) }));
vi.mock('@/features/settings/services/loadSupportAccess.ts', () => ({ loadSupportAccess: async () => null }));
vi.mock('@/server/privacyRequests', () => ({ getCorrections: () => ({ listCorrections: async () => [] }) }));
vi.mock('@/server/workspace', () => ({
  currentMembership: async () => ({ role: 'admin' }),
  inActiveWorkspace: async () => ({ value: [] }),
}));
vi.mock('./data-requests/DataRequestsClient.tsx', () => ({ DataRequestsClient: () => null }));
vi.mock('./support-access/SupportAccessClient.tsx', () => ({ SupportAccessClient: () => null }));
vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
afterEach(cleanup);

describe.each([
  ['Data requests', DataRequestsPage],
  ['Support access', SupportAccessPage],
])('%s', (_name, Page) => {
  it('has a breadcrumb back to Settings', async () => {
    const intl = await intlConfig('en', 'Asia/Dubai');
    render(<IntlProvider {...intl}>{await Page()}</IntlProvider>);
    const trail = screen.getByRole('navigation', { name: /breadcrumb/i });
    expect(within(trail).getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/app/settings');
  });
});
