// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MessagesClient } from './MessagesClient.tsx';

// AIV-P1-765: "Write a message" is in the messages tab's bottom bar.
vi.mock('@/features/ops/hooks/useMessagesController.ts', () => ({ useMessagesController: () => ({}) }));
vi.mock('@/features/ops/components/MessagesList.tsx', () => ({ MessagesList: () => null }));
vi.mock('@/features/ops/components/MessageTabs.tsx', () => ({ MessageTabs: () => null }));
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const bar = () => document.querySelector<HTMLElement>('[data-page-bar]');
describe('Notifications', () => {
  it('has "Write a message" in the bottom bar, not in the header', () => {
    show(<MessagesClient view={{} as never} />);
    expect(screen.getAllByRole('link', { name: 'Write a message' })).toHaveLength(1);
    const link = within(bar() as HTMLElement).getByRole('link', { name: 'Write a message' });
    expect(link.getAttribute('href')).toBe('/ops/notifications/new');
  });
});
