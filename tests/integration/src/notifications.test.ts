import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, newEnvelope, uuidv7, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, type Delivery, type Handler } from '@credalent/db/consumer';
import { createRelay } from '@credalent/db/relay';
import { log } from '@credalent/observability';
import {
  EmailError,
  EmailQueuedV1,
  tomorrowMorning,
  type QueueEmailInput,
  type TemplateName,
} from '@credalent/notifications';
import {
  createEmailHandler,
  createUnsentEmailSweep,
  createNotifications,
  handleEventGrid,
  NOTIFICATIONS_QUEUE,
  ReportTooEarly,
} from '@credalent/notifications/composition';
import {
  createHeldMessages,
  createWorkspaceDirectory,
  createWorkspaces,
  timeZoneAsSystem,
} from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { recheckReads } from './recheckReads.ts';

// AIV-P0-017 acceptance scenarios against real PostgreSQL as aivera_app, the relay as aivera_relay. Service Bus is the
// relay's fake sender handing envelopes to the consumer; ACS is faked at the HTTP boundary (fetch). Synthetic cast.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const W1 = '0190d4a2-0000-7000-8000-000000000011';
const W2 = '0190d4a2-0000-7000-8000-000000000012';
const NOW = new Date('2026-11-10T10:00:00.000Z');
const KEY = randomBytes(32).toString('base64');
const SARA = 'sara.alqahtani@example.com';
const LAYLA = 'layla.haddad@example.com';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let relayDb: Db;
let acsCalls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[];
let acsStatus: number;
/** Runs while ACS is being called. */
let duringSend: (() => Promise<unknown>) | undefined;
/** How each delivery of the running `relayAndConsume` ended, as they end. */
let settled: string[] = [];

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const notifications = () =>
  createNotifications({ encryptionKey: KEY, origin: 'https://credalent.example', synthetic: true, now: () => NOW });

const evidenceRequest = (overrides: Partial<QueueEmailInput<'evidence-request'>> = {}) =>
  ({
    template: 'evidence-request',
    to: SARA,
    causedBy: uuidv7(),
    sender: { name: 'Layla Haddad', shortName: 'Layla', email: LAYLA, workspace: 'Gulf Talent Partners' },
    data: {
      jobTitle: 'Senior AI Engineer',
      message: 'Hi Sara,\n\nCould you share a dashboard export, or a few lines on what you changed?',
      link: 'https://credalent.example/l/9fK2xQ7mT4vB',
      deleteUrl: 'https://credalent.example/l/delete-9fK2xQ',
    },
    ...overrides,
  }) as QueueEmailInput<'evidence-request'>;

/** A recruiter's confirmed action: the email is queued in its workspace transaction. */
const confirm = (input: QueueEmailInput<TemplateName> = evidenceRequest(), workspaceId = W1) =>
  withWorkspace(app, workspaceId, (tx) => notifications().queueEmail({ tx, workspaceId }, input));

const row = async (id: string) =>
  (
    await admin.execute<{
      status: string;
      caused_by: string;
      provider_message_id: string | null;
      sealed: string;
      recipient_hash: string;
      sent_at: string | null;
    }>(
      sql`select status, caused_by, provider_message_id, sealed, recipient_hash, sent_at from notifications.message where id = ${id}`,
    )
  )[0];

/** The EmailNotDelivered.v1 events written for a message (AIV-P1-170), with the workspace each was written under. */
const notDelivered = async (messageId: string) => [
  ...(await admin.execute<{ workspace_id: string; payload: Record<string, unknown> }>(
    sql`select workspace_id, payload from notifications.outbox
        where type = 'EmailNotDelivered.v1' and payload->>'messageId' = ${messageId}`,
  )),
];

