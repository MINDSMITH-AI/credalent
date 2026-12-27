import { describe, expect, it, vi } from 'vitest';
import type { Tx } from '@credalent/db';
import type { Notice } from '../domain/inbox.ts';
import { addNotification, recipientsOf, type NotificationStore, type RecipientReads } from './inbox.ts';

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

// AIV-P2-220: who is told is who sees the job today (a recruiter in a group, ADR-029 point 11).
const tx = {} as Tx;
const reads = (sees: string[]): RecipientReads => ({
  recruiters: async () => ['omar', 'layla', 'rana'],
  canSee: async (_tx, _w, userId) => sees.includes(userId),
  job: async () => ({ clientId: null, hiringOwnerUserId: null }),
});
const notice = (to: Notice['to']) => ({ subject: 'cv_received', groupKey: 'g', jobId: 'job', to }) as Notice;

describe('recipientsOf', () => {
  // SAFETY: mutation check: pushed every recruiter with no `canSee` -> this test failed (layla was told)
  it('tells the recruiters who see the job, not one whose groups do not reach it', async () => {
    expect(await recipientsOf(reads(['omar', 'rana']), tx, 'w', notice({ type: 'recruiters' }))).toEqual([
      'omar',
      'rana',
    ]);
  });

  it('tells the named recruiter alone while she sees the job, and the others who do once she does not', async () => {
    const named = notice({ type: 'recruiter', userId: 'layla' });
    expect(await recipientsOf(reads(['omar', 'layla', 'rana']), tx, 'w', named)).toEqual(['layla']);
    expect(await recipientsOf(reads(['omar', 'rana']), tx, 'w', named)).toEqual(['omar', 'rana']);
  });
});
