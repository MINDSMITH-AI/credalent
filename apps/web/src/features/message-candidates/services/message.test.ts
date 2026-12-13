import { DbQueryError } from '@credalent/db/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-073: "Send" after a race with another send of the same message. The database side of the race is the
// integration suite (message-candidates.test.ts, "overlapping sends").

const fake = vi.hoisted(() => ({ sendIn: vi.fn(), sendAllIn: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('next/navigation', () => ({ forbidden: () => undefined, unstable_rethrow: () => undefined }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: unknown) => unknown) => ({ value: await fn({}) }),
}));
vi.mock('./send.ts', () => ({ sendIn: fake.sendIn, sendAllIn: fake.sendAllIn, previewIn: vi.fn(), copyIn: vi.fn() }));
vi.mock('./recipients.ts', () => ({ MessageRefused: class extends Error {} }));

const { sendMessage, sendAllMessages } = await import('./message.ts');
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

beforeEach(() => {
  fake.sendIn.mockReset();
  fake.sendAllIn.mockReset();
});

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

// AIV-P1-515: "Send all N" is refused unless the request is marked `confirmed` by the card (the server re-checks the rest).
describe('sendAllMessages', () => {
  const all = {
    confirmed: true,
    jobId: input.jobId,
    packId: '0190d4a2-0000-7000-8000-000000000a01',
    sendId: input.sendId,
    messages: [
      { kind: 'advance', applicationIds: input.applicationIds, subject: input.subject, text: input.text },
      { kind: 'not_advanced', applicationIds: ['0190d4a2-0000-7000-8000-00000000d002'], subject: 'S', text: 'T' },
    ],
  };

  // SAFETY: mutation check: made `confirmed` an optional boolean in sendAllSchema -> this test failed
  it('refuses a send without the confirmation, and sends nothing', async () => {
    const { confirmed: _, ...unconfirmed } = all;
    expect(await sendAllMessages(unconfirmed)).toEqual({ status: 'error', error: 'failed' });
    expect(await sendAllMessages({ ...all, confirmed: false })).toEqual({ status: 'error', error: 'failed' });
    expect(fake.sendAllIn).not.toHaveBeenCalled();
  });

  it('refuses a kind that is not a decision email, or the same group twice', async () => {
    const own = { ...all, messages: [{ ...all.messages[0], kind: 'own' }] };
    expect(await sendAllMessages(own)).toEqual({ status: 'error', error: 'failed' });
    expect(await sendAllMessages({ ...all, messages: [all.messages[0], all.messages[0]] })).toEqual({
      status: 'error',
      error: 'failed',
    });
    expect(fake.sendAllIn).not.toHaveBeenCalled();
  });

  it('sends the groups once confirmed and says how many went', async () => {
    fake.sendAllIn.mockResolvedValueOnce(2);
    expect(await sendAllMessages(all)).toEqual({ status: 'sent', count: 2 });
    expect(fake.sendAllIn).toHaveBeenCalledTimes(1);
  });
});
