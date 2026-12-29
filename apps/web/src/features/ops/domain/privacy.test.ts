import { describe, expect, it } from 'vitest';
import { dataRows, deletionCounts, deletionDue, deletionRows, type DeletionItem } from './privacy.ts';

// AIV-P1-404: the due date and overdue rule, from a given clock.
const asked = new Date('2027-01-01T09:00:00Z');
const after = (days: number) => new Date(asked.getTime() + days * 24 * 60 * 60_000);

describe('a deletion request is due 30 days after it was asked', () => {
  it('just asked: due in 30 days', () => {
    expect(deletionDue(asked, 'open', after(0.001))).toEqual({
      dueAt: after(30),
      daysLeft: 30,
      overdue: false,
      dueSoon: false,
      ageDays: 0,
    });
  });

  it('31 days old and open or in progress is overdue; done never is', () => {
    expect(deletionDue(asked, 'open', after(30)).overdue).toBe(false);
    expect(deletionDue(asked, 'open', after(31)).overdue).toBe(true);
    expect(deletionDue(asked, 'in_progress', after(31)).overdue).toBe(true);
    expect(deletionDue(asked, 'done', after(31)).overdue).toBe(false);
    expect(deletionDue(asked, 'closed', after(31))).toMatchObject({ overdue: false, dueSoon: false });
  });

  it('counts what is neither done nor closed', () => {
    expect(
      deletionCounts([
        { status: 'open', overdue: true },
        { status: 'in_progress', overdue: false },
        { status: 'done', overdue: false },
        { status: 'closed', overdue: false },
      ]),
    ).toEqual({ open: 2, overdue: 1 });
  });
});

describe('the queue (AIV-P5-018): age, Due soon and progress', () => {
  const now = new Date('2026-12-20T09:00:00Z');
  const ago = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60_000);
  const item = (requestId: string, days: number, more: Partial<DeletionItem> = {}): DeletionItem => ({
    workspaceId: 'w1',
    workspaceName: 'Northwind Talent',
    requestId,
    accountRequestId: null,
    requestedAt: ago(days),
    status: 'in_progress',
    closedAs: null,
    handledBy: null,
    completedAt: null,
    approved: false,
    stuck: false,
    ...more,
  });
  const done = { status: 'done' as const, completedAt: ago(5), approved: true };

  it('one row per request, oldest first, with its age and workspaces done', () => {
    const rows = deletionRows(
      [
        item('r3', 3),
        item('r26', 26),
        item('r31a', 31, { accountRequestId: 'g31', ...done }),
        item('r31b', 31, { accountRequestId: 'g31', workspaceId: 'w2' }),
      ],
      now,
    );
    expect(rows.map((r) => [r.requestId, r.ageDays, r.done, r.total, r.status, r.dueSoon, r.overdue])).toEqual([
      ['g31', 31, 1, 2, 'in_progress', false, true],
      ['r26', 26, 0, 1, 'in_progress', true, false],
      ['r3', 3, 0, 1, 'in_progress', false, false],
    ]);
    // A request in several workspaces names none and has no status to change.
    expect(rows[0]).toMatchObject({ workspaceName: null, changeable: false });
    expect(rows[1]).toMatchObject({ workspaceName: 'Northwind Talent', changeable: true });
  });

  it('counts workspaces, not records: two records in one workspace are one, done when both are', () => {
    const twoRecords = [item('a', 9, { accountRequestId: 'g', ...done }), item('b', 9, { accountRequestId: 'g' })];
    expect(deletionRows(twoRecords, now)[0]).toMatchObject({
      done: 0,
      total: 1,
      status: 'in_progress',
      workspaceName: 'Northwind Talent',
      changeable: false,
    });
    const mix = [...twoRecords, item('c', 9, { accountRequestId: 'g', workspaceId: 'w2', ...done })];
    expect(deletionRows(mix, now)[0]).toMatchObject({ done: 1, total: 2, status: 'in_progress', workspaceName: null });
  });

  it('an approved request has no status to change', () => {
    expect(deletionRows([item('a', 3, { approved: true })], now)[0]?.changeable).toBe(false);
  });

  it('a closed request reads closed, never done, and has nothing to do (AIV-P5-086)', () => {
    const closed = { status: 'closed' as const, closedAs: 'withdrawn' as const, completedAt: ago(1) };
    expect(deletionRows([item('a', 40, closed)], now)[0]).toMatchObject({
      ...closed,
      overdue: false,
      changeable: false,
      approvable: false,
    });
    // One workspace erased and one closed by hand: not everything was erased, so not "Done".
    const parts = [
      item('a', 9, { accountRequestId: 'g', ...done }),
      item('b', 9, { accountRequestId: 'g', workspaceId: 'w2', ...closed }),
    ];
    expect(deletionRows(parts, now)[0]).toMatchObject({ status: 'closed', closedAs: 'withdrawn', done: 2 });
  });

  it('can be approved while any part waits, and run again while any part is stuck', () => {
    const running = item('a', 9, { accountRequestId: 'g', approved: true });
    const waiting = item('b', 9, { accountRequestId: 'g', workspaceId: 'w2', status: 'open' });
    expect(deletionRows([running, waiting], now)[0]).toMatchObject({ approvable: true, stuck: false });
    expect(deletionRows([running, { ...running, requestId: 'c', stuck: true }], now)[0]).toMatchObject({
      approvable: false,
      stuck: true,
    });
  });

  it('Due soon starts at 25 days', () => {
    const [before, at] = deletionRows([item('a', 25), item('b', 24.9)], now);
    expect([before?.dueSoon, at?.dueSoon]).toEqual([true, false]);
  });

  it('completed once every workspace is done, on the last one’s date', () => {
    const [row] = deletionRows(
      [
        item('a', 9, { accountRequestId: 'g', ...done }),
        item('b', 9, { accountRequestId: 'g', ...done, completedAt: ago(1) }),
      ],
      now,
    );
    expect(row).toMatchObject({ status: 'done', completedAt: ago(1), dueSoon: false, overdue: false });
    expect(deletionRows([item('c', 9, done)], now)[0]?.changeable).toBe(false);
  });
});

// AIV-P5-061: an export or correct request follows the same rule.
it('a confirmed request 31 days old and not done is overdue; done and lapsed ones never are', () => {
  const row = (status: 'verified' | 'done' | 'lapsed') => ({
    requestId: status,
    kind: 'export' as const,
    ending: '771',
    status,
    requestedAt: asked,
    dueAt: after(30),
    workspaces: 2,
    waitingNames: [],
    completedAt: null,
  });
  const rows = dataRows([row('verified'), row('done'), row('lapsed')], after(31));
  expect(rows.map((r) => [r.status, r.overdue, r.total])).toEqual([
    ['verified', true, 2],
    ['done', false, 2],
    ['lapsed', false, 2],
  ]);
});
