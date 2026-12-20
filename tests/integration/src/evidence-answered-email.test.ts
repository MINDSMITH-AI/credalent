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
import { EvidenceRequestAnsweredV1, type EvidenceContract } from '@credalent/evidence';
import { createEvidence, readRequestSenderAsSystem } from '@credalent/evidence/composition';
import type { IdentityContract } from '@credalent/identity';
import { createIdentity } from '@credalent/identity/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs, readJobAsSystem } from '@credalent/jobs/composition';
import { createAnsweredEmailHandler, createNotifications } from '@credalent/notifications/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces, recruitsAsSystem, workspaceNameAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-163 scope 6 against real PostgreSQL as aivera_app: a candidate's EvidenceRequestAnswered.v1 emails the member
// who sent the request, once per request, through the same createConsumer the worker runs on the evidence queue, with
// the worker's own reads. Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const ISSUER = 'https://tenant.ciamlogin.credalent.example/v2.0';

const SARA = '0190d4a2-0000-7000-8000-00000000c001';
const OMAR = '0190d4a2-0000-7000-8000-00000000c003';
const KARIM = '0190d4a2-0000-7000-8000-00000000c009';
const COST = '0190d4a2-0000-7000-8000-0000000c0e02';
const NOW = new Date('2026-12-20T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let identity: IdentityContract;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let evidence: EvidenceContract;
let consumer: ReturnType<typeof createConsumer>;
let meridian: string;
let gulf: string;
let ayesha: string;
let noor: string;
let zaid: string;
const job: Record<string, string> = {};

const now = () => NOW;
const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const notifications = createNotifications({
  encryptionKey: randomBytes(32).toString('base64'),
  origin: 'https://credalent.example',
  synthetic: true,
  now,
});

const newUser = (n: number, displayName: string, email: string) =>
  identity
    .upsertUserFromIdToken({ issuer: ISSUER, subject: `s-${n}`, email, emailVerified: true, displayName })
    .then((u) => u.id);

/** A request `userId` drafted and sent as a copied link (so no candidate email is queued), with one claim to ask about. */
async function sentRequest(userId: string, workspaceId: string, candidateId: string) {
  const jobId = job[workspaceId] ?? '';
  await as(userId, workspaceId, (ctx) =>
    evidence.recordEvidence(ctx, {
      candidateId,
      source: {
        kind: 'cv',
        label: 'CV',
        url: null,
        blobFileId: null,
        capturedAt: NOW,
        checkedAt: null,
        checkMethod: null,
      },
      items: [
        {
          excerpt: 'built a Gulf Arabic evaluation set',
          excerptSpan: 'page 1',
          provenance: 'claim',
          strength: 'supporting',
          limit: 'Synthetic limit statement.',
          competencies: [{ jobId, competencyId: COST, level: 4 }],
        },
      ],
      synthetic: true,
    }),
  );
  const draft = await as(userId, workspaceId, (ctx) => evidence.createDraftRequest(ctx, { candidateId, jobId }));
  await as(userId, workspaceId, (ctx) =>
    evidence.sendRequests(ctx, [
      {
        requestId: draft.id,
        message: 'Could you share the evaluation set?',
        reason: 'Synthetic: missing evidence',
        followUp: false,
        channel: 'link',
      },
    ]),
  );
  return { requestId: draft.id, candidateId, jobId };
}

const answered = (workspaceId: string, payload: { requestId: string; candidateId: string; jobId: string }) =>
  newEnvelope(EvidenceRequestAnsweredV1, { workspaceId, payload, occurredAt: NOW });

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

/** The answer emails the request caused, in its workspace. */
const answerEmails = (workspaceId: string, requestId: string) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute<{ status: string }>(
      sql`select status from notifications.message where template = 'evidence-request-answered' and caused_by = ${requestId}`,
    ),
  );
