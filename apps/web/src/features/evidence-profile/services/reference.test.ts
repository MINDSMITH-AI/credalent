import { EvidenceError } from '@credalent/evidence';
import { ForbiddenError } from '@credalent/workspaces';
import { expect, it, vi } from 'vitest';
import { recordReference } from './reference.ts';

const record = vi.hoisted(() => vi.fn());
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: object) => unknown) => ({ value: await fn({}) }),
}));
vi.mock('@/server/evidence', () => ({ getEvidence: () => ({ recordReferenceCall: record }) }));
vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
  forbidden: () => {
    throw new Error('403');
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const input = {
  jobId: '0190d4a2-0000-7000-9000-000000001031',
  candidateId: '0190d4a2-0000-7000-8000-00000000c001',
  calledRole: 'manager',
  calledOn: '2025-12-04',
  relativeLevel: 'more_senior',
  overlapFrom: '2023-03',
  overlapTo: '2025-06',
  origin: 'nominated',
  claims: [{ itemId: '0190d4a2-0000-7000-8000-00000000a001', answer: 'confirmed', notes: 'Saw the cost report.' }],
};

it('validates every reference before calling the module', async () => {
  const before = record.mock.calls.length;
  expect(await recordReference({ ...input, calledRole: 'friend' })).toBe('reference_role');
  expect(await recordReference({ ...input, overlapFrom: '2025-07' })).toBe('overlap_order');
  expect(await recordReference({ ...input, overlapTo: '2999-01' })).toBe('overlap_future');
  expect(record).toHaveBeenCalledTimes(before);
});

it('never returns the referee’s words on a failure and preserves the module’s refusal', async () => {
  record
    .mockRejectedValueOnce(new EvidenceError('reference_claim'))
    .mockRejectedValueOnce(new Error('Saw the cost report.'))
    .mockRejectedValueOnce(new ForbiddenError());
  expect(await recordReference(input)).toBe('reference_claim');
  expect(await recordReference(input)).toBe('failed');
  await expect(recordReference(input)).rejects.toThrow('403');
  expect(await recordReference(input)).toBeNull();
  expect(record).toHaveBeenLastCalledWith({}, input);
});
