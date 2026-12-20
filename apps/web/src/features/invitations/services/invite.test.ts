import { IntakeError } from '@credalent/intake';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invitee } from '@/server/invitations';
import { previewInvite, sendInvite } from './invite.ts';

// AIV-P2-023: the preview's channel, the email or the copied link, and who may be written to. The link, its expiry and
// the roles are proven against PostgreSQL in tests/integration/src/invitations.test.ts. Synthetic cast (personas.md).
const PERSON = '0190d4a2-0000-7000-9000-0000000000a1';
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const ORIGIN = 'https://credalent.example';
const fake = vi.hoisted(() => ({
  outbound: true,
  refuse: false,
  person: {} as Record<string, unknown> | null,
  contactable: true,
  archivedAt: null as Date | null,
  hired: false,
  found: { displayName: 'Imran Qureshi', email: 'imran.qureshi@example.com' as string | null },
  create: vi.fn(),
  queueEmail: vi.fn(),
}));
vi.mock('@credalent/candidates/composition', () => ({
  readPersonAsSystem: async () => fake.person,
  contactableAsSystem: async () => fake.contactable,
  displayNamesInWorkspace: async () => [{ archivedAt: fake.archivedAt }],
}));
vi.mock('@credalent/decisions/composition', () => ({ hiredAsSystem: async () => fake.hired }));
vi.mock('@/server/workspace', () => ({
  workspaceAction: (_action: string, handler: (ctx: unknown, input: unknown) => unknown) => async (input: unknown) => {
    if (fake.refuse) throw new ForbiddenError();
    return handler({ tx: {}, workspaceId: 'ws', userId: 'u-ayesha' }, input);
  },
}));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('403');
  },
  unstable_rethrow: () => undefined,
}));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    previewInvitation: async () => ({
      ...fake.found,
      jobTitle: 'QA Automation Engineer',
      replaces: false,
      invitationId: '0190d4a2-0000-7000-9000-0000000000f1',
    }),
    createInvitation: fake.create,
  }),
}));
vi.mock('@/server/notifications', () => ({
  getEmailPreview: () => ({ origin: ORIGIN }),
  getNotifications: () =>
    fake.outbound
      ? { notifications: { queueEmail: fake.queueEmail, deleteUrl: () => `${ORIGIN}/l/delete/signed` } }
      : null,
  senderFor: async () => ({ name: 'Ayesha Perera' }),
}));

const target = { personId: PERSON, jobId: JOB };
const confirm = { ...target, invitationId: '0190d4a2-0000-7000-9000-0000000000f1' };
const message =
  'Hi Imran, a QA Automation Engineer role has opened that fits work you showed us earlier. Would you like to be considered? Your earlier evidence carries over, so there is nothing to resend.';

beforeEach(() => {
  Object.assign(fake, { outbound: true, refuse: false, contactable: true, hired: false, archivedAt: null });
  fake.person = { displayName: 'Imran Qureshi', unnamed: false, emails: ['imran.qureshi@example.com'] };
  fake.found = { displayName: 'Imran Qureshi', email: 'imran.qureshi@example.com' };
  fake.create.mockReset().mockImplementation(async (_ctx, _target, alongside) => {
    await alongside?.({ invitationId: 'i1', expiresAt: new Date(0), token: 'tok' });
    return { token: 'tok' };
  });
  fake.queueEmail.mockReset();
});

describe('inviting to a job', () => {
  it('previews the fixed message and sends nothing', async () => {
    expect(await previewInvite(target)).toMatchObject({ ok: true, channel: 'email', message });
    expect(fake.create).not.toHaveBeenCalled();
    expect(fake.queueEmail).not.toHaveBeenCalled();
  });

  it('sends one email with the edited message and the link', async () => {
    expect(await sendInvite({ ...confirm, message: 'Hello again.', channel: 'email' })).toEqual({
      ok: true,
      channel: 'email',
    });
    expect(fake.queueEmail).toHaveBeenCalledOnce();
    expect(fake.queueEmail.mock.calls[0]?.[1]).toMatchObject({
      template: 'job-invitation',
      to: 'imran.qureshi@example.com',
      causedBy: 'i1',
      data: { message: 'Hello again.', link: `${ORIGIN}/invited/tok` },
    });
  });

  it.each([
    ['email is off', () => (fake.outbound = false)],
    ['there is no address', () => (fake.found.email = null)],
  ])('gives the link and message to copy when %s, queueing nothing', async (_name, arrange) => {
    arrange();
    expect(await sendInvite({ ...confirm, message, channel: 'link' })).toEqual({
      ok: true,
      channel: 'link',
      link: `${ORIGIN}/invited/tok`,
      message,
    });
    expect(fake.queueEmail).not.toHaveBeenCalled();
  });

  it('refuses a send whose preview is stale, a failed send and a refused role', async () => {
    fake.outbound = false;
    expect(await sendInvite({ ...confirm, message, channel: 'email' })).toEqual({ ok: false, error: 'changed' });
    expect(fake.create).not.toHaveBeenCalled();
    fake.outbound = true;
    fake.queueEmail.mockRejectedValue(new Error('down'));
    expect(await sendInvite({ ...confirm, message, channel: 'email' })).toEqual({ ok: false, error: 'failed' });
    fake.refuse = true;
    await expect(sendInvite({ ...confirm, message, channel: 'email' })).rejects.toThrow('403');
  });

  it.each([
    ['application_removed', 'removed'],
    ['application_withdrawn', 'withdrawn'],
    ['invitation_already_sent', 'already_sent'],
  ] as const)('says %s in its own words, not that nothing was sent', async (code, error) => {
    fake.create.mockRejectedValue(new IntakeError(code));
    expect(await sendInvite({ ...confirm, message, channel: 'email' })).toEqual({ ok: false, error });
  });

  // SAFETY: mutation check: removed the hiredAsSystem line from invitee -> this test failed
  it.each([
    ['merged away', () => (fake.person = { mergedIntoId: PERSON, emails: [] })],
    ['archived', () => (fake.archivedAt = new Date())],
    ['asking to be deleted', () => (fake.contactable = false)],
    ['hired', () => (fake.hired = true)],
  ])('writes to nobody %s', async (_name, arrange) => {
    arrange();
    expect(await invitee({ tx: {} as never, workspaceId: 'ws' }, PERSON)).toBeNull();
  });
});
