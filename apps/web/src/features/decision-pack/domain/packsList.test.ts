import type { WorkspacePack } from '@credalent/decisions';
import { describe, expect, it } from 'vitest';
import { isWaitingPack, packsListRows, sharedState } from './packsList.ts';

const links = (active: number, expired: number, revoked: number) => ({ active, expired, revoked });

describe('sharedState (Scenario Outline: Shared status)', () => {
  it.each([
    ['no client link', links(0, 0, 0), { state: 'none' }],
    ['2 active links', links(2, 1, 0), { state: 'active', count: 2 }],
    ['only expired links', links(0, 2, 0), { state: 'inactive' }],
    ['only revoked links', links(0, 0, 1), { state: 'inactive' }],
    ['expired and revoked links', links(0, 1, 1), { state: 'inactive' }],
  ])('%s', (_, given, expected) => {
    expect(sharedState(given)).toEqual(expected);
  });
});

const pack = (over: Partial<WorkspacePack>): WorkspacePack => ({
  id: 'p1',
  jobId: 'j1',
  name: 'Round 2 shortlist: Senior AI Engineer',
  status: 'ready',
  preparedAt: new Date('2026-11-17T08:00:00.000Z'),
  members: 3,
  links: links(0, 0, 0),
  ...over,
});

describe('packsListRows', () => {
  it('keeps the order, names the job and marks only a decided pack decided', () => {
    const rows = packsListRows(
      [
        pack({}),
        pack({ id: 'p2', jobId: 'j2', status: 'decided' }),
        pack({ id: 'p3', jobId: 'gone', status: 'draft' }),
      ],
      new Map([
        ['j1', 'Senior AI Engineer'],
        ['j2', 'Staff Backend Engineer'],
      ]),
      new Set(['j1']),
    );
    expect(rows.map((r) => [r.id, r.job, r.decided])).toEqual([
      ['p1', 'Senior AI Engineer', false],
      ['p2', 'Staff Backend Engineer', true],
      ['p3', '', false],
    ]);
    expect(rows[0]).toEqual({
      id: 'p1',
      jobId: 'j1',
      job: 'Senior AI Engineer',
      name: 'Round 2 shortlist: Senior AI Engineer',
      members: 3,
      preparedAt: '2026-11-17T08:00:00.000Z',
      shared: { state: 'none' },
      decided: false,
      waiting: true,
    });
  });

  // SAFETY: mutation check: `isWaitingPack` returned `!decided` (draft and closed-job packs counted) -> this test failed
  it('a pack waits only when it is ready on an open job with an approved scoring guide, as the dashboard counts', () => {
    const open = { stage: 'open', rubric: { approved: true } };
    expect(isWaitingPack({ status: 'ready' }, open)).toBe(true);
    expect(isWaitingPack({ status: 'draft' }, open)).toBe(false);
    expect(isWaitingPack({ status: 'decided' }, open)).toBe(false);
    expect(isWaitingPack({ status: 'ready' }, { ...open, stage: 'closed' })).toBe(false);
    expect(isWaitingPack({ status: 'ready' }, { ...open, rubric: { approved: false } })).toBe(false);
    const rows = packsListRows(
      [pack({}), pack({ id: 'p2', status: 'draft' }), pack({ id: 'p3', jobId: 'j9' })],
      new Map(),
      new Set(['j1']),
    );
    expect(rows.map((r) => r.waiting)).toEqual([true, false, false]);
  });
});
