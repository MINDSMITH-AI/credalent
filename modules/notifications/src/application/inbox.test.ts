import { describe, expect, it, vi } from 'vitest';
import { addNotification, type NotificationStore } from './inbox.ts';

const rule = async () => ({ enabled: true, wordingId: null });

describe('addNotification', () => {
  // SAFETY: mutation check: removed `.toSorted()` -> this test failed
  it('writes each member once, in one order whatever order it is given', async () => {
    const add = vi.fn(async (_row: { userId: string }) => {});
    const userIds = ['user-c', 'user-a', 'user-b', 'user-a'];
    await addNotification({ add, rule } as unknown as NotificationStore, 'workspace', {
      userIds,
      subject: 'support_reply',
      groupKey: 'support:a',
      at: new Date(0),
    });
    expect(add.mock.calls.map(([row]) => row.userId)).toEqual(['user-a', 'user-b', 'user-c']);
  });
});
