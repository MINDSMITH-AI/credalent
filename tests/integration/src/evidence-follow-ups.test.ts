import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, newEnvelope, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, type Delivery } from '@credalent/db/consumer';
import {
  EvidenceRequestFollowUpDueV1,
  EvidenceRequestSentV1,
  portalPath,
  type EvidenceContract,
  type SentRequest,
} from '@credalent/evidence';
import { createEvidence, createFollowUpHandlers, createRequestOutcomeRecorder } from '@credalent/evidence/composition';
import { EmailQueuedV1 } from '@credalent/notifications';
import {
  createEmailHandler,
  createNotifications,
  createReminderQueue,
  emailsForCandidate,
} from '@credalent/notifications/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createHeldMessages, createWorkspaces } from '@credalent/workspaces/composition';
import { inboxTable } from '@credalent/db/outbox';
import { log } from '@credalent/observability';
import { pgSchema } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { setTimeout as sleep } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { recheckReads } from './recheckReads.ts';

// AIV-P1-040 against real PostgreSQL as aivera_app, with a fake clock and an in-memory Service Bus scheduler: the
// follow-up consumer on the evidence queue, through the same createConsumer the worker runs. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';
const OMAR = '0190d4a2-0000-7000-8000-00000000c003';
const SARA = '0190d4a2-0000-7000-8000-00000000c001';
const DANIEL = '0190d4a2-0000-7000-8000-00000000c004';
const ARJUN = '0190d4a2-0000-7000-8000-00000000c005';
const LAYLA = '0190d4a2-0000-7000-8000-00000000c006';
const HUDA = '0190d4a2-0000-7000-8000-00000000c007';
// AIV-P1-170: an applicant whose request email the notifications module reported as not delivered.
const SAMIR = '0190d4a2-0000-7000-8000-00000000c011';
// AIV-P2-163: an applicant sent a copied link who has an email on file.
const NADIA = '0190d4a2-0000-7000-8000-00000000c012';
// AIV-P2-163: an applicant whose recruiter copied the link, sent it on WhatsApp and confirmed "I sent it".
const ANJALI = '0190d4a2-0000-7000-8000-00000000c021';
const JOB = '0190d4a2-0000-7000-8000-000000000b01';
const COST = '0190d4a2-0000-7000-8000-0000000c0e02';
const SENT_ON = new Date('2026-11-10T09:00:00.000Z');
const DAY = 86_400_000;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let audit: AuditContract;
let evidence: EvidenceContract;
let consumer: ReturnType<typeof createConsumer>;
let w1: string;
// Omar's request, reminded twice and quiet after the first scenario.
let omar = '';
let clock = SENT_ON;
const now = () => clock;
/** The in-memory Service Bus: every scheduled message, in order. */
const scheduled: { queue: string; envelope: Envelope; at: Date }[] = [];

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => workspaces.withWorkspace({ userId: ALEX }, w1, fn);

const encryptionKey = randomBytes(32).toString('base64');
const notifications = createNotifications({ encryptionKey, origin: 'https://credalent.example', synthetic: true, now });

/** The request email to the candidate's address on file, sealed with its reminders; `hold`: never sent itself. */
const requestEmail =
  (ctx: WorkspaceContext, candidateId: string, message: string, hold = false) =>
  ({ request, portalToken }: SentRequest) =>
    notifications.queueEmail(
      { tx: ctx.tx, workspaceId: ctx.workspaceId },
      {
        template: 'evidence-request',
        to: `candidate.${candidateId.slice(-4)}@example.com`,
        causedBy: request.id,
        candidateId,
        sender: {
          name: 'Alex Recruiter',
          shortName: 'Alex',
          email: 'alex@example.com',
          workspace: 'Demo hiring',
        },
        data: {
          jobTitle: 'Senior AI Engineer',
          message,
          link: `https://credalent.example${portalPath(portalToken)}`,
          deleteUrl: 'https://credalent.example/l/delete/signed-token',
        },
        hold,
      },
    );

/**
 * A request a person sent on 10 Nov: by email with their follow-up choice, or as a copied link (`link`: no email on
 * file or outbound off; `linkWithEmail`: an email on file, its reminders sealed, AIV-P2-163; `sentIt`: the same, by the
 * link "Copy link" made before the person confirmed "I sent it", whose token is kept in `sealedWith`).
 */