const queuedTo = (workspaceId: string, requestId: string, to: string) =>
  withWorkspace(app, workspaceId, (tx) => notifications.hasQueued({ tx, workspaceId }, requestId, to));

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  identity = createIdentity(app, { trustedIssuer: ISSUER });
  audit = createAudit(app, now);
  workspaces = createWorkspaces(app, audit, now);
  jobs = createJobs(workspaces, audit, now);
  evidence = createEvidence(workspaces, audit, now);
  ayesha = await newUser(1, 'Ayesha Perera', 'ap@example.com');
  noor = await newUser(2, 'Noor Haddad', 'noor.haddad@example.com');
  zaid = await newUser(3, 'Zaid Recruiter', 'zaid@example.com');
  const create = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  meridian = await create('Meridian Talent', ayesha);
  gulf = await create('Gulf Talent Partners', zaid);
  await withWorkspace(app, meridian, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${meridian}, ${noor}, 'recruiter', 'active')`,
    ),
  );
  for (const [workspaceId, userId] of [
    [meridian, ayesha],
    [gulf, zaid],
  ] as const)
    job[workspaceId] = (
      await as(userId, workspaceId, (ctx) =>
        jobs.createJob(ctx, {
          title: 'Senior AI Engineer',
          jobType: 'ai_llm_engineering',
          description: 'Senior AI Engineer, synthetic demo job.',
          hiringOwnerUserId: null,
          synthetic: true,
        }),
      )
    ).id;
  // The worker's wiring (apps/backend/worker/src/main.ts), on the evidence queue.
  consumer = createConsumer({
    db: app,
    queue: 'evidence',
    handlers: [
      createAnsweredEmailHandler({
        event: EvidenceRequestAnsweredV1,
        notifications,
        origin: 'https://credalent.example',
        sender: readRequestSenderAsSystem,
        recruits: recruitsAsSystem,
        email: async (tx, userId) => (await identity.getUser(userId, { tx }))?.email ?? null,
        jobTitle: async (tx, workspaceId, jobId) => (await readJobAsSystem(tx, workspaceId, jobId))?.title ?? null,
        workspaceName: workspaceNameAsSystem,
      }),
    ] as Parameters<typeof createConsumer>[0]['handlers'],
    now,
  });
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Tell the recruiter when a candidate answers (AIV-P2-163)', () => {
  let sara: Awaited<ReturnType<typeof sentRequest>>;
  let first: Envelope;

  it('Scenario: Sara answers, and Ayesha, who sent the request, gets exactly one email', async () => {
    sara = await sentRequest(ayesha, meridian, SARA);
    first = answered(meridian, sara);
    await deliver(first);
    expect(await answerEmails(meridian, sara.requestId)).toEqual([{ status: 'queued' }]);
    expect(await queuedTo(meridian, sara.requestId, 'ap@example.com')).toBe(true);
    expect(await queuedTo(meridian, sara.requestId, 'noor.haddad@example.com')).toBe(false);
  });

  it('a redelivered event queues nothing more', async () => {
    await deliver(first);
    expect(await answerEmails(meridian, sara.requestId)).toHaveLength(1);
  });

  it('a second answer to the same request emails nothing more', async () => {
    // SAFETY: mutation check: removed the statusesByCause check in createAnsweredEmailHandler -> this test failed
    await deliver(answered(meridian, sara));
    expect(await answerEmails(meridian, sara.requestId)).toHaveLength(1);
  });

  it('the database refuses a second answer email for one request, as two racing answers would queue', async () => {
    // SAFETY: mutation check: dropped message_evidence_request_answered_key from the migration -> this test failed
    await expect(
      withWorkspace(app, meridian, (tx) =>
        notifications.queueEmail(
          { tx, workspaceId: meridian },
          {
            template: 'evidence-request-answered',
            to: 'ap@example.com',
            causedBy: sara.requestId,
            sender: { name: 'Credalent', shortName: 'Credalent', email: null, workspace: 'Meridian Talent' },
            data: { jobTitle: 'Senior AI Engineer', link: 'https://credalent.example/app/candidates' },
          },
        ),
      ),
    ).rejects.toMatchObject({ code: '23505', constraint: 'message_evidence_request_answered_key' });
    expect(await answerEmails(meridian, sara.requestId)).toHaveLength(1);
  });

  it('a sender who left the workspace is not emailed, and the event completes without an error', async () => {
    const omar = await sentRequest(noor, meridian, OMAR);
    await as(ayesha, meridian, (ctx) => workspaces.removeMember(ctx, noor));
    // SAFETY: mutation check: removed the recruits check in createAnsweredEmailHandler -> this test failed
    await deliver(answered(meridian, omar));
    expect(await answerEmails(meridian, omar.requestId)).toEqual([]);
  });

  it("another workspace's event never emails this workspace's members", async () => {
    const karim = await sentRequest(zaid, gulf, KARIM);
    // Meridian's request named in Gulf's event: read in Gulf's transaction, it is not found, so no one is emailed.
    const forged = { ...sara, requestId: (await sentRequest(ayesha, meridian, KARIM)).requestId };
    await deliver(answered(gulf, forged));
    expect(await answerEmails(meridian, forged.requestId)).toEqual([]);
    expect(await answerEmails(gulf, forged.requestId)).toEqual([]);
    // Gulf's own answer reaches Gulf's recruiter only, and Meridian cannot read it.
    await deliver(answered(gulf, karim));
    expect(await queuedTo(gulf, karim.requestId, 'zaid@example.com')).toBe(true);
    expect(await answerEmails(meridian, karim.requestId)).toEqual([]);
  });
});
