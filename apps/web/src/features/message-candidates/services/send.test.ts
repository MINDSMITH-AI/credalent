import type { WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-073: the order of `sendIn`'s writes, with the modules faked: every email is queued before the first audit entry,
// so the audit write is the last statement before commit (AGENTS.md 3.6). The database side is the integration suite.

const calls = vi.hoisted(() => [] as string[]);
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
      queueEmail: async (_: unknown, input: { candidateId: string }) => {
        calls.push(`queue ${input.candidateId}`);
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
vi.mock('@/server/people', () => ({
  getCandidates: () => ({ contactEmails: async (_: unknown, id: string) => [`${id}@example.com`] }),
}));

const { sendIn } = await import('./send.ts');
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
});