const sealedWith: string[] = [];
const send = async (candidateId: string, how: { followUp: boolean } | 'link' | 'linkWithEmail' | 'sentIt') => {
  await as((ctx) =>
    evidence.recordEvidence(ctx, {
      candidateId,
      source: {
        kind: 'cv',
        label: 'CV',
        url: null,
        blobFileId: null,
        capturedAt: SENT_ON,
        checkedAt: null,
        checkMethod: null,
      },
      items: [
        {
          excerpt: 'cut cost per request by 40%',
          excerptSpan: 'page 2',
          provenance: 'claim',
          strength: 'supporting',
          limit: 'Synthetic limit statement.',
          competencies: [{ jobId: JOB, competencyId: COST, level: 4 }],
        },
      ],
      synthetic: true,
    }),
  );
  const draft = await as((ctx) => evidence.createDraftRequest(ctx, { candidateId, jobId: JOB }));
  const message = 'Hi, could you share a dashboard export?';
  if (how === 'sentIt') {
    const { portalToken } = await as((ctx) => evidence.prepareLink(ctx, draft.id));
    await as((ctx) =>
      evidence.sendRequests(ctx, [
        {
          requestId: draft.id,
          message,
          reason: 'Synthetic: missing evidence',
          followUp: true,
          channel: 'link',
          portalToken,
          sealReminders: (sent) => {
            sealedWith.push(sent.portalToken);
            return requestEmail(ctx, candidateId, message, true)(sent);
          },
        },
      ]),
    );
    sealedWith.push(portalToken);
  } else if (how === 'link' || how === 'linkWithEmail')
    await as((ctx) =>
      evidence.sendRequests(ctx, [
        {
          requestId: draft.id,
          message,
          reason: 'Synthetic: missing evidence',
          followUp: true,
          channel: 'link',
          ...(how === 'linkWithEmail' && { sealReminders: requestEmail(ctx, candidateId, message, true) }),
        },
      ]),
    );
  else
    await as((ctx) =>
      evidence.sendRequest(
        ctx,
        draft.id,
        { message, reason: 'Synthetic: missing evidence', followUp: how.followUp },
        requestEmail(ctx, candidateId, message),
      ),
    );
  return draft.id;
};

const deliver = async (envelope: Envelope) => {
  const settled: string[] = [];
  const delivery: Delivery = {
    body: envelope,
    deliveryCount: 1,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
  };
  await consumer.handle(delivery);
  expect(settled).toEqual(['complete']);
};

/** The relay's delivery of the request's EvidenceRequestSent.v1. */
const sentEvent = (requestId: string, candidateId: string) =>
  newEnvelope(EvidenceRequestSentV1, {
    workspaceId: w1,
    payload: { requestId, candidateId, jobId: JOB },
    occurredAt: clock,
  });

/** A new message for the request's slot: a retried schedule, or one forged past the policy. */
const dueAgain = (requestId: string, slot: number) =>
  newEnvelope(EvidenceRequestFollowUpDueV1, { workspaceId: w1, payload: { requestId, slot }, occurredAt: clock });

/** The request's scheduled slots, oldest first. */
const slotsOf = (requestId: string) =>
  scheduled.filter((s) => (s.envelope.payload as { requestId: string }).requestId === requestId);

/** Moves the clock to the slot's time and delivers it, as Service Bus would. */
const fire = async (slot: { envelope: Envelope; at: Date } | undefined) => {
  if (!slot) throw new Error('no slot scheduled');
  clock = slot.at;
  await deliver(slot.envelope);
};

const emails = async (requestId: string) =>
  (
    await withWorkspace(app, w1, (tx) =>
      tx.execute<{ template: string; recipient_hash: string }>(
        sql`select template, recipient_hash from notifications.message where caused_by = ${requestId} order by created_at, id`,
      ),
    )
  ).map((r) => ({ template: r.template, recipient: r.recipient_hash }));
/** EmailQueued.v1 events written for the request's emails: what the relay hands the sender. */
const queuedEvents = async (requestId: string) =>
  (
    await withWorkspace(app, w1, (tx) =>
      tx.execute<{ n: number }>(
        sql`select count(*)::int as n from notifications.outbox o join notifications.message m on m.id::text = o.payload->>'messageId' where m.caused_by = ${requestId} and o.type = 'EmailQueued.v1'`,
      ),
    )
  )[0]?.n;
const reminders = async (requestId: string) =>
  (await emails(requestId)).filter((e) => e.template === 'evidence-request-reminder').length;
