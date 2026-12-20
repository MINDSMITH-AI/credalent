import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import type { MatchCheck } from '../domain/matchRun.ts';
import {
  matchRunUseCases,
  settleMatch,
  type MatchRun,
  type MatchRunPorts,
  type MatchStore,
  type RunPorts,
} from './matchRun.ts';

const NOW = new Date('2026-12-20T09:00:00.000Z');
const run = (over: Partial<MatchRun> = {}): MatchRun => ({
  id: 'run',
  workspaceId: 'w',
  jobId: 'qa',
  rubricVersionId: 'v',
  startedBy: 'ayesha',
  startedAt: NOW,
  updatedAt: NOW,
  finishedAt: null,
  stopped: null,
  ...over,
});

// AIV-P2-021: a refused role is refused here, before any other module is asked for anything.
describe('a match run', () => {
  // SAFETY: mutation check: removed the authorize in `matching` -> this failed
  it('refuses before reading anything', async () => {
    const read = vi.fn(async () => new Map());
    const ports = {
      authorize: async () => {
        throw new ForbiddenError();
      },
      jobs: { jobsFor: read, listJobs: read },
      eligible: read,
    } as unknown as MatchRunPorts;
    const useCases = matchRunUseCases(ports);
    for (const call of [useCases.startMatchRun, useCases.getMatch])
      await expect(call({} as WorkspaceContext, 'qa')).rejects.toBeInstanceOf(ForbiddenError);
    expect(read).not.toHaveBeenCalled();
  });
});

const waiting = (candidateId: string): MatchCheck => ({
  jobId: 'qa',
  candidateId,
  runId: 'run',
  rubricVersionId: 'v',
  state: 'waiting',
  signature: null,
  updatedAt: NOW,
});

describe('a match run goes on', () => {
  // SAFETY: mutation check: returned when the person had no row -> this failed
  it('past someone erased since they were queued, and never checks someone added to the job, held or not', async () => {
    const deleted: string[] = [];
    const asked: string[] = [];
    let batches = 0;
    const store = {
      check: async () => null,
      latestRun: async () => run(),
      lockRun: async () => run(),
      hasQueued: async () => false,
      waiting: async () => (batches++ ? [] : [waiting('sara'), waiting('hala')]),
      deleteCheck: async (_w: string, _j: string, candidateId: string) => void deleted.push(candidateId),
      setCheck: async () => undefined,
      touchRun: async () => undefined,
    } as unknown as MatchStore;
    const ports: RunPorts = {
      matchStoreFor: () => store,
      evidence: {
        signatures: async () => new Map(),
        release: async () => undefined,
        requestMapping: async (_tx, _w, { candidateId }) => void asked.push(candidateId),
      },
      approvedRubric: async () => ({ id: 'v' }),
      jobOpen: async () => true,
      candidatesForJobs: async () => new Map([['qa', new Set(['sara'])]]),
      now: () => NOW,
    };
    await settleMatch(ports, {} as never, 'w', { jobId: 'qa', candidateId: 'erased', outcome: 'failed' });
    expect(deleted).toEqual(['sara']);
    expect(asked).toEqual(['hala']);
  });

  // SAFETY: mutation check: touched the run whether or not the person had a row -> this failed
  it('is not kept alive by the mapping of someone it is not waiting for', async () => {
    const touched: string[] = [];
    const store = {
      check: async () => null,
      latestRun: async () => run(),
      lockRun: async () => run(),
      hasQueued: async () => true,
      touchRun: async (_w: string, id: string) => void touched.push(id),
    } as unknown as MatchStore;
    const ports = { matchStoreFor: () => store, now: () => NOW } as unknown as RunPorts;
    await settleMatch(ports, {} as never, 'w', { jobId: 'qa', candidateId: 'applicant', outcome: 'checked' });
    expect(touched).toEqual([]);
  });

  // SAFETY: mutation check: showed `!run.finishedAt` as active and the stored stop as it is -> this failed
  it('is not shown as running once silent, nor as out of budget on a later day', async () => {
    const view = async (latest: MatchRun) =>
      await matchRunUseCases({
        authorize: async () => undefined,
        jobs: { jobsFor: async () => new Map([['qa', { approvedVersionId: 'v' }]]) },
        eligible: async () => ({ eligible: [{ candidateId: 'hala' }], leftOut: {} }),
        evidence: { signatures: async () => new Map() },
        matchStoreFor: () => ({ checks: async () => [], latestRun: async () => latest }),
        storeFor: () => ({ listForJob: async () => [], interviewChangesForJobs: async () => [] }),
        now: () => NOW,
      } as unknown as MatchRunPorts).getMatch({ workspaceId: 'w' } as WorkspaceContext, 'qa');
    const twoHoursAgo = new Date(NOW.getTime() - 2 * 60 * 60_000);
    expect((await view(run())).run).toMatchObject({ active: true });
    expect((await view(run({ updatedAt: twoHoursAgo }))).run).toMatchObject({ active: false });
    const spent = { finishedAt: NOW, stopped: 'budget' as const };
    expect((await view(run(spent))).notChecked).toMatchObject({ budget_used_up: 1 });
    const yesterday = new Date('2026-12-19T23:00:00.000Z');
    const next = await view(run({ ...spent, updatedAt: yesterday, finishedAt: yesterday }));
    expect(next.run).toMatchObject({ stopped: null });
    expect(next.notChecked).toMatchObject({ waiting: 1, budget_used_up: 0 });
  });
});