/** One relay pass, and every envelope it sent handed to the worker's consumer for the notifications queue. */
async function relayAndConsume(copies = 1, relayAt = new Date(NOW.getTime() + 1000), deliveryCount = 1) {
  const sent: Envelope[] = [];
  await createRelay({
    db: relayDb,
    schemas: ['notifications'],
    queueFor: (type) => (type === EmailQueuedV1.type ? NOTIFICATIONS_QUEUE : undefined),
    send: async (_queue, envelope) => void sent.push(envelope),
    now: () => relayAt,
  })();
  const handler = createEmailHandler({
    encryptionKey: KEY,
    recheck: recheckReads,
    now: () => NOW,
    acs: {
      endpoint: 'https://acs-aivera-dev.communication.azure.com',
      senderAddress: 'DoNotReply@credalent.example',
      token: async () => 'test-token',
      fetch: vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        acsCalls.push({
          url: String(url),
          headers,
          body: JSON.parse(String(init?.body)) as Record<string, unknown>,
        });
        await duringSend?.();
        return acsStatus === 202
          ? Response.json({ id: `acs-${headers['operation-id']}`, status: 'Running' }, { status: 202 })
          : new Response(null, { status: acsStatus });
      }),
    },
  });
  const consumer = createConsumer({
    db: app,
    queue: NOTIFICATIONS_QUEUE,
    handlers: [handler as Handler<unknown>],
    now: () => NOW,
  });
  settled = [];
  for (const envelope of sent) {
    const delivery: Delivery = {
      body: envelope,
      deliveryCount,
      complete: async () => void settled.push('complete'),
      abandon: async () => void settled.push('abandon'),
      deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
    };
    // `copies` > 1: the same message delivered again while the first is in flight (a relay resend).
    await Promise.all(Array.from({ length: copies }, () => consumer.handle(delivery)));
  }
  return settled;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  relayDb = createDb(urlFor('aivera_relay'), { max: 1 });
});

beforeEach(async () => {
  await admin.execute(sql`update notifications.outbox set sent_at = now() where sent_at is null`);
  acsCalls = [];
  acsStatus = 202;
  duringSend = undefined;
});

afterAll(async () => {
  await Promise.all([app, admin, relayDb].map((db) => db?.$client.end()));
  await container?.stop();
});

