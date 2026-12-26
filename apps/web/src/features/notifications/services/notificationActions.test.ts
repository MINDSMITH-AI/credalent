import { ForbiddenError } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { clearNotification } from './notificationActions.ts';

// AIV-P2-180 "When a crafted request clears Layla Haddad's notification, the server answers 403": the action through the
// real `workspaceAction`. That the feed refuses another member's row, and changes nothing, is proven on PostgreSQL
// (tests/integration/src/notification-inbox.test.ts).
const clear = vi.fn(async () => {
  throw new ForbiddenError();
});
vi.mock('@/server/notificationFeed', () => ({ getNotificationFeed: () => ({ clear }) }));
vi.mock('./loadNotifications.ts', () => ({ loadNotifications: vi.fn() }));
vi.mock('@/server/auth', () => ({ getSessionUserId: async () => 'huda', sessionProof: async () => null }));
vi.mock('@/server/env', () => ({ env: () => ({ ADMIN_SECOND_FACTOR: 'off' }) }));
vi.mock('@/server/db', () => ({ getDb: () => ({}), getProbeDb: () => ({}) }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({}) }));
vi.mock('@credalent/workspaces/composition', () => ({
  createWorkspaces: () => ({
    activeWorkspace: async () => 'ws',
    withWorkspace: async (_s: unknown, _w: string, fn: (ctx: object) => unknown) => fn({ userId: 'huda' }),
    authorize: async () => {},
  }),
}));

describe('a crafted write', () => {
  it('answers 403', async () => {
    process.env['__NEXT_EXPERIMENTAL_AUTH_INTERRUPTS'] = 'true';
    await expect(clearNotification('0190d4a2-0000-7000-8000-0000000017b1')).rejects.toMatchObject({
      digest: 'NEXT_HTTP_ERROR_FALLBACK;403',
    });
    expect(clear).toHaveBeenCalledOnce();
  });
});
