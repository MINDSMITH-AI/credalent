import type { WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-073: the order of `sendIn`'s writes, with the modules faked: every email is queued before the first audit entry,
// so the audit write is the last statement before commit (AGENTS.md 3.6). The database side is the integration suite.

const calls = vi.hoisted(() => [] as string[]);
const sendTimes = vi.hoisted(() => [] as (Date | undefined)[]);
const fake = vi.hoisted(() => ({ emailed: new Map<string, unknown>() }));
vi.mock('server-only', () => ({}));
vi.mock('./recipients.ts', () => ({
  MessageRefused: class extends Error {},
  recipientsOf: async () => ({
    job: { id: 'job-1' },
    cause: 'pack-1',
    template: 'decision-advance',
    recipients: [
      { personId: 'p1', applicationId: 'a1', firstName: 'Sara', subject: 'S', text: 'T' },
      { personId: 'p2', applicationId: 'a2', firstName: 'Arjun', subject: 'S', text: 'T' },
    ],
    email: () => ({ template: 'decision-advance', data: {} }),
  }),
}));
vi.mock('@/server/notifications', () => ({
  emailsByCause: async () => fake.emailed,
  getCopyableTexts: () => null,
  getEmailPreview: () => null,
  senderFor: async () => ({ name: 'Ayesha Perera', shortName: 'Ayesha', email: 'a@example.com', workspace: 'W' }),
  getNotifications: () => ({
    notifications: {
      deleteUrl: () => 'https://credalent.example/l/delete/x',
      queueEmail: async (_: unknown, input: { candidateId: string; notBefore?: Date }) => {
        calls.push(`queue ${input.candidateId}`);
        sendTimes.push(input.notBefore);
        return { messageId: `m-${input.candidateId}` };
      },
    },
  }),
}));
vi.mock('@/server/operator', () => ({
  getAudit: () => ({
    record: async (_: unknown, entry: { subject: { id: string } }) => void calls.push(`audit ${entry.subject.id}`),
  }),
}));
vi.mock('@/server/workspace', () => ({ workspaceTimeZone: async () => 'Asia/Dubai' }));
vi.mock('@/server/people', () => ({
  getCandidates: () => ({ contactEmails: async (_: unknown, id: string) => [`${id}@example.com`] }),
}));

const { sendIn, sendAllIn } = await import('./send.ts');
const ctx = { tx: {}, workspaceId: 'w1', userId: 'u1' } as unknown as WorkspaceContext;
const input = {
  jobId: 'job-1',
  kind: 'advance' as const,
  packId: 'pack-1',
  applicationIds: ['a1', 'a2'],
  subject: 'S',
  text: 'T',
  sendId: 'send-1',
};

beforeEach(() => {
  calls.length = 0;
  sendTimes.length = 0;
  fake.emailed = new Map();
});

describe('sendIn', () => {
  // SAFETY: mutation check: moved the audit write into the queueing loop, after each queueEmail -> this test failed
  it('queues every email, then audits each one: the audit writes are last', async () => {
    expect(await sendIn(ctx, input)).toBe(2);
    expect(calls).toEqual(['queue p1', 'queue p2', 'audit p1', 'audit p2']);
  });

  it('skips a person this cause already emailed, and audits only what it queued', async () => {
    fake.emailed = new Map([['p1', {}]]);
    expect(await sendIn(ctx, input)).toBe(1);
    expect(calls).toEqual(['queue p2', 'audit p2']);
  });

  // AIV-P2-075: "Tomorrow at 09:00, Gulf time" is worked out on the server, from its clock and the workspace's zone.
  it('holds each email until 09:00 tomorrow in the workspace time zone, or sends at once', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-18T17:40:00.000Z'), toFake: ['Date'] });
    try {
      await sendIn(ctx, { ...input, when: 'tomorrow' });
      await sendIn(ctx, { ...input, when: 'now' });
    } finally {
      vi.useRealTimers();
    }
    const nine = new Date('2026-11-19T05:00:00.000Z');
    expect(sendTimes).toEqual([nine, nine, undefined, undefined]);
  });
});

// AIV-P1-515: "Send all N" is the same send per group, with one audit entry per email, all after the last email is queued.
describe('sendAllIn', () => {
  // SAFETY: mutation check: moved auditQueued inside the loop -> "queues every group, then audits every email once" failed
  it('queues every group, then audits every email once: the audit writes are last', async () => {
    const { sendId, ...message } = input;
    expect(
      await sendAllIn(ctx, { jobId: 'job-1', packId: 'pack-1', sendId, when: 'now', messages: [message, message] }),
    ).toBe(4);
    expect(calls).toEqual([
      'queue p1',
      'queue p2',
      'queue p1',
      'queue p2',
      'audit p1',
      'audit p2',
      'audit p1',
      'audit p2',
    ]);
  });
});