describe('Scenario: An email is queued in the transaction and sent by the worker', () => {
  it('writes a queued row caused by the confirmed action, and the worker sends it and marks it sent', async () => {
    const input = evidenceRequest();
    const started = Date.now();
    const { messageId } = await confirm(input);
    expect(await row(messageId)).toMatchObject({ status: 'queued', caused_by: input.causedBy, sent_at: null });

    expect(await relayAndConsume()).toEqual(['complete']);
    expect(Date.now() - started).toBeLessThan(30_000);
    expect(await row(messageId)).toMatchObject({ status: 'sent', provider_message_id: `acs-${messageId}` });
    expect(new Date(String((await row(messageId))?.sent_at))).toEqual(NOW);
    expect(acsCalls).toHaveLength(1);
    expect(acsCalls[0]?.url).toBe('https://acs-aivera-dev.communication.azure.com/emails:send?api-version=2023-03-31');
    expect(acsCalls[0]?.headers['operation-id']).toBe(messageId);
    expect(acsCalls[0]?.body).toMatchObject({
      senderAddress: 'DoNotReply@credalent.example',
      recipients: { to: [{ address: SARA }] },
      content: { subject: 'A request about your application: Senior AI Engineer' },
    });
  });

  it('a rolled-back action queues nothing', async () => {
    const before = await admin.execute(sql`select count(*)::int as n from notifications.message`);
    await expect(
      withWorkspace(app, W1, async (tx) => {
        await notifications().queueEmail({ tx, workspaceId: W1 }, evidenceRequest());
        throw new Error('confirm failed after queueing');
      }),
    ).rejects.toThrow('confirm failed after queueing');
    expect(await admin.execute(sql`select count(*)::int as n from notifications.message`)).toEqual(before);
  });

  it('a redelivered message is not sent twice, and a final ACS refusal marks the row failed', async () => {
    acsStatus = 400;
    const input = evidenceRequest();
    const { messageId } = await confirm(input);
    expect(await relayAndConsume()).toEqual(['complete']);
    expect((await row(messageId))?.status).toBe('failed');
    expect(acsCalls).toHaveLength(1);
    // AIV-P1-170: one EmailNotDelivered.v1, written with the row's move, carrying ids, the template and the status only.
    expect(await notDelivered(messageId)).toEqual([
      {
        workspace_id: W1,
        payload: { messageId, causedBy: input.causedBy, template: 'evidence-request', status: 'failed' },
      },
    ]);
  });

  // SAFETY: mutation check: sendQueued took a `sending` row as sendable -> this test failed (ACS was called twice)
  it('two copies of one message in flight send the email once', async () => {
    const { messageId } = await confirm(evidenceRequest());
    // The second copy waits (AIV-P2-242): completing it would leave nothing to retry a send that then fails.
    // The first send lasts until the second copy is turned away, however fast either runs.
    duringSend = () => vi.waitFor(() => expect(settled).toContain('abandon'), { timeout: 10_000 });
    const warned = vi.spyOn(log, 'warn');
    expect((await relayAndConsume(2)).toSorted()).toEqual(['abandon', 'complete']);
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
    expect((await row(messageId))?.status).toBe('sent');
    expect(acsCalls).toHaveLength(1);
  });

  it.each([
    ['an accepted send records sent', 202, 'sent'],
    ['a send that throws leaves an ended row ended', 503, 'failed'],
    ['a refused send leaves it failed', 400, 'failed'],
  ])('the row is ended while ACS is called: %s (AIV-P2-242)', async (_case, answer, status) => {
    const { messageId } = await confirm();
    acsStatus = answer;
    duringSend = () => admin.execute(sql`update notifications.message set status = 'failed' where id = ${messageId}`);
    await relayAndConsume();
    expect((await row(messageId))?.status).toBe(status);
  });

  it('ends a row left sending, and never sends it (AIV-P2-242)', async () => {
    const { messageId } = await confirm();
    // The worker died between claiming the row and storing the outcome.
    await admin.execute(sql`update notifications.message set status = 'sending' where id = ${messageId}`);
    expect(await relayAndConsume()).toEqual(['abandon']);
    expect((await row(messageId))?.status).toBe('sending');
    await admin.execute(sql`update notifications.outbox set sent_at = null where dedupe_key = ${`email:${messageId}`}`);
    expect(await relayAndConsume(1, undefined, 10)).toEqual(['complete']);
    expect((await row(messageId))?.status).toBe('failed');
    expect(acsCalls).toHaveLength(0);
    expect(await notDelivered(messageId)).toHaveLength(1);
  });

  it('stores the address and bodies sealed, never in the clear', async () => {
    const { messageId } = await confirm();
    const stored = await row(messageId);
    expect(stored?.sealed).not.toContain('example.com');
    expect(stored?.sealed).not.toContain('Senior AI Engineer');
    expect(stored?.recipient_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('Scenario: An email cannot be sent without a causing action', () => {
  // SAFETY: mutation check: removed the causedBy check in queueEmail -> this test failed (the row was written)
  it('refuses queueEmail with no causedBy, writing nothing', async () => {
    const before = await admin.execute(sql`select count(*)::int as n from notifications.message`);
    const { causedBy: _none, ...withoutCause } = evidenceRequest();
    const refused = confirm(withoutCause as QueueEmailInput<'evidence-request'>);
    await expect(refused).rejects.toBeInstanceOf(EmailError);
    await expect(refused).rejects.toThrow('Every email needs the action that caused it');
    expect(await admin.execute(sql`select count(*)::int as n from notifications.message`)).toEqual(before);
  });
});

describe('Scenario: Template data is validated', () => {
  it('refuses an evidence request without the job title, naming the field jobTitle', async () => {
    const { jobTitle: _missing, ...data } = evidenceRequest().data;
    const refused = confirm(evidenceRequest({ data: data as QueueEmailInput<'evidence-request'>['data'] }));
    await expect(refused).rejects.toMatchObject({ code: 'invalid_data', fields: ['jobTitle'] });
    await expect(refused).rejects.toThrow(/jobTitle/);
  });
});

describe('Scenario: Replies go to the recruiter', () => {
  it("sets the reply-to address to the sending recruiter's work email", async () => {
    await confirm();
    await relayAndConsume();
    expect(acsCalls[0]?.body['replyTo']).toEqual([{ address: LAYLA, displayName: 'Layla Haddad' }]);
  });
});

/** An ACS delivery report as Event Grid posts it; it names the recipient, as the real one does. */
const report = (messageId: string, status: string) => [
  {
    id: uuidv7(),
    eventType: 'Microsoft.Communication.EmailDeliveryReportReceived',
    subject: `sender/DoNotReply@credalent.example/message/${messageId}`,
    eventTime: NOW.toISOString(),
    dataVersion: '1.0',
    data: { sender: 'DoNotReply@credalent.example', recipient: SARA, messageId, status },
  },
];

describe('Scenario: A bounce is recorded', () => {
  it('marks the row bounced when ACS reports a hard bounce', async () => {
    const { messageId } = await confirm();
    await relayAndConsume();
    const providerId = (await row(messageId))?.provider_message_id ?? '';
    expect(await handleEventGrid(app, report(providerId, 'Bounced'))).toEqual({ updated: 1 });
    expect((await row(messageId))?.status).toBe('bounced');
    // Repeated: nothing more changes.
    expect(await handleEventGrid(app, report(providerId, 'Bounced'))).toEqual({ updated: 0 });
  });

  // AIV-P1-170: the webhook has no workspace; the event is written under the message's own, once.
  it.each([
    ['Bounced', 'bounced', W2],
    ['Quarantined', 'failed', W1],
  ])(
    'a %s report writes the status and one EmailNotDelivered.v1 under its workspace; a repeat writes none',
    async (provider, status, workspaceId) => {
      const input = evidenceRequest();
      const { messageId } = await confirm(input, workspaceId);
      await relayAndConsume();
      const providerId = (await row(messageId))?.provider_message_id ?? '';
      await handleEventGrid(app, report(providerId, provider));
      await handleEventGrid(app, report(providerId, provider));
      expect((await row(messageId))?.status).toBe(status);
      const events = await notDelivered(messageId);
      expect(events).toEqual([
        {
          workspace_id: workspaceId,
          payload: { messageId, causedBy: input.causedBy, template: 'evidence-request', status },
        },
      ]);
      // Nothing personal: no address, subject or provider text in the event.
      expect(JSON.stringify(events)).not.toMatch(/example\.com|Senior AI Engineer|Bounced|Quarantined/);
    },
  );

  it('a Delivered report publishes nothing', async () => {
    const { messageId } = await confirm();
    await relayAndConsume();
    const providerId = (await row(messageId))?.provider_message_id ?? '';
    await handleEventGrid(app, report(providerId, 'Delivered'));
    expect(await notDelivered(messageId)).toEqual([]);
  });

  it('leaves a delivered message sent, and answers the Event Grid handshake', async () => {
    const { messageId } = await confirm(evidenceRequest(), W2);
    await relayAndConsume();
    const providerId = (await row(messageId))?.provider_message_id ?? '';
    expect(await handleEventGrid(app, report(providerId, 'Delivered'))).toEqual({ updated: 0 });
    expect((await row(messageId))?.status).toBe('sent');
    expect(
      await handleEventGrid(app, [
        { eventType: 'Microsoft.EventGrid.SubscriptionValidationEvent', data: { validationCode: 'code-1' } },
      ]),
    ).toEqual({ validationResponse: 'code-1' });
  });

  // SAFETY: mutation check: both delivery-report policies made `provider_message_id is not null` -> this test failed (read and updated W2's row too)
  it('naming one provider id reaches that row only, with no other filter', async () => {
    const a = await confirm();
    const b = await confirm(evidenceRequest(), W2);
    await relayAndConsume();
    const providerA = (await row(a.messageId))?.provider_message_id ?? '';
    const [read, updated] = await app.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.provider_message_id', ${providerA}, true)`);
      return [
        await tx.execute<{ id: string }>(sql`select id from notifications.message`),
        await tx.execute<{ id: string }>(sql`update notifications.message set status = 'failed' returning id`),
      ];
    });
    expect([...read].map((r) => r.id)).toEqual([a.messageId]);
    expect([...updated].map((r) => r.id)).toEqual([a.messageId]);
    expect((await row(b.messageId))?.status).toBe('sent');
  });

  it('a report that arrives before the worker has recorded the send is refused, so Event Grid retries', async () => {
    await expect(handleEventGrid(app, report('acs-not-yet-recorded', 'Suppressed'))).rejects.toBeInstanceOf(
      ReportTooEarly,
    );
  });

  // SAFETY: mutation check: message_delivery_report_read made using (true) -> this test failed (W1 read W2's row)
  it('reaches only the named row: a workspace transaction still sees none of another workspace', async () => {
    const { messageId } = await confirm(evidenceRequest(), W2);
    await relayAndConsume();
    const seen = await withWorkspace(app, W1, (tx) =>
      tx.execute(sql`select id from notifications.message where id = ${messageId}`),
    );
    expect(seen).toHaveLength(0);
  });
});

describe('Scenario: Addresses never reach logs', () => {
  it('logs the recipient hash and never an address', async () => {
    const lines: string[] = [];
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
      lines.push(String(chunk));
      return true;
    });
    try {
      const { messageId } = await confirm();
      await relayAndConsume();
      const hash = (await row(messageId))?.recipient_hash ?? '';
      const sent = lines.find((line) => line.includes('"email sent"'));
      expect(sent).toContain(hash);
      // AIV-P2-090: the send is logged with the message id and template name only.
      expect(sent).toContain(`"notification.id":"${messageId}"`);
      expect(sent).toContain('"notification.template":"evidence-request"');
      expect(lines.join('')).not.toContain('@');
    } finally {
      write.mockRestore();
    }
  });
});

const countCausedBy = async (causedBy: string) =>
  (
    await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from notifications.message where caused_by = ${causedBy}`,
    )
  )[0]?.n;

// AIV-P2-090: the candidate's interview invitation, one per interview and slot, with the signed delete-data link.
describe('Scenario: Send invitation queues one email to the candidate, once per slot', () => {
  const SARA_ID = '0190d4a2-0000-7000-9000-0000000000aa';
  const invitation = (causedBy: string): QueueEmailInput<'interview-invitation'> => ({
    template: 'interview-invitation',
    to: SARA,
    causedBy,
    sender: {
      name: 'Ayesha Perera',
      shortName: 'Ayesha',
      email: 'ayesha.perera@example.com',
      workspace: 'Meridian Talent',
    },
    data: {
      jobTitle: 'Senior AI Engineer',
      firstName: 'Sara',
      round: 2,
      roundName: 'Round 2, evidence defence',
      interviewer: 'Hassan Barakat',
      scheduledAt: new Date('2026-12-03T07:00:00Z'),
      competencies: ['Retrieval and evaluation'],
      interviewUrl: 'https://credalent.example/i/c3ludGhldGljLWxpbmstdG9rZW4',
      meetingTool: null,
      deleteUrl: notifications().deleteUrl(W1, SARA_ID),
    },
  });
  it('a repeat for the same slot queues none: the database refuses it', async () => {
    const slot = uuidv7();
    await confirm(invitation(slot));
    await expect(confirm(invitation(slot))).rejects.toMatchObject({ constraint: 'message_interview_invitation_key' });
    expect(await countCausedBy(slot)).toBe(1);
    // Another slot, or the same slot in another workspace, is another invitation.
    await confirm(invitation(uuidv7()));
    await confirm(invitation(slot), W2);
  });

  it('its footer links to the signed delete-data page, and neither the subject nor a link names Sara', async () => {
    await confirm(invitation(uuidv7()));
    await relayAndConsume();
    const content = acsCalls.at(-1)?.body.content as { subject: string; html: string; plainText: string };
    expect(content.subject).toBe('An update on your application: Senior AI Engineer');
    const token = /https:\/\/credalent\.example\/l\/delete\/([\w-]{92})"/.exec(content.html)?.[1];
    expect(token).toBeDefined();
    const links = [...content.html.matchAll(/href="([^"]+)"/g)].map((m) => m[1] ?? '');
    for (const text of [content.subject, ...links]) {
      expect(text).not.toMatch(/sara|qahtani/i);
      expect(text).not.toContain(SARA_ID);
      expect(text).not.toContain(SARA_ID.replaceAll('-', ''));
    }
  });
});

// AIV-P1-408: the code that confirms a delete-data request, from the workspace, to the address on file.
describe('Scenario: A fresh link asks for confirmation: the code email', () => {
  it('carries the code in its body only: no link to act on, and neither the subject nor a link names the code', async () => {
    await confirm({
      template: 'deletion-code',
      to: SARA,
      causedBy: uuidv7(),
      sender: {
        name: 'Gulf Talent Partners',
        shortName: 'Gulf Talent Partners',
        email: null,
        workspace: 'Gulf Talent Partners',
      },
      data: { code: '048213' },
    });
    await relayAndConsume();
    const content = acsCalls.at(-1)?.body.content as { subject: string; html: string; plainText: string };
    expect(content.subject).toBe('Your code to confirm deleting your data');
    expect(content.plainText).toContain('Your code: *048213*');
    const links = [...content.html.matchAll(/href="([^"]+)"/g)].map((m) => m[1] ?? '');
    expect(links.filter((link) => link.includes('/l/'))).toEqual([]);
    for (const text of [content.subject, ...links]) expect(text).not.toContain('048213');
  });
});

// AIV-P2-091: the interviewer's email with its calendar file, sealed on the row and sent through ACS as an attachment.
describe('Scenario: The attachment is sealed and sent through ACS', () => {
  const INTERVIEW = '0190d4a2-0000-7000-9000-000000000060';
  const scheduled = (): QueueEmailInput<'interview-scheduled'> => ({
    template: 'interview-scheduled',
    to: 'hassan.barakat@example.com',
    causedBy: uuidv7(),
    sender: {
      name: 'Ayesha Perera',
      shortName: 'Ayesha',
      email: 'ayesha.perera@example.com',
      workspace: 'Meridian Talent',
    },
    data: {
      interviewId: INTERVIEW,
      jobTitle: 'Senior AI Engineer',
      round: 2,
      roundName: 'Round 2, evidence defence',
      scheduledAt: new Date('2026-12-03T07:00:00Z'),
      bookedAt: NOW,
      link: `https://credalent.example/app/interviews/${INTERVIEW}`,
      sequence: 0,
    },
  });

  it('stores no readable calendar text, and sends interview.ics as text/calendar in base64', async () => {
    const { messageId } = await confirm(scheduled());
    expect((await row(messageId))?.sealed).not.toContain('VCALENDAR');
    await relayAndConsume();
    const body = acsCalls.at(-1)?.body as {
      content: { subject: string };
      replyTo: { address: string }[];
      attachments: { name: string; contentType: string; contentInBase64: string }[];
    };
    expect(body.content.subject).toBe('Round 2 interview: Senior AI Engineer, 3 December 2026, 11:00 Gulf time');
    expect(body.replyTo[0]?.address).toBe('ayesha.perera@example.com');
    expect(body.attachments.map((a) => [a.name, a.contentType])).toEqual([['interview.ics', 'text/calendar']]);
    const ics = Buffer.from(body.attachments[0]?.contentInBase64 ?? '', 'base64').toString('utf8');
    expect(ics).toContain(`UID:${INTERVIEW}@credalent\r\n`);
    expect(ics).toContain('DTSTART:20261203T070000Z\r\n');
    expect((await row(messageId))?.status).toBe('sent');
  });

  it('a rolled-back schedule queues nothing', async () => {
    const input = scheduled();
    await expect(
      withWorkspace(app, W1, async (tx) => {
        await notifications().queueEmail({ tx, workspaceId: W1 }, input);
        throw new Error('the schedule failed after the email was queued');
      }),
    ).rejects.toThrow('the schedule failed');
    const [left] = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from notifications.message where caused_by = ${input.causedBy}`,
    );
    expect(left?.n).toBe(0);
  });
});

// AIV-P2-075: a send scheduled for "Tomorrow at 09:00, Gulf time". NOW is 10 Nov 2026, 14:00 Gulf time, so it is held
// until 11 Nov 05:00 UTC. The candidates and applications are written as the admin; the re-check reads them as the worker
// does (recheckReads). The decision re-check runs in message-candidates.test.ts, from the web app's own send.
describe('Scenario: A send scheduled for tomorrow at 09:00', () => {
  const JOB = '0190d4a2-0000-7000-8000-0000000000f1';
  const AYESHA = '0190d4a2-0000-7000-8000-0000000000f2';
  const NINE = tomorrowMorning(NOW, 'Asia/Dubai');
  const AFTER_NINE = new Date(NINE.getTime() + 1000);

  /** A synthetic candidate with an application to JOB at `stage`; their person id. */
  const applicant = async (stage: string) => {
    const personId = uuidv7();
    await admin.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic, created_at)
      values (${personId}, ${W1}, 'Synthetic Person', '{}', '{}', true, ${NOW.toISOString()})`);
    await admin.execute(sql`insert into intake.application (id, workspace_id, person_id, job_id, stage, received_at)
      values (${uuidv7()}, ${W1}, ${personId}, ${JOB}, ${stage}, ${NOW.toISOString()})`);
    return personId;
  };
  const schedule = (candidateId: string) =>
    confirm(evidenceRequest({ candidateId, jobId: JOB, notBefore: NINE }) as QueueEmailInput<TemplateName>);

  it('is held until 09:00 Gulf time tomorrow, 05:00 UTC, and nothing is sent now', async () => {
    expect(NINE.toISOString()).toBe('2026-11-11T05:00:00.000Z');
    const { messageId } = await schedule(await applicant('round2_shortlist'));
    const [stored] = await admin.execute<{ send_after: string }>(
      sql`select send_after from notifications.message where id = ${messageId}`,
    );
    expect(new Date(String(stored?.send_after))).toEqual(NINE);
    expect(await relayAndConsume()).toEqual([]);
    expect(acsCalls).toHaveLength(0);
    expect(await relayAndConsume(1, AFTER_NINE)).toEqual(['complete']);
    expect((await row(messageId))?.status).toBe('sent');
    expect(acsCalls).toHaveLength(1);
  });

  // SAFETY: mutation check: removed the stillDue check from sendQueued's claim step -> this test failed (Maria was sent)
  it('a candidate who withdrew before 09:00 gets no email, and the others are sent', async () => {
    const sara = await schedule(await applicant('round2_shortlist'));
    const mariaId = await applicant('round2_shortlist');
    const maria = await schedule(mariaId);
    await admin.execute(sql`update intake.application set stage = 'withdrawn' where person_id = ${mariaId}`);
    await relayAndConsume(1, AFTER_NINE);
    expect((await row(sara.messageId))?.status).toBe('sent');
    expect((await row(maria.messageId))?.status).toBe('cancelled');
    expect(acsCalls.map((call) => call.headers['operation-id'])).toEqual([sara.messageId]);
  });

  it('a candidate who asked for their data to be deleted before 09:00 gets no email', async () => {
    const personId = await applicant('round2_shortlist');
    const { messageId } = await schedule(personId);
    // Their confirmed "Ask us to delete your data" (AIV-P2-090); the person stays on file until erasure (AIV-P3-014).
    await admin.execute(sql`insert into candidates.deletion_request (id, workspace_id, candidate_id, requested_at)
      values (${uuidv7()}, ${W1}, ${personId}, ${NOW.toISOString()})`);
    await relayAndConsume(1, AFTER_NINE);
    expect((await row(messageId))?.status).toBe('cancelled');
    expect(acsCalls).toHaveLength(0);
  });

  it('a redelivered scheduled message sends the email once', async () => {
    const { messageId } = await schedule(await applicant('round2_shortlist'));
    // The copy that finds it sending waits (AIV-P2-242).
    expect((await relayAndConsume(2, AFTER_NINE)).toSorted()).toEqual(['abandon', 'complete']);
    expect((await row(messageId))?.status).toBe('sent');
    expect(acsCalls).toHaveLength(1);
  });

  it('cancelled before it goes, nothing is sent at 09:00 and the cancellation is audited', async () => {
    const candidateId = await applicant('round2_shortlist');
    const { messageId } = await schedule(candidateId);
    // The policy (`candidate.message` on the job) is proven in the unit tests; the app wires workspaces.authorize.
    const cancelling = createNotifications({
      encryptionKey: KEY,
      origin: 'https://credalent.example',
      synthetic: true,
      now: () => NOW,
      cancel: {
        job: async (_ctx, jobId) => ({ jobId }),
        authorize: async () => undefined,
        audit: createAudit(app, () => NOW),
      },
    });
    const cancelled = await withWorkspace(app, W1, (tx) =>
      cancelling.cancelScheduled(
        { tx, workspaceId: W1, userId: AYESHA, role: 'recruiter', status: 'active' },
        messageId,
      ),
    );
    expect(cancelled).toBe(true);
    expect(await relayAndConsume(1, AFTER_NINE)).toEqual(['complete']);
    expect((await row(messageId))?.status).toBe('cancelled');
    expect(acsCalls).toHaveLength(0);
    const entries = await admin.execute<{ actor_id: string; subject_id: string; occurred_at: string; after: unknown }>(
      sql`select actor_id, subject_id, occurred_at, after from audit.entry where action = 'candidate.email_cancelled'`,
    );
    expect([...entries]).toEqual([
      {
        actor_id: AYESHA,
        subject_id: candidateId,
        occurred_at: expect.anything(),
        after: { messageId, jobId: JOB, template: 'evidence-request' },
      },
    ]);
  });
});

