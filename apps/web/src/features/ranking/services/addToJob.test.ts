import { IntakeError } from '@credalent/intake';
import { revalidatePath } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addToJob } from './addToJob.ts';

// AIV-P2-156: what the "Add to job" action answers; the rules are proven in tests/integration/src/add-to-job.test.ts.
const addExistingToJob = vi.fn();
vi.mock('@/server/intake', () => ({ getIntake: () => ({ addExistingToJob }) }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({}) }));
vi.mock('@/server/workspace', () => ({
  workspaceAction: (_action: string, handler: (ctx: object, input: unknown) => Promise<unknown>) => (input: unknown) =>
    handler({}, input),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@credalent/observability', () => ({ log: { error: vi.fn() } }));

const input = {
  jobId: '0190d4a2-0000-7000-9000-000000001561',
  personIds: ['0190d4a2-0000-7000-9000-000000001562'],
  rightToProcessConfirmed: true as const,
  batchId: '0190d4a2-0000-7000-9000-000000001563',
};

describe('addToJob', () => {
  beforeEach(() => vi.clearAllMocks());

  it('passes the wording key itself and counts who was not added', async () => {
    addExistingToJob.mockResolvedValue({ added: ['p'], refused: [{ personId: 'q', reason: 'not_eligible' }] });
    expect(await addToJob(input)).toEqual({ ok: true, added: 1, notAdded: 1 });
    // The screen relies on this alone to show the change: its controller no longer refreshes (AIV-P1-734).
    expect(revalidatePath).toHaveBeenCalledWith('/app', 'layout');
    expect(addExistingToJob).toHaveBeenCalledWith({}, { ...input, wordingKey: 'import.rightToProcess.v1' });
  });

  it('refuses an unticked confirmation without calling intake', async () => {
    expect(await addToJob({ ...input, rightToProcessConfirmed: false as true })).toEqual({
      ok: false,
      error: 'confirmationRequired',
    });
    expect(addExistingToJob).not.toHaveBeenCalled();
  });

  it('answers a refusal and a failure with a code, never a message', async () => {
    addExistingToJob.mockRejectedValueOnce(new IntakeError('batch_already_added'));
    expect(await addToJob(input)).toEqual({ ok: false, error: 'alreadyAdded' });
    addExistingToJob.mockRejectedValueOnce(new Error('Hala Saleh'));
    expect(await addToJob(input)).toEqual({ ok: false, error: 'failed' });
  });
});
