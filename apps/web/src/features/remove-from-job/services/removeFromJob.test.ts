import { IntakeError } from '@credalent/intake';
import { revalidatePath } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { countOpenRequests, removeFromJob, restoreToJob } from './removeFromJob.ts';

// AIV-P1-465: the server actions with the workspace and contracts faked; intake's own checks are its unit tests and
// tests/integration/src/choose-for-interview.test.ts. Synthetic opaque ids only.
const A1 = '0190d4a2-0000-7000-9000-000000002001';
const P1 = '0190d4a2-0000-7000-9000-000000003001';
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const fake = vi.hoisted(() => ({
  member: true,
  remove: vi.fn(),
  restore: vi.fn(),
  openRequest: vi.fn(),
  info: vi.fn(),
  error: vi.fn(),
  forbidden: vi.fn(() => {
    throw new Error('NEXT_FORBIDDEN');
  }),
}));
vi.mock('@credalent/observability', () => ({ log: { info: fake.info, error: fake.error } }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({ forbidden: fake.forbidden, unstable_rethrow: vi.fn() }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: object) => Promise<unknown>) => (fake.member ? { value: await fn({}) } : null),
}));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ removeFromJob: fake.remove, restoreToJob: fake.restore }) }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => ({ getOpenRequest: fake.openRequest }) }));

beforeEach(() => {
  vi.clearAllMocks();
  fake.member = true;
});

describe('removeFromJob', () => {
  // SAFETY: mutation check: logged `parsed.data` with the counts -> this test failed (the note reached the log line)
  it('removes, returns who stayed, and logs counts only: never the reason or the note', async () => {
    fake.remove.mockResolvedValue({ removed: [A1], requestsClosed: 1, skipped: [] });
    const input = { applicationIds: [A1], reason: 'other', note: 'Uploaded to the wrong job by me' };
    expect(await removeFromJob(input)).toEqual({ ok: true, removed: [A1], skipped: [] });
    // The screen relies on this alone to show the change: its controller no longer refreshes (AIV-P1-734).
    expect(revalidatePath).toHaveBeenCalledWith('/app', 'layout');
    expect(fake.remove).toHaveBeenCalledWith({}, input);
    const logged = JSON.stringify(fake.info.mock.calls);
    expect(logged).toContain('"credalent.intake.removed":1');
    expect(logged).not.toMatch(/wrong job|other/);
  });

  it('refuses a malformed input without calling intake, and says so for an intake refusal', async () => {
    expect(await removeFromJob({ applicationIds: [A1], reason: 'low_score' })).toEqual({ ok: false, error: 'invalid' });
    expect(fake.remove).not.toHaveBeenCalled();
    fake.remove.mockRejectedValue(new IntakeError('reason_required'));
    expect(await removeFromJob({ applicationIds: [A1], reason: 'other' })).toEqual({ ok: false, error: 'refused' });
  });

  it('a member of no workspace gets the 403 page', async () => {
    fake.member = false;
    await expect(removeFromJob({ applicationIds: [A1], reason: 'wrong_cv' })).rejects.toThrow('NEXT_FORBIDDEN');
  });
});

describe('restoreToJob and countOpenRequests', () => {
  it('restores, and counts the open requests the preview names', async () => {
    fake.restore.mockResolvedValue({ restored: [A1], skipped: [] });
    expect(await restoreToJob({ applicationIds: [A1] })).toEqual({ ok: true, restored: [A1] });
    // The screen relies on this alone to show the change: its controller no longer refreshes (AIV-P1-734).
    expect(revalidatePath).toHaveBeenCalledWith('/app', 'layout');
    fake.openRequest.mockResolvedValueOnce({ id: 'r1' }).mockResolvedValueOnce(null);
    expect(
      await countOpenRequests([
        { candidateId: P1, jobId: JOB },
        { candidateId: P1, jobId: JOB },
      ]),
    ).toBe(1);
  });
});
