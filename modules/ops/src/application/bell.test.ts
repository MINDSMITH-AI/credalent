import { describe, expect, it, vi } from 'vitest';
import { type BellCounts, bellEmailSweep, type BellSettings, type BellSources, readBell } from './bell.ts';
import type { OperatorRole } from '../domain/permissions.ts';

// AIV-P2-230, AIV-P2-231. Synthetic people.
const NINE = new Date('2027-01-04T05:00:00Z'); // Monday 09:00 in Dubai
const NOON = new Date('2027-01-04T08:00:00Z');
const before = (now: Date, minutes: number) => new Date(now.getTime() - minutes * 60_000);

const nothing = (): BellSources => ({
  workspaces: async () => [],
  requests: async () => [],
  support: async () => [],
  listings: async () => [],
  skills: async () => ({ count: 0, oldest: null }),
  evaluations: async () => [],
  entries: async () => [],
});
const waiting = (createdAt: Date) => ({
  id: 'w1',
  name: 'Demo Hiring Co',
  status: 'pending_approval',
  createdAt,
  trialEndsOn: null,
});

describe('A source that cannot be read', () => {
  it('is named, while the others still show, and is read once however many kinds use it', async () => {
    const workspaces = vi.fn(async () => {
      throw new Error('down');
    });
    const onFailed = vi.fn();
    const read = readBell({
      sources: { ...nothing(), workspaces, listings: async () => [{ workspaceId: 'w', postedAt: NOON }] },
      billing: true,
      onFailed,
      now: () => NOON,
    });
    const viewer = { userId: 'pia', role: 'owner' as const };
    const needs = await read.needsYou(viewer);
    expect(needs.items.map((i) => i.kind)).toEqual(['listing']);
    expect(needs.failed).toEqual(['approval']);
    expect((await read.goodToKnow(viewer)).failed).toEqual(['trial']);
    expect(workspaces).toHaveBeenCalledOnce();
    expect(onFailed.mock.calls.map(([kind]) => kind)).toEqual(['approval', 'trial']);
  });

  // SAFETY: mutation check: removed the role filter from needsYou -> this test and the View only one failed
  it('reads nothing for a role that is told of nothing', async () => {
    const sources = nothing();
    const spies = Object.keys(sources).map((key) => vi.spyOn(sources, key as keyof BellSources));
    const read = readBell({ sources, billing: true, onFailed: vi.fn(), now: () => NOON });
    await read.needsYou({ userId: 'sami', role: 'sales' });
    await read.goodToKnow({ userId: 'sami', role: 'sales' });
    // The log is asked for no action, which the audit contract answers without a read.
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

function sweepOf({
  now = NOON,
  outbound = true,
  sources = {},
  people = [{ email: 'pia.platform@example.com', userId: 'pia', role: 'owner' as OperatorRole }],
  settings = [],
}: {
  now?: Date;
  outbound?: boolean;
  sources?: Partial<BellSources>;
  people?: { email: string; userId: string | null; role: OperatorRole }[];
  settings?: (BellSettings & { userId: string })[];
}) {
  const sent: [to: string, cause: string, data: BellCounts][] = [];
  const once = async (to: string, cause: string, data: BellCounts) => {
    if (sent.some(([a, b]) => a === to && b === cause)) return false;
    sent.push([to, cause, data]);
    return true;
  };
  const sweep = bellEmailSweep({
    sources: { ...nothing(), ...sources },
    billing: true,
    outbound,
    now: () => now,
    team: async () => people,
    settings: async () => settings,
    mail: {
      told: async (to, ids) => new Set(ids.filter((id) => sent.some(([a, b]) => a === to && b === id))),
      waiting: once,
      summary: once,
    },
    onFailed: vi.fn(),
    onRecipientFailed: vi.fn(),
  });
  return { sweep, sent };
}

const mySettings = (fields: Partial<BellSettings>) => [{ userId: 'pia', seenAt: null, email: true, ...fields }];

describe('The emails', () => {
  const old = { workspaces: async () => [waiting(before(NOON, 45))] };

  it('go once per item and person, with a count and nothing else', async () => {
    const { sweep, sent } = sweepOf({ sources: old });
    expect(await sweep()).toEqual({ queued: 1, failed: 0 });
    expect(await sweep()).toEqual({ queued: 0, failed: 0 });
    expect(sent).toEqual([
      ['pia.platform@example.com', 'w1', { counts: [{ what: 'approval', count: 1 }], failed: [] }],
    ]);
  });

  it('do not go where sending is off, to a person who turned them off, or who opened the bell since', async () => {
    const none = { queued: 0, failed: 0 };
    expect(await sweepOf({ sources: old, outbound: false }).sweep()).toEqual(none);
    expect(await sweepOf({ sources: old, settings: mySettings({ email: false }) }).sweep()).toEqual(none);
    expect(await sweepOf({ sources: old, settings: mySettings({ seenAt: before(NOON, 5) }) }).sweep()).toEqual(none);
    expect(await sweepOf({ sources: old, settings: mySettings({ seenAt: before(NOON, 50) }) }).sweep()).toMatchObject({
      queued: 1,
    });
  });

  it('wait for the next sweep when the source cannot be read, and the summary says so', async () => {
    const broken = {
      workspaces: async () => {
        throw new Error('down');
      },
    };
    const noon = sweepOf({ sources: broken });
    await noon.sweep();
    expect(noon.sent).toEqual([]);
    const nine = sweepOf({
      now: NINE,
      sources: {
        support: async () => {
          throw new Error('down');
        },
        listings: async () => [{ workspaceId: 'w', postedAt: before(NINE, 60) }],
      },
    });
    await nine.sweep();
    expect(nine.sent).toEqual([
      ['pia.platform@example.com', '2027-01-04', { counts: [{ what: 'listing', count: 1 }], failed: ['support'] }],
    ]);
  });
});

const support = (fields: object) => ({
  requestId: 'r1',
  workspaceId: 'w',
  fresh: true,
  assigneeUserId: null,
  createdAt: before(NINE, 90),
  dueAt: before(NINE, -400),
  firstAnsweredAt: null,
  nearDueAt: before(NINE, -340),
  ...fields,
});

describe('The 09:00 summary', () => {
  it('counts the other open work and the news since the bell was opened, once a day', async () => {
    const { sweep, sent } = sweepOf({
      now: NINE,
      settings: [{ userId: 'pia', seenAt: before(NINE, 600), email: true }],
      sources: {
        support: async () => [support({})],
        listings: async () => [{ workspaceId: 'w', postedAt: before(NINE, 3000) }],
        skills: async () => ({ count: 4, oldest: before(NINE, 3000) }),
        evaluations: async () => [{ finishedAt: before(NINE, 60) }, { finishedAt: before(NINE, 700) }],
      },
    });
    await sweep();
    await sweep();
    expect(sent).toEqual([
      [
        'pia.platform@example.com',
        '2027-01-04',
        {
          counts: [
            { what: 'support', count: 1 },
            { what: 'listing', count: 1 },
            { what: 'skills', count: 4 },
            { what: 'evaluated', count: 1 },
          ],
          failed: [],
        },
      ],
    ]);
  });

  it('leaves out what has an email of its own, sent or about to be, and is not sent empty', async () => {
    const own = sweepOf({
      now: NINE,
      sources: { support: async () => [support({ nearDueAt: before(NINE, 45), dueAt: before(NINE, -15) })] },
    });
    await own.sweep();
    expect(own.sent.map(([, cause]) => cause)).toEqual(['r1']);
    const soon = sweepOf({
      now: NINE,
      sources: { support: async () => [support({ nearDueAt: before(NINE, 5), dueAt: before(NINE, -55) })] },
    });
    await soon.sweep();
    expect(soon.sent).toEqual([]);
  });

  it('goes to View only with news alone, and never to Sales', async () => {
    const { sweep, sent } = sweepOf({
      now: NINE,
      people: [
        { email: 'vera.viewer@example.com', userId: 'vera', role: 'view_only' },
        { email: 'sami.sales@example.com', userId: 'sami', role: 'sales' },
      ],
      sources: {
        listings: async () => [{ workspaceId: 'w', postedAt: before(NINE, 3000) }],
        evaluations: async () => [{ finishedAt: before(NINE, 60) }],
      },
    });
    await sweep();
    expect(sent).toEqual([
      ['vera.viewer@example.com', '2027-01-04', { counts: [{ what: 'evaluated', count: 1 }], failed: [] }],
    ]);
  });
});
