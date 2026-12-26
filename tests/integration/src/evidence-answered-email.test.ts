import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { EvidenceContract, EvidencePortal } from '@credalent/evidence';
import { createEvidence, createEvidencePortal } from '@credalent/evidence/composition';
import type { IdentityContract } from '@credalent/identity';
import { createIdentity } from '@credalent/identity/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs, readJobTitleAsSystem } from '@credalent/jobs/composition';
import { createAnswerNotice, createNotifications } from '@credalent/notifications/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import {
  createWorkspaces,
  recruitsAsSystem,
  workspaceActiveAsSystem,
  workspaceNameAsSystem,
} from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-163 scope 6 against real PostgreSQL as aivera_app: the candidate's send on the portal emails the member who
// created the request, once, through the portal and the reads the web app wires (apps/web/src/server/portal.ts).
// Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const ISSUER = 'https://tenant.ciamlogin.credalent.example/v2.0';

const SARA = '0190d4a2-0000-7000-8000-00000000c001';
const OMAR = '0190d4a2-0000-7000-8000-00000000c003';
const KARIM = '0190d4a2-0000-7000-8000-00000000c009';
const LAYLA = '0190d4a2-0000-7000-8000-00000000c006';
const HUDA = '0190d4a2-0000-7000-8000-00000000c007';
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

/** The notice as the web app wires it; `recruits` replaceable to make it fail. */
const notice = (recruits: typeof recruitsAsSystem = recruitsAsSystem) =>
  createAnswerNotice({
    notifications,
    origin: 'https://credalent.example',
    recruits,
    email: async (tx, userId) => (await identity.getUser(userId, { tx }))?.email ?? null,
    jobTitle: readJobTitleAsSystem,
    workspaceName: workspaceNameAsSystem,
  });

/** The candidate portal as the web app builds it, telling the request's sender through `onAnswered`. */
const portal = (onAnswered = notice()): EvidencePortal =>
  createEvidencePortal({
    db: app,
    readPerson: async () => ({ displayName: 'Sara Al Qahtani', unnamed: false, emails: [], phones: [] }),
    readJobTitle: async () => 'Senior AI Engineer',
    readCompetencies: async () => [{ id: COST, name: 'Cost and reliability' }],
    cleanPortalFile: async () => false,
    workspaceActive: workspaceActiveAsSystem,
    deletePortalFiles: async () => 0,
    audit,
    onAnswered,
    now,
  });

/** A request `userId` created and sent as a copied link, asking about one claim, and its link's token. */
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
          excerpt: 'cut cost per request by 40%',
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
  const [sent] = await as(userId, workspaceId, (ctx) =>
    evidence.sendRequests(ctx, [
      {
        requestId: draft.id,
        message: 'Could you share a dashboard export?',
        reason: 'Synthetic: missing evidence',
        followUp: false,
        channel: 'link',
      },
    ]),
  );
  return { requestId: draft.id, candidateId, jobId, token: sent?.portalToken ?? '' };
}

/** The candidate sends: "I'd rather discuss it in the interview" for the one item, which answers the request. */
const answer = (token: string, via = portal()) =>
  via.saveAnswers(token, [{ competencyId: COST, link: null, fileId: null, interview: true, note: null }], true);

/** The answer emails the request caused, in its workspace. */
const answerEmails = (workspaceId: string, requestId: string) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute<{ status: string }>(
      sql`select status from notifications.message where template = 'evidence-request-answered' and caused_by = ${requestId}`,
    ),
  );
const queuedTo = (workspaceId: string, requestId: string, to: string) =>
  withWorkspace(app, workspaceId, (tx) => notifications.hasQueued({ tx, workspaceId }, requestId, to));