const actions = async (requestId: string) =>
  (await audit.listFor(w1, { type: 'evidence_request', id: requestId })).map((e) => [e.action, e.actor.type, e.after]);

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  audit = createAudit(app, now);
  workspaces = createWorkspaces(app, audit);
  evidence = createEvidence(workspaces, audit, now);
  w1 = (
    await workspaces.createWorkspace({
      name: 'Demo hiring',
      company: 'Demo hiring',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: ALEX,
    })
  ).id;
  consumer = createConsumer({
    db: app,
    queue: 'evidence',
    handlers: createFollowUpHandlers({
      scheduler: {
        schedule: async (queue, envelope, at) => String(scheduled.push({ queue, envelope, at })),
        cancel: async () => undefined,
      },
      ...createReminderQueue({ encryptionKey, now }),
      audit,
      now,
    }),
    now,
  });
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Automatic follow-ups and quiet candidates (AIV-P1-040)', () => {
  it('Scenario: Two reminders, then quiet', async () => {
    clock = SENT_ON;
    const id = await send(OMAR, { followUp: true });
    omar = id;
    await deliver(sentEvent(id, OMAR));
    const [first] = slotsOf(id);
    expect(first).toMatchObject({ queue: 'evidence', at: new Date(SENT_ON.getTime() + 2 * DAY) });
    expect(first?.envelope).toMatchObject({
      type: EvidenceRequestFollowUpDueV1.type,
      payload: { requestId: id, slot: 1 },
    });

    // 12 Nov: the first reminder, to the address the request went to, with the same cause.
    await fire(first);
    const [original, reminder] = await emails(id);
    expect(reminder).toEqual({ template: 'evidence-request-reminder', recipient: original?.recipient });
    // 14 Nov: the second.
    await fire(slotsOf(id)[1]);
    expect(await reminders(id)).toBe(2);
    expect(slotsOf(id)[2]?.at).toEqual(new Date(SENT_ON.getTime() + 6 * DAY));
    // 16 Nov: quiet, with its event, and what My desk shows: "Reminded automatically twice".
    await fire(slotsOf(id)[2]);
    expect(await as((ctx) => evidence.getRequest(ctx, id))).toMatchObject({ status: 'quiet', followUpsSent: 2 });
    expect(await reminders(id)).toBe(2);
    expect(slotsOf(id)).toHaveLength(3);
    const quiet = await withWorkspace(app, w1, (tx) =>
      tx.execute<{ n: number }>(
        sql`select count(*)::int as n from evidence.outbox where type = 'EvidenceRequestQuiet.v1' and payload->>'requestId' = ${id}`,
      ),
    );
    expect(quiet[0]?.n).toBe(1);
    expect(await actions(id)).toEqual([
      ['evidence_request.created', 'user', expect.anything()],
      ['evidence_request.sent', 'user', expect.anything()],
      ['evidence_request.reminded', 'system', { followUpsSent: 1, emailed: true }],
      ['evidence_request.reminded', 'system', { followUpsSent: 2, emailed: true }],
      ['evidence_request.quiet', 'system', { status: 'quiet', followUpsSent: 2 }],
    ]);
  });

  it('Scenario: An answer stops reminders', async () => {
    clock = SENT_ON;
    const id = await send(SARA, { followUp: true });
    await deliver(sentEvent(id, SARA));
    // Sara answers on the portal before the first reminder.
    await withWorkspace(app, w1, (tx) => createRequestOutcomeRecorder(now)(tx, w1, id, 'answered'));
    await fire(slotsOf(id)[0]);
    expect(await reminders(id)).toBe(0);
    expect(slotsOf(id)).toHaveLength(1);
    expect(await as((ctx) => evidence.getRequest(ctx, id))).toMatchObject({ status: 'answered', followUpsSent: 0 });
  });

  // SAFETY: mutation check: `between 0 and 2` removed from request_follow_up_check -> this test failed (count 3 stored)
  it('Scenario: Never more than twice: a third slot sends nothing, and the database refuses a third reminder', async () => {
    // Omar's request was reminded twice. Back to waiting, a slot past the policy still sends nothing.
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update evidence.request set status = 'opened' where id = ${omar}`),
    );
    await deliver(dueAgain(omar, 3));
    expect(() => dueAgain(omar, 4)).toThrow();
    expect(await reminders(omar)).toBe(2);
    expect(await as((ctx) => evidence.getRequest(ctx, omar))).toMatchObject({ status: 'quiet', followUpsSent: 2 });
    for (const change of [sql`follow_up_max_count = 3`, sql`follow_ups_sent = 3`])
      await expect(
        withWorkspace(app, w1, (tx) => tx.execute(sql`update evidence.request set ${change} where id = ${omar}`)),
      ).rejects.toThrow('request_follow_up_check');
  });

  it('Scenario: Follow-up off: no reminder is scheduled; the candidate who goes quiet is still flagged', async () => {
    clock = SENT_ON;
    const id = await send(DANIEL, { followUp: false });
    await deliver(sentEvent(id, DANIEL));
    const [only] = slotsOf(id);
    expect(only?.at).toEqual(new Date(SENT_ON.getTime() + 2 * DAY));
    await fire(only);
    expect(await reminders(id)).toBe(0);
    expect(slotsOf(id)).toHaveLength(1);
    expect(await as((ctx) => evidence.getRequest(ctx, id))).toMatchObject({ status: 'quiet', followUpsSent: 0 });
  });

  // AIV-P2-163: the same slots as an emailed request, with no email to send (no address on file, or outbound off).
  it('Scenario: A link-sent request for a candidate with no email gets no reminder and reads Quiet after the same schedule', async () => {
    clock = SENT_ON;
    const id = await send(LAYLA, 'link');
    await deliver(sentEvent(id, LAYLA));
    await fire(slotsOf(id)[0]);
    await fire(slotsOf(id)[1]);
    expect(await as((ctx) => evidence.getRequest(ctx, id))).toMatchObject({ status: 'sent', followUpsSent: 2 });
    await fire(slotsOf(id)[2]);
    expect(slotsOf(id).map((s) => s.at)).toEqual([2, 4, 6].map((d) => new Date(SENT_ON.getTime() + d * DAY)));
    expect(await emails(id)).toEqual([]);
    expect(await as((ctx) => evidence.getRequest(ctx, id))).toMatchObject({ status: 'quiet', sentChannel: 'link' });
    expect((await actions(id)).slice(2)).toEqual([
      ['evidence_request.reminded', 'system', { followUpsSent: 1, emailed: false }],
      ['evidence_request.reminded', 'system', { followUpsSent: 2, emailed: false }],
      ['evidence_request.quiet', 'system', { status: 'quiet', followUpsSent: 2 }],
    ]);
  });

  it('Scenario: A link-sent request is reminded and then goes quiet (AIV-P2-163)', async () => {
    clock = SENT_ON;
    const id = await send(NADIA, 'linkWithEmail');
    // The request email is held: sealed for its reminders, never sent itself, and never on the candidate's timeline.
    expect(await emails(id)).toEqual([{ template: 'evidence-request', recipient: expect.any(String) }]);
    expect(await queuedEvents(id)).toBe(0);
    expect(await withWorkspace(app, w1, (tx) => emailsForCandidate({ tx, workspaceId: w1 }, NADIA))).toEqual([]);
    await deliver(sentEvent(id, NADIA));
    await fire(slotsOf(id)[0]);
    await fire(slotsOf(id)[1]);
    expect(await reminders(id)).toBe(2);
    expect(await queuedEvents(id)).toBe(2);
    await fire(slotsOf(id)[2]);
    const open = await as((ctx) => evidence.listOpenRequests(ctx, JOB));
    expect(open.find((r) => r.id === id)).toMatchObject({ status: 'quiet', state: 'quiet' });
    expect((await actions(id)).slice(2)).toEqual([
      ['evidence_request.reminded', 'system', { followUpsSent: 1, emailed: true }],
      ['evidence_request.reminded', 'system', { followUpsSent: 2, emailed: true }],
      ['evidence_request.quiet', 'system', { status: 'quiet', followUpsSent: 2 }],
    ]);
    // 30 days after the send its link stops opening: the chip reads Expired on every read, from the stored expiry.
    clock = new Date(SENT_ON.getTime() + 30 * DAY);
    expect((await as((ctx) => evidence.listOpenRequests(ctx, JOB))).find((r) => r.id === id)).toMatchObject({
      state: 'expired',
      expiresAt: clock,
    });
    expect(await as((ctx) => evidence.getOpenRequest(ctx, NADIA, JOB))).toMatchObject({ state: 'expired' });
    clock = new Date(clock.getTime() - 1);
    expect(await as((ctx) => evidence.getOpenRequest(ctx, NADIA, JOB))).toMatchObject({ state: 'quiet' });
  });

  // Scenario "A link-sent request is reminded and then goes quiet", through "Copy link" and "I sent it" (AIV-P2-163).
  it('Scenario: Copy link, then "I sent it", with an email on file: reminded twice with the link she was sent, then Quiet', async () => {
    clock = SENT_ON;
    sealedWith.length = 0;
    const id = await send(ANJALI, 'sentIt');
    // The held email's reminders carry the very link the person copied and sent.
    const [sealed, copied] = sealedWith;
    expect(sealed).toBe(copied);
    expect(await queuedEvents(id)).toBe(0);
    await deliver(sentEvent(id, ANJALI));
    await fire(slotsOf(id)[0]);
    await fire(slotsOf(id)[1]);
    expect(await reminders(id)).toBe(2);
    expect(await queuedEvents(id)).toBe(2);
    await fire(slotsOf(id)[2]);
    expect(await as((ctx) => evidence.getOpenRequest(ctx, ANJALI, JOB))).toMatchObject({
      status: 'quiet',
      sentChannel: 'link',
      state: 'quiet',
    });
  });

  // SAFETY: mutation check: `eq(request.followUpsSent, slot - 1)` removed from markFollowUp -> this test failed (2 reminders)
  it('Scenario: Duplicate scheduled message: one reminder email', async () => {
    clock = SENT_ON;
    const id = await send(ARJUN, { followUp: true });
    await deliver(sentEvent(id, ARJUN));
    const slot = slotsOf(id)[0];
    await fire(slot);
    // The same message again (the inbox), and a second message for the same slot (a retried schedule).
    await fire(slot);
    await deliver(dueAgain(id, 1));
    expect(await reminders(id)).toBe(1);
    expect(await as((ctx) => evidence.getRequest(ctx, id))).toMatchObject({ followUpsSent: 1 });
  });

  // SAFETY: mutation check: the `if (!emailed)` return removed from followUpDue -> this test failed (slot 2 scheduled)
  it('An email that was not delivered (AIV-P1-170) gets no reminder and ends the chain: never flagged quiet', async () => {
    clock = SENT_ON;
    const id = await send(HUDA, { followUp: true });
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update notifications.message set status = 'bounced' where caused_by = ${id}`),
    );
    await deliver(sentEvent(id, HUDA));
    await fire(slotsOf(id)[0]);
    expect(await reminders(id)).toBe(0);
    expect((await actions(id)).at(-1)).toEqual([
      'evidence_request.reminded',
      'system',
      { followUpsSent: 1, emailed: false },
    ]);
    expect(slotsOf(id)).toHaveLength(1);
    expect(await as((ctx) => evidence.getRequest(ctx, id))).toMatchObject({ status: 'sent' });
  });

  // SAFETY: mutation check: `|| found.deliveryFailedAt` removed from followUpDue -> this test failed (flagged quiet)
  it('A request recorded "Not delivered" (AIV-P1-170) is never flagged quiet, even with follow-up off', async () => {
    clock = SENT_ON;
    const id = await send(SAMIR, { followUp: false });
    await withWorkspace(app, w1, (tx) =>
      tx.execute(
        sql`update evidence.request set delivery_failure = 'bounced', delivery_failed_at = ${SENT_ON.toISOString()} where id = ${id}`,
      ),
    );
    await deliver(sentEvent(id, SAMIR));
    await fire(slotsOf(id)[0]);
    expect(await as((ctx) => evidence.getRequest(ctx, id))).toMatchObject({
      status: 'sent',
      deliveryFailure: 'bounced',
    });
    expect((await actions(id)).map(([action]) => action)).not.toContain('evidence_request.quiet');
  });
});

