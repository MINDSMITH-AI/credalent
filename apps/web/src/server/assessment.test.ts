import type { WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P1-191: the code the interview questions may cite. Synthetic repository and ids.
const { job, listCodeReadings } = vi.hoisted(() => ({ job: { codeReading: false }, listCodeReadings: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('./jobs', () => ({ getJobs: () => ({ getJob: async () => job }), getCatalogue: () => ({}) }));
vi.mock('./evidence', () => ({ getEvidence: () => ({ listCodeReadings }) }));
vi.mock('@credalent/jobs/composition', () => ({
  createApprovedRubricReads: () => ({
    rubricGuides: async () => new Map([['c1', { anchors: { 1: ['a'], 3: ['b'], 5: ['c'] } }]]),
  }),
}));
const { codeRead } = await import('./assessment.ts');

const ctx = { workspaceId: 'w1', tx: {} } as unknown as WorkspaceContext;
const reading = (competencyId: string, status: string) => ({
  competencyId,
  sourceId: 's1',
  commitSha: 'a1b2c3d',
  status,
  findings: [
    { path: 'tests/checkout.spec.ts', startLine: 41, endLine: 41, excerpt: 'await page.waitForTimeout(3000);' },
  ],
});

describe('codeRead', () => {
  beforeEach(() => {
    listCodeReadings
      .mockReset()
      .mockResolvedValue([reading('c1', 'read'), reading('c1', 'failed'), reading('c2', 'read')]);
  });

  // SAFETY: mutation check: the codeReading switch check removed from codeRead -> this test failed
  it('gives nothing, and reads nothing, for a job whose code reading is off', async () => {
    job.codeReading = false;
    expect(await codeRead(ctx, 'hessa', 'qa')).toEqual([]);
    expect(listCodeReadings).not.toHaveBeenCalled();
  });

  it('gives the readings that found a level, for competencies with anchors', async () => {
    job.codeReading = true;
    expect((await codeRead(ctx, 'hessa', 'qa')).map((r) => [r.competencyId, r.anchors[3]])).toEqual([['c1', ['b']]]);
  });
});
