// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ApprovalsPage from './page.tsx';

// AIV-P2-248: the order of a waiting workspace's two answers. The controls themselves are StatusChange.test.tsx.
vi.mock('@/server/operator', () => ({
  platformOperator: async () => {},
  approvalRequired: async () => true,
  listPendingApprovals: async () => [
    {
      id: 'w1',
      name: 'Meridian Talent',
      type: 'company',
      createdAt: new Date('2026-12-28T06:00:00Z'),
      creatorEmail: 'hana@example.com',
    },
  ],
}));
vi.mock('./ApprovalModeClient.tsx', () => ({ ApprovalModeClient: () => null }));
vi.mock('../StatusChangeClient.tsx', () => ({
  StatusChangeClient: ({ change }: { change: string }) => <button type="button">{change}</button>,
}));
afterEach(cleanup);

describe('a waiting workspace’s row', () => {
  it('draws "reject" before "approve", on screen and for Tab', async () => {
    const page = await ApprovalsPage();
    render(<IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>{page}</IntlProvider>);
    const [reject, approve] = within(screen.getByRole('table')).getAllByRole('button', { name: /^(approve|reject)$/ });
    expect([reject?.textContent, approve?.textContent]).toEqual(['reject', 'approve']);
    reject?.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(approve);
  });
});