// AIV-P1-449: every time an email prints is in the sending workspace's zone, read in its own transaction.
describe('A workspace shows its own time zone in its emails', () => {
  // SAFETY: mutation check: composition's render given defaultTimeZone again -> this test failed ("14:30 Gulf time")
  it('reads "London time" in a London workspace, queued or copied, and "Gulf time" where none is set', async () => {
    const workspaces = createWorkspaces(app, createAudit(app));
    const owner = uuidv7();
    const make = async (name: string) =>
      (
        await workspaces.createWorkspace({
          name,
          company: name,
          hiringFocus: 'AI',
          synthetic: true,
          creatorUserId: owner,
        })
      ).id;
    const [london, gulf] = [await make('Harbour Talent'), await make('Demo Hiring Co')];
    await workspaces.withWorkspace({ userId: owner }, london, (ctx) =>
      workspaces.setTimeZone(ctx, { timeZone: 'Europe/London', reason: 'The team is in London' }),
    );
    const zoned = createNotifications({
      encryptionKey: KEY,
      origin: 'https://credalent.example',
      synthetic: true,
      now: () => NOW,
      timeZone: (ctx) => timeZoneAsSystem(ctx.tx, ctx.workspaceId),
    });
    const sender = { name: 'Layla Haddad', shortName: 'Layla', email: LAYLA, workspace: 'Harbour Talent' };
    const data = {
      jobTitle: 'Senior AI Engineer',
      firstName: 'Sara',
      round: 1,
      roundName: null,
      interviewer: 'Hassan Barakat',
      scheduledAt: new Date('2026-12-03T10:30:00Z'),
      competencies: ['Retrieval and evaluation'],
      interviewUrl: 'https://credalent.example/i/c3ludGhldGljLWxpbmstdG9rZW4',
      meetingTool: null,
      deleteUrl: 'https://credalent.example/l/delete/preview',
    };
    const copied = (workspaceId: string) =>
      withWorkspace(app, workspaceId, (tx) =>
        zoned.renderText({ tx, workspaceId }, 'interview-invitation', data, sender),
      );
    expect(await copied(london)).toContain('10:30 London time');
    expect(await copied(gulf)).toContain('14:30 Gulf time');

    await withWorkspace(app, london, (tx) =>
      zoned.queueEmail(
        { tx, workspaceId: london },
        { template: 'interview-invitation', to: SARA, causedBy: uuidv7(), sender, data },
      ),
    );
    await relayAndConsume();
    const content = acsCalls.at(-1)?.body.content as { plainText: string };
    expect(content.plainText).toContain('10:30 London time');
  });
});

