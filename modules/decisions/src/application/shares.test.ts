import type { WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it } from 'vitest';
import { responsesInput, shareInputSchema, shareUseCases, type SharePorts } from './shares.ts';

// AIV-P1-218: who one share sends the pack to. Synthetic cast only.
const PACK = '0190d4a2-0000-7000-9000-000000000010';
const view = { members: [{ candidateId: '0190d4a2-0000-7000-9000-000000000020' }] };
const person = (n: number, email = `panel.${n}@example.com`) => ({ name: `Panel ${n}`, email, view });
const parse = (recipients: unknown[]) =>
  shareInputSchema.safeParse({ packId: PACK, reason: 'Client review', recipients }).success;

describe('shareInputSchema: 1 to 10 recipients, each a valid address, none twice', () => {
  it('takes one and ten, refuses none and eleven', () => {
    expect(parse([person(1)])).toBe(true);
    expect(parse(Array.from({ length: 10 }, (_, i) => person(i)))).toBe(true);
    expect(parse([])).toBe(false);
    expect(parse(Array.from({ length: 11 }, (_, i) => person(i)))).toBe(false);
  });

  // SAFETY: mutation check: removed the recommended refine from shareInputSchema -> this test failed (an outsider passed)
  it('takes a recommendation only for someone in the view (AIV-P1-471)', () => {
    const recommend = (id: string) => ({ ...person(1), view: { ...view, recommended: [id] } });
    expect(parse([recommend(view.members[0]?.candidateId ?? '')])).toBe(true);
    expect(parse([recommend('0190d4a2-0000-7000-9000-000000000099')])).toBe(false);
  });

  it('refuses the whole share for one bad address, or one address listed twice', () => {
    expect(parse([person(1), person(2, 'not-an-address'), person(3)])).toBe(false);
    expect(parse([person(1, 'cpo.payments@example.com'), person(2, 'CPO.Payments@example.com')])).toBe(false);
  });
});

describe('sharePack: one link per recipient, audits last (AIV-P1-218)', () => {
  const log: string[] = [];
  const pack = { id: PACK, workspaceId: 'w1', jobId: 'job-1' };
  let n = 0;
  // Only the ports sharePack reaches; the rest are never called here.
  const ports = {
    storeFor: () => ({ findPack: async () => pack }),
    job: async () => ({ jobId: 'job-1' }),
    holdOpen: async () => undefined,
    authorize: async () => undefined,
    newId: () => `share-${++n}`,
    now: () => new Date('2026-12-04T08:00:00.000Z'),
    shareDays: async () => 14,
    newToken: () => ({ token: `t${n}`, hash: `h${n}` }),
    shareStoreFor: () => ({ insert: async (s: { clientName: string }) => void log.push(`insert ${s.clientName}`) }),
    auditShared: async (_c: unknown, _p: unknown, s: { clientName: string }) => void log.push(`audit ${s.clientName}`),
  } as unknown as SharePorts;
  const ctx = { workspaceId: 'w1', userId: 'u-ayesha', role: 'recruiter', tx: {} } as WorkspaceContext;

  // SAFETY: mutation check: audited each share inside the insert loop -> this test failed (audit before the second insert)
  it('stores and queues every link before the first pack.shared entry', async () => {
    const { links } = await shareUseCases(ports).sharePack(
      ctx,
      { reason: 'Client review', packId: PACK, recipients: [person(1), person(2)] },
      async (s) => void log.push(`email ${s.clientEmail}`),
    );
    expect(links.map((l) => l.clientName)).toEqual(['Panel 1', 'Panel 2']);
    expect(log).toEqual([
      'insert Panel 1',
      'email panel.1@example.com',
      'insert Panel 2',
      'email panel.2@example.com',
      'audit Panel 1',
      'audit Panel 2',
    ]);
  });
});

// AIV-P1-477: "Issue a new link" replaces the token by compare-and-set, so of two racing reissues only one goes through.
describe('reissueShareLink', () => {
  const SHARE = '0190d4a2-0000-7000-9000-000000000030';
  const share = {
    id: SHARE,
    packId: PACK,
    tokenHash: 'h-old',
    revokedAt: null,
    expiresAt: new Date('2026-12-18T08:00:00.000Z'),
  };
  const setup = (replaced: boolean, stage = 'decision') => {
    const log: string[] = [];
    const ports = {
      storeFor: () => ({ findPack: async () => ({ id: PACK, workspaceId: 'w1', jobId: 'job-1' }) }),
      job: async () => ({ jobId: 'job-1', stage }),
      holdOpen: async () => void log.push('hold job'),
      authorize: async () => undefined,
      now: () => new Date('2026-12-04T08:00:00.000Z'),
      newToken: () => ({ token: 't-new', hash: 'h-new' }),
      shareStoreFor: () => ({
        find: async () => share,
        replaceToken: async (_w: string, _id: string, from: string, to: string) => {
          log.push(`replace ${from} -> ${to}`);
          return replaced;
        },
      }),
      auditReissued: async () => void log.push('audit'),
    } as unknown as SharePorts;
    const ctx = { workspaceId: 'w1', userId: 'u-ayesha', role: 'recruiter', tx: {} } as WorkspaceContext;
    return { run: () => shareUseCases(ports).reissueShareLink(ctx, SHARE, 'Client lost the email'), log };
  };

  it('replaces the stored hash it read, audits it last, and returns the new token once', async () => {
    const { run, log } = setup(true);
    expect(await run()).toEqual({ token: 't-new', expiresAt: share.expiresAt });
    expect(log).toEqual(['hold job', 'replace h-old -> h-new', 'audit']);
  });

  // SAFETY: mutation check: ignored replaceToken's false -> this test failed (a stale reissue was audited)
  it('a reissue that lost the race changes and audits nothing', async () => {
    const { run, log } = setup(false);
    await expect(run()).rejects.toMatchObject({ code: 'share_ended' });
    expect(log).toEqual(['hold job', 'replace h-old -> h-new']);
  });

  it('a closed job issues no new link (AIV-P1-478)', async () => {
    const { run, log } = setup(true, 'closed');
    await expect(run()).rejects.toMatchObject({ name: 'JobClosedError' });
    expect(log).toEqual([]);
  });
});

// AIV-P1-282: "I'll join the interview" and up to three times, with an Interview answer only.
// SAFETY: mutation check: removed the willJoin refine from responsesInput -> this test failed (joining with Not now passed)
describe('responsesInput: joining the interview', () => {
  const SARA = '0190d4a2-0000-7000-9000-000000000020';
  const TUE = { start: '2026-12-09T06:00:00.000Z', end: '2026-12-09T08:00:00.000Z' };
  const ok = (answer: Record<string, unknown>) => responsesInput.safeParse([{ candidateId: SARA, ...answer }]).success;
  it('takes Interview with or without joining, and up to three times', () => {
    expect(ok({ choice: 'interview' })).toBe(true);
    expect(ok({ choice: 'interview', willJoin: true, times: [TUE, TUE, TUE] })).toBe(true);
  });
  it('refuses joining or times with another answer, a time ending before it starts, and four times', () => {
    expect(ok({ choice: 'hold', willJoin: true })).toBe(false);
    expect(ok({ choice: 'question', feedback: 'When?', times: [TUE] })).toBe(false);
    expect(ok({ choice: 'interview', times: [{ start: TUE.end, end: TUE.start }] })).toBe(false);
    expect(ok({ choice: 'interview', times: [TUE, TUE, TUE, TUE] })).toBe(false);
  });
});
