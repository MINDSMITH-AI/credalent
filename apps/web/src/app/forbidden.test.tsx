// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';
import Forbidden from './forbidden.tsx';

// AIV-P2-248: the order of the 403 page's ways on for a signed-in member with a second workspace. Synthetic cast.
vi.mock('@/features/shell/services/request.ts', () => ({ workspaceGate: async () => null }));
vi.mock('@/features/shell/services/switchWorkspace.ts', () => ({ switchWorkspace: async () => {} }));
vi.mock('@/features/sign-in/services/signOut.ts', () => ({ signOut: async () => {} }));
vi.mock('@/server/auth', () => ({ getSessionUserId: async () => 'u-hana' }));
vi.mock('@/server/workspace', () => ({
  currentMembership: async () => ({ workspaceId: 'w1' }),
  getWorkspaces: () => ({
    listMyWorkspaces: async () => [
      { id: 'w1', name: 'Meridian Talent', role: 'recruiter' },
      { id: 'w2', name: 'Gulf Talent Partners', role: 'recruiter' },
    ],
  }),
}));
afterEach(cleanup);

describe('the 403 page', () => {
  it('draws "Sign out", the other workspaces, then "Back to desk"', async () => {
    const page = await Forbidden();
    render(await StatusPage(page.props as never));
    const main = within(screen.getByRole('main'));
    const signOut = main.getByRole('button', { name: 'Sign out' });
    const others = main.getByText('Switch workspace');
    const desk = main.getByRole('link', { name: 'Back to desk' });
    expect(signOut.compareDocumentPosition(others)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(others.compareDocumentPosition(desk)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});