const audit = () => createAudit(app, () => NOW);
const workspaces = () => createWorkspaces(app, audit());
const statusOf = async (messageId: string) => (await row(messageId))?.status;

const HOUR = 3_600_000;
const PIA = '0190d4a2-0000-7000-8000-0000000000a9';

const workspace = async (name: string) =>
  (
    await workspaces().createWorkspace({
      name,
      company: name,
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: uuidv7(),
    })
  ).id;
const change = (workspaceId: string, to: 'suspend' | 'reactivate') =>
  workspaces().changeStatus({ operatorId: PIA, workspaceId, change: to, reason: 'Synthetic: an unpaid invoice' });
const due = async (workspaceId: string, hoursAgo: number, status = 'queued') => {
  const { messageId } = await confirm(evidenceRequest(), workspaceId);
  await admin.execute(
    sql`update notifications.message set status = ${status}, created_at = ${new Date(NOW.getTime() - hoursAgo * HOUR).toISOString()} where id = ${messageId}`,
  );
  return messageId;
};
const sweep = (at = NOW) =>
  createUnsentEmailSweep({
    db: app,
    now: () => at,
    statuses: () => createWorkspaceDirectory(app).listStatuses(),
    reactivatedSince: async (since) =>
      (await audit().listPlatformNews(['workspace.reactivated'], since)).flatMap((e) =>
        e.subject ? [e.subject.id] : [],
      ),
    holding: createHeldMessages(app, () => at).waiting,
  })();

