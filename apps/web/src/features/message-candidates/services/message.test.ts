import { DbQueryError } from '@credalent/db/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-073: "Send" after a race with another send of the same message. The database side of the race is the
// integration suite (message-candidates.test.ts, "overlapping sends").

const fake = vi.hoisted(() => ({ sendIn: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ forbidden: () => undefined, unstable_rethrow: () => undefined }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: unknown) => unknown) => ({ value: await fn({}) }),
}));
vi.mock('./send.ts', () => ({ sendIn: fake.sendIn, previewIn: vi.fn(), copyIn: vi.fn() }));
vi.mock('./recipients.ts', () => ({ MessageRefused: class extends Error {} }));

const { sendMessage } = await import('./message.ts');
const input = {
  jobId: '0190d4a2-0000-7000-8000-000000000b01',
  kind: 'own',
  packId: null,
  applicationIds: ['0190d4a2-0000-7000-8000-00000000d001'],
  subject: 'Interview dates have moved',
  text: 'The dates moved.',
  sendId: '0190d4a2-0000-7000-8000-000000000c01',
};
const violation = (constraint: string) =>
  new DbQueryError('insert into notifications.message', { code: '23505', constraint_name: constraint });

beforeEach(() => fake.sendIn.mockReset());

describe('sendMessage after a race', () => {
  // SAFETY: mutation check: mapped the key's violation straight to "sent" with no second run -> this test failed
  it('runs the send once more when the one-per-person key refused it, so the people left are queued', async () => {
    fake.sendIn.mockRejectedValueOnce(violation('message_candidate_message_key')).mockResolvedValueOnce(1);
    expect(await sendMessage(input)).toEqual({ status: 'sent', count: 1 });
    expect(fake.sendIn).toHaveBeenCalledTimes(2);
  });

  it('says it failed for any other unique violation, and does not try again', async () => {
    fake.sendIn.mockRejectedValueOnce(violation('message_pack_results_key'));
    expect(await sendMessage(input)).toEqual({ status: 'error', error: 'failed' });
    expect(fake.sendIn).toHaveBeenCalledTimes(1);
  });
});