const status = (value: 'active' | 'suspended') =>
  admin.execute(sql`update workspaces.workspace set status = ${value} where id = ${w1}`);
const emailQueued = async (requestId: string) => {
  const [row] = await withWorkspace(app, w1, (tx) =>
    tx.execute<{ messageId: string }>(
      sql`select id::text as "messageId" from notifications.message where caused_by = ${requestId} and status = 'queued' order by created_at limit 1`,
    ),
  );
  return newEnvelope(EmailQueuedV1, {
    workspaceId: w1,
    payload: { messageId: row?.messageId ?? '' },
    occurredAt: clock,
  });
};
const heldIn = async (workspaceId: string) =>
  (
    await withWorkspace(app, workspaceId, (tx) =>
      tx.execute<{ n: number }>(sql`select count(*)::int as n from workspaces.held_message`),
    )
  )[0]?.n;

describe('Feature: Suspend a workspace, the worker (AIV-P2-037)', () => {
  const [TAREK, MAYA, IMRAN, RANA, SARAH] = [1, 2, 3, 4, 5].map((n) => `0190d4a2-0000-7000-8000-00000000c10${n}`) as [
    string,
    string,
    string,
    string,
    string,
  ];
  const AiAsked = { type: 'AssessmentProbe.v1', payload: z.strictObject({ requestId: z.uuid() }) };
  const ai = vi.fn<() => Promise<void>>(async () => undefined);
  const acs = vi.fn<typeof fetch>(async () => new Response('{}', { status: 202 }));
  let held: ReturnType<typeof createHeldMessages>;
  let workers: Record<string, ReturnType<typeof createConsumer>>;

  beforeAll(() => {
    held = createHeldMessages(app, now);
    const worker = (queue: string, handlers: Parameters<typeof createConsumer>[0]['handlers']) =>
      createConsumer({ db: app, queue, handlers, now, pause: held });
    workers = {
      evidence: worker(
        'evidence',
        createFollowUpHandlers({
          scheduler: {
            schedule: async (queue, envelope, at) => String(scheduled.push({ queue, envelope, at })),
            cancel: async () => undefined,
          },
          ...createReminderQueue({ encryptionKey, now }),
          audit,
          now,
        }),
      ),
      notifications: worker('notifications', [
        createEmailHandler({
          encryptionKey,
          now,
          acs: {
            endpoint: 'https://acs.example',
            senderAddress: 'no-reply@example.com',
            token: async () => 't',
            fetch: acs,
          },
          recheck: {
            ...recheckReads,
            person: async () => true,
            records: async (_tx, _workspaceId, personId) => [personId],
            stage: async () => null,
            jobStage: async () => null,
          },
        }),
      ]),
      assessment: worker('assessment', [
        { event: AiAsked, inbox: inboxTable(pgSchema('assessment')), consumer: 'assessment.probe', run: ai },
      ]),
    };
  });

  /** Delivers to a queue's consumer; a held message is completed, so it uses no delivery and never dead-letters. */
  const to = async (queue: string, envelope: Envelope) => {
    const settled: string[] = [];
    await workers[queue]?.handle({
      body: envelope,
      deliveryCount: 1,
      complete: async () => void settled.push('complete'),
      abandon: async () => void settled.push('abandon'),
      deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
    });
    expect(settled).toEqual(['complete']);
  };
  const release = async () => {
    const released: { queue: string; envelope: Envelope }[] = [];
    await held.release(w1, async (queue, envelope) => void released.push({ queue, envelope }), 100);
    return released;
  };
  // SAFETY: mutation check: the consumer ran a non-exempt handler while paused -> this test failed
  // SAFETY: mutation check: `release` no longer checked the workspace is active -> this test failed
  // SAFETY: mutation check: followUpDue's day-late rule removed -> this test failed (a reminder went)
  // SAFETY: mutation check: held_message's policy made `USING (true)` (migration 0040) -> this test failed
  it('Scenario: Worker jobs stop for a suspended workspace, and each held piece runs once after reactivation', async () => {
    clock = SENT_ON;
    const id = await send(TAREK, { followUp: true });
    await to('evidence', sentEvent(id, TAREK));
    const asked = newEnvelope(AiAsked, { workspaceId: w1, payload: { requestId: id }, occurredAt: clock });
    const email = await emailQueued(id);
    const [first] = slotsOf(id);
    await status('suspended');
    const logged = vi.spyOn(log, 'info');
    clock = first?.at ?? clock;
    await to('evidence', first?.envelope as Envelope);
    await to('notifications', email);
    await to('assessment', asked);
    // A second copy of a held message is held once.
    await to('assessment', asked);
    expect(acs).not.toHaveBeenCalled();
    expect(ai).not.toHaveBeenCalled();
    expect(await reminders(id)).toBe(0);
    expect(await heldIn(w1)).toBe(3);
    // The unsent email sweep leaves a workspace alone while anything of it is held (AIV-P2-242).
    expect(await held.waiting(w1)).toBe(true);
    expect(await held.waiting(HUDA)).toBe(false);
    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({ 'credalent.worker.outcome': 'workspace_suspended' }),
      'message held',
    );
    logged.mockRestore();
    // Another workspace's transaction reads none of it (row-level security, with no filter).
    expect(await heldIn(HUDA)).toBe(0);
    // Past the queue's 14-day time to live it is all still there, and nothing goes back while suspended.
    clock = new Date(SENT_ON.getTime() + 21 * DAY);
    expect(await release()).toEqual([]);
    expect(await heldIn(w1)).toBe(3);

    await status('active');
    const released = await release();
    expect(released.map((r) => r.queue).toSorted()).toEqual(['assessment', 'evidence', 'notifications']);
    expect(await heldIn(w1)).toBe(0);
    for (const { queue, envelope } of [...released, ...released]) await to(queue, envelope);
    expect(ai).toHaveBeenCalledTimes(1);
    // The request's own email goes; the reminder that fell due weeks ago does not, and no further one follows.
    expect(acs).toHaveBeenCalledTimes(1);
    expect(await reminders(id)).toBe(0);
    expect(slotsOf(id)).toHaveLength(1);
    expect(await as((ctx) => evidence.getRequest(ctx, id))).toMatchObject({ status: 'quiet', followUpsSent: 0 });
  });

  it('a request closed while its reminder was held gets nothing after reactivation', async () => {
    clock = SENT_ON;
    const id = await send(MAYA, { followUp: true });
    await to('evidence', sentEvent(id, MAYA));
    await status('suspended');
    clock = new Date(SENT_ON.getTime() + 2 * DAY);
    await to('evidence', slotsOf(id)[0]?.envelope as Envelope);
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update evidence.request set status = 'closed' where id = ${id}`),
    );
    await status('active');
    for (const { queue, envelope } of await release()) await to(queue, envelope);
    expect(await reminders(id)).toBe(0);
    expect(await as((ctx) => evidence.getRequest(ctx, id))).toMatchObject({ status: 'closed' });
  });

  // SAFETY: mutation check: `release` counted a row sent before sending it -> this test failed
  // SAFETY: mutation check: `releaseAll` rethrew a workspace's failure -> this test failed
  it('sends held work with nothing open, sends it again after a crash and runs it once, and one failure stops no other', async () => {
    const other = (
      await workspaces.createWorkspace({
        name: 'Gulf hiring team',
        company: 'Gulf hiring team',
        hiringFocus: 'AI',
        synthetic: true,
        creatorUserId: crypto.randomUUID(),
      })
    ).id;
    const asked = newEnvelope(AiAsked, {
      workspaceId: w1,
      payload: { requestId: crypto.randomUUID() },
      occurredAt: clock,
    });
    await status('suspended');
    await to('assessment', asked);
    await status('active');
    ai.mockClear();
    // The message reaches the queue, then the worker dies before the held row is deleted.
    // As the worker's side pool: one connection, which sending must not be holding.
    const single = createDb(urlFor('aivera_app'), { max: 1 });
    await expect(
      createHeldMessages(single, now).release(
        w1,
        async (queue, envelope) => {
          await Promise.race([
            single.execute(sql`select 1`),
            sleep(2_000).then(() => Promise.reject(new Error('the only connection is taken'))),
          ]);
          await to(queue, envelope);
          throw new Error('the worker stopped');
        },
        100,
      ),
    ).rejects.toThrow('the worker stopped');
    await single.$client.end();
    expect(await heldIn(w1)).toBe(1);

    await held.hold('assessment', { ...asked, id: crypto.randomUUID(), workspaceId: other });
    const failed: string[] = [];
    const released = await held.releaseAll(
      [other, w1],
      async (queue, envelope) => {
        if (envelope.workspaceId === other) throw new Error('bus refused');
        await to(queue, envelope);
      },
      100,
      (workspaceId) => failed.push(workspaceId),
    );
    expect(failed).toEqual([other]);
    expect(released).toBe(1);
    expect(await heldIn(w1)).toBe(0);
    expect(await heldIn(other)).toBe(1);
    expect(ai).toHaveBeenCalledTimes(1);
  });

  // SAFETY: mutation check: `hold` back to onConflictDoNothing -> this test failed (no row left)
  // SAFETY: mutation check: `release` deleted without comparing `xmin` -> this test failed
  it('a suspension landing between the send and the delete keeps the work, and it runs once later', async () => {
    const asked = newEnvelope(AiAsked, {
      workspaceId: w1,
      payload: { requestId: crypto.randomUUID() },
      occurredAt: clock,
    });
    await status('suspended');
    await to('assessment', asked);
    await status('active');
    ai.mockClear();
    await held.release(
      w1,
      async (queue, envelope) => {
        await status('suspended');
        // The same instant as the first hold: the row must still read as changed.
        await to(queue, envelope);
      },
      100,
    );
    expect(await heldIn(w1)).toBe(1);
    expect(ai).not.toHaveBeenCalled();
    await status('active');
    for (const { queue, envelope } of await release()) await to(queue, envelope);
    expect(await heldIn(w1)).toBe(0);
    expect(ai).toHaveBeenCalledTimes(1);
  });

  // Duplicate detection (a later tier) would drop a second send under the same message id.
  // SAFETY: mutation check: `releaseSender` scheduled without the retry, so under the event's id -> this test failed
  it('gives each release of one held message its own message id, and the work still runs once', async () => {
    // By computed path: the integration typecheck does not follow into the worker app.
    const { createScheduler, releaseSender } = (await import(
      join(import.meta.dirname, '../../../apps/backend/worker/src/serviceBus.ts')
    )) as {
      createScheduler: (senderFor: (queue: string) => unknown) => unknown;
      releaseSender: (scheduler: unknown, now: () => Date) => Parameters<typeof held.release>[1];
    };
    const onBus: { messageId: string; body: Envelope }[] = [];
    const onto = releaseSender(
      createScheduler(() => ({
        scheduleMessages: async (message: (typeof onBus)[number]) => (onBus.push(message), [onBus.length]),
      })),
      now,
    );
    const asked = newEnvelope(AiAsked, {
      workspaceId: w1,
      payload: { requestId: crypto.randomUUID() },
      occurredAt: clock,
    });
    await status('suspended');
    await to('assessment', asked);
    await status('active');
    ai.mockClear();
    const stops: typeof onto = async (queue, envelope) => {
      await onto(queue, envelope);
      throw new Error('the worker stopped');
    };
    await expect(held.release(w1, stops, 100)).rejects.toThrow('the worker stopped');
    clock = new Date(clock.getTime() + 60_000);
    await held.release(w1, onto, 100);
    expect(onBus.map((m) => m.body.id)).toEqual([asked.id, asked.id]);
    expect(new Set(onBus.map((m) => m.messageId)).size).toBe(2);
    for (const { body } of onBus) await to('assessment', body);
    expect(ai).toHaveBeenCalledTimes(1);
  });

  // SAFETY: mutation check: stillDue no longer asked `requestAsks` for a reminder -> both cases failed
  it.each(['answered', 'closed'])('a reminder held in the queue is not sent once its request is %s', async (after) => {
    clock = SENT_ON;
    const id = await send(after === 'answered' ? RANA : SARAH, { followUp: true });
    await to('evidence', sentEvent(id, after === 'answered' ? RANA : SARAH));
    clock = slotsOf(id)[0]?.at ?? clock;
    await to('evidence', slotsOf(id)[0]?.envelope as Envelope);
    const [row] = await withWorkspace(app, w1, (tx) =>
      tx.execute<{ messageId: string }>(sql`select id::text as "messageId" from notifications.message
        where caused_by = ${id} and template = 'evidence-request-reminder' and status = 'queued'`),
    );
    await status('suspended');
    await to(
      'notifications',
      newEnvelope(EmailQueuedV1, { workspaceId: w1, payload: { messageId: row?.messageId ?? '' }, occurredAt: clock }),
    );
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update evidence.request set status = ${after} where id = ${id}`),
    );
    await status('active');
    acs.mockClear();
    for (const { queue, envelope } of await release()) await to(queue, envelope);
    expect(acs).not.toHaveBeenCalled();
    const [sent] = await withWorkspace(app, w1, (tx) =>
      tx.execute<{ status: string }>(sql`select status from notifications.message where id = ${row?.messageId}`),
    );
    expect(sent?.status).toBe('cancelled');
  });

  // SAFETY: mutation check: the email handler ignored SENT_WHILE_PAUSED -> this test failed
  it("a candidate's own deletion code is still sent while the workspace is suspended", async () => {
    clock = SENT_ON;
    const id = await send(IMRAN, { followUp: false });
    const email = await emailQueued(id);
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update notifications.message set template = 'deletion-code' where caused_by = ${id}`),
    );
    await status('suspended');
    acs.mockClear();
    await to('notifications', email);
    expect(acs).toHaveBeenCalledTimes(1);
    expect(await heldIn(w1)).toBe(0);
    await status('active');
  });
});