describe('Scenario: The unsent email sweep (AIV-P2-242)', () => {
  beforeEach(async () => {
    await admin.execute(
      sql`update notifications.message set status = 'cancelled' where status in ('queued', 'sending')`,
    );
  });

  // SAFETY: mutation check: `sendQueued` took a `failed` row as sendable -> this test failed (ACS was called)
  it('ends what is due over 24 hours ago, reports it once, and it never reaches the sender', async () => {
    const gulf = await workspace('Gulf Talent Partners');
    const old = [await due(gulf, 25), await due(gulf, 25, 'sending')];
    const recent = await due(gulf, 23, 'sending');
    expect(await sweep()).toEqual({ ended: 2, failed: 0 });
    expect(await sweep()).toEqual({ ended: 0, failed: 0 });
    for (const messageId of old) {
      expect(await statusOf(messageId)).toBe('failed');
      expect(await notDelivered(messageId)).toHaveLength(1);
    }
    expect(await statusOf(recent)).toBe('sending');
    await admin.execute(sql`update notifications.message set status = 'cancelled' where id = ${recent}`);
    // Their EmailQueued.v1 events are still to be delivered.
    await relayAndConsume();
    expect(acsCalls).toHaveLength(0);
  });

  it('leaves the emails that wait on purpose: suspended, just reactivated, or with messages still held', async () => {
    const [suspended, back, holding] = [
      await workspace('Example Retail Group'),
      await workspace('Demo Hiring Co'),
      await workspace('Gulf hiring team'),
    ];
    const waiting = [await due(suspended, 48), await due(back, 48), await due(holding, 48)];
    await change(suspended, 'suspend');
    await change(back, 'suspend');
    await change(back, 'reactivate');
    const held = createHeldMessages(app, () => NOW);
    await held.hold(
      NOTIFICATIONS_QUEUE,
      newEnvelope(EmailQueuedV1, {
        workspaceId: holding,
        payload: { messageId: waiting[2] as string },
        occurredAt: NOW,
      }),
    );
    expect((await sweep()).ended).toBe(0);
    for (const messageId of waiting) expect(await statusOf(messageId)).toBe('queued');
    // 24 hours after its reactivation the workspace is swept like any other; the other two still wait.
    expect((await sweep(new Date(NOW.getTime() + 25 * HOUR))).ended).toBe(1);
    expect(await statusOf(waiting[1] as string)).toBe('failed');
    expect(await statusOf(waiting[0] as string)).toBe('queued');
    expect(await statusOf(waiting[2] as string)).toBe('queued');
  });
});
