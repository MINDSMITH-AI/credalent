import type { WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it } from 'vitest';
import { archiveUseCases, type LiveProcessReads } from './archive.ts';
import { peopleUseCases, type Ports } from './people.ts';

// AIV-P2-140: the order of an archive and what it refuses; the database scenarios are in
// tests/integration/src/archive-restore.test.ts. Synthetic cast (docs/00-product/personas.md).
const ctx = { userId: 'ayesha', workspaceId: 'w1', role: 'admin', tx: {} } as unknown as WorkspaceContext;
const HALA = '0190d4a2-0000-7000-8000-000000000001';
const SARA = '0190d4a2-0000-7000-8000-000000000002';
const OMAR = '0190d4a2-0000-7000-8000-000000000003';

const reads: LiveProcessReads = {
  applications: async () => [
    { personId: HALA, jobId: 'ai', stage: 'in_pool' },
    { personId: SARA, jobId: 'ai', stage: 'assessing' },
    { personId: OMAR, jobId: 'qa', stage: 'assessing' },
  ],
  jobs: async () => [
    { id: 'ai', title: 'Senior AI Engineer', closed: false },
    { id: 'qa', title: 'QA Automation Engineer', closed: false },
  ],
  ongoingInterviews: async () => [{ candidateId: SARA, jobId: 'ai' }],
  undecidedInPacks: async () => [],
  openRequests: async (_ctx, jobId) => (jobId === 'qa' ? [OMAR] : []),
};

const setup = () => {
  const calls: string[] = [];
  const useCases = archiveUseCases({
    storeFor: () =>
      ({
        archive: async (_w: string, ids: string[]) => (calls.push(`archive:${ids.join(',')}`), ids),
        restore: async (_w: string, ids: string[]) => (calls.push(`restore:${ids.join(',')}`), ids),
      }) as never,
    authorize: async (_ctx, action) => void calls.push(`authorize:${action}`),
    reads,
    audit: async (_ctx, action, personId, reason) => void calls.push(`${action}:${personId}:${reason}`),
    now: () => new Date('2026-12-03T09:00:00.000Z'),
  });
  return { useCases, calls };
};

describe('archivePeople', () => {
  // SAFETY: mutation check: skipped blocks() in archivePeople -> this test failed (Sara and Omar archived)
  it('archives who may be, names who may not, and audits each archived person last with the reason', async () => {
    const { useCases, calls } = setup();
    const result = await useCases.archivePeople(ctx, { personIds: [HALA, SARA, OMAR], reason: ' Moved abroad ' });
    expect(result).toEqual({
      archived: [HALA],
      blocked: [
        { personId: SARA, block: { kind: 'process', jobTitle: 'Senior AI Engineer' } },
        { personId: OMAR, block: { kind: 'request' } },
      ],
    });
    expect(calls).toEqual([
      'authorize:candidate.archive',
      `archive:${HALA}`,
      `candidate.archived:${HALA}:Moved abroad`,
    ]);
  });

  it('writes nothing without a reason, or with more than 50 people', async () => {
    const { useCases, calls } = setup();
    await expect(useCases.archivePeople(ctx, { personIds: [HALA], reason: '  ' })).rejects.toMatchObject({
      code: 'archive_reason',
    });
    await expect(
      useCases.archivePeople(ctx, { personIds: Array.from({ length: 51 }, () => HALA), reason: 'Tidy' }),
    ).rejects.toThrow();
    expect(calls).toEqual(['authorize:candidate.archive', 'authorize:candidate.archive']);
  });

  it('previews the same refusals and writes nothing', async () => {
    const { useCases, calls } = setup();
    expect(await useCases.previewArchive(ctx, [HALA, SARA])).toEqual([
      { personId: SARA, block: { kind: 'process', jobTitle: 'Senior AI Engineer' } },
    ]);
    expect(calls).toEqual(['authorize:candidate.archive']);
  });
});

describe('restorePeople', () => {
  it('restores and audits each restored person last', async () => {
    const { useCases, calls } = setup();
    await useCases.restorePeople(ctx, { personIds: [HALA], reason: 'Back in the UAE' });
    expect(calls).toEqual([
      'authorize:candidate.archive',
      `restore:${HALA}`,
      `candidate.restored:${HALA}:Back in the UAE`,
    ]);
  });
});

describe('a new application', () => {
  it('restores the archived person it reaches, audited as the system', async () => {
    const audited: string[] = [];
    const found = await peopleUseCases({
      storeFor: () =>
        ({
          findPeople: async () => [
            {
              person: { id: HALA, displayName: 'Hala Saleh', createdAt: new Date() },
              types: ['email'],
            },
          ],
          attachIdentifiers: async () => {},
          restoreOnArrival: async () => true,
        }) as never,
      authorize: async () => {},
      auditRestoredOnArrival: async (_ctx: WorkspaceContext, id: string) => void audited.push(id),
    } as unknown as Ports).findOrCreatePerson(ctx, {
      displayName: 'Hala Saleh',
      identifiers: [{ type: 'email', value: 'hala.saleh@example.com' }],
      synthetic: true,
    });
    expect(found).toEqual({ personId: HALA, created: false });
    expect(audited).toEqual([HALA]);
  });
});