const statusOf = async (userId: string, workspaceId: string, requestId: string) =>
  (await as(userId, workspaceId, (ctx) => evidence.getRequest(ctx, requestId)))?.status;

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
  // This email is the single one, which a member gets with "One email at 09:00" off (AIV-P2-182; it is on by default).
  for (const [workspaceId, userId] of [
    [meridian, ayesha],
    [meridian, noor],
    [gulf, zaid],
  ] as const)
    await admin.execute(sql`insert into notifications.choice (workspace_id, user_id, app_off, email_off, quiet, digest,
        updated_at) values (${workspaceId}, ${userId}, '{}', '{candidates,news}', false, false, now())`);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Tell the recruiter when a candidate answers (AIV-P2-163)', () => {
  let sara: Awaited<ReturnType<typeof sentRequest>>;

  it('Scenario: Sara sends her answers, and Ayesha, who sent the request, gets exactly one email', async () => {
    sara = await sentRequest(ayesha, meridian, SARA);
    // Opening the link answers nothing, so it emails no one.
    await portal().openPortal(sara.token);
    expect(await answerEmails(meridian, sara.requestId)).toEqual([]);
    expect(await answer(sara.token)).toBe('sent');
    expect(await answerEmails(meridian, sara.requestId)).toEqual([{ status: 'queued' }]);
    expect(await queuedTo(meridian, sara.requestId, 'ap@example.com')).toBe(true);
    expect(await queuedTo(meridian, sara.requestId, 'noor.haddad@example.com')).toBe(false);
  });

  it('sending again, or the notice running again, emails nothing more', async () => {
    expect(await answer(sara.token)).toBe('answered');
    await withWorkspace(app, meridian, (tx) =>
      notice()(tx, { workspaceId: meridian, id: sara.requestId, ...sara, requestedBy: ayesha }),
    );
    expect(await answerEmails(meridian, sara.requestId)).toHaveLength(1);
  });

  it('the database refuses a second answer email for one request', async () => {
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

  it("a sender who left the workspace is not emailed, and the candidate's answers are kept", async () => {
    const omar = await sentRequest(noor, meridian, OMAR);
    await as(ayesha, meridian, (ctx) => workspaces.removeMember(ctx, noor));
    // SAFETY: mutation check: removed the recruits check in createAnswerNotice -> this test failed
    expect(await answer(omar.token)).toBe('sent');
    expect(await statusOf(ayesha, meridian, omar.requestId)).toBe('answered');
    expect(await answerEmails(meridian, omar.requestId)).toEqual([]);
  });

  it("a failing notice never rolls back the candidate's answers", async () => {
    const layla = await sentRequest(ayesha, meridian, LAYLA);
    // A failing statement, which aborts the transaction it runs in unless a savepoint holds it.
    const failing = notice(async (tx) => {
      await tx.execute(sql`select 1/0`);
      return true;
    });
    // SAFETY: mutation check: removed the savepoint (kept the try/catch) in createAnswerNotice -> this test failed
    // SAFETY: mutation check: removed the try/catch in createAnswerNotice -> this test failed
    expect(await answer(layla.token, portal(failing))).toBe('sent');
    expect(await statusOf(ayesha, meridian, layla.requestId)).toBe('answered');
    expect(await answerEmails(meridian, layla.requestId)).toEqual([]);
  });

  it("another workspace's answer never emails this workspace's members", async () => {
    const karim = await sentRequest(zaid, gulf, KARIM);
    expect(await answer(karim.token)).toBe('sent');
    expect(await queuedTo(gulf, karim.requestId, 'zaid@example.com')).toBe(true);
    // Meridian cannot read Gulf's email, and a Gulf request naming Meridian's Ayesha does not reach her.
    expect(await answerEmails(meridian, karim.requestId)).toEqual([]);
    const other = await sentRequest(zaid, gulf, SARA);
    await withWorkspace(app, gulf, (tx) =>
      notice()(tx, { workspaceId: gulf, id: other.requestId, ...other, requestedBy: ayesha }),
    );
    expect(await answerEmails(gulf, other.requestId)).toEqual([]);
  });

  it('a job that is gone emails no one', async () => {
    const huda = await sentRequest(ayesha, meridian, HUDA);
    const gone = '0190d4a2-0000-7000-8000-000000000bad';
    await withWorkspace(app, meridian, (tx) =>
      notice()(tx, { workspaceId: meridian, id: huda.requestId, ...huda, jobId: gone, requestedBy: ayesha }),
    );
    expect(await answerEmails(meridian, huda.requestId)).toEqual([]);
  });
});
