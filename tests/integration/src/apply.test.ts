import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { BlobServiceClient, StorageSharedKeyCredential } from '@azure/storage-blob';
import { AzuriteContainer, type StartedAzuriteContainer } from '@testcontainers/azurite';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { myApplicationSchema, type CandidateAccountsContract } from '@credalent/candidate-accounts';
import {
  candidateAccountsIn,
  createCandidateAccounts,
  confirmLinkCode,
  CvNotAccepted,
  findMyRequest,
  linkAnsweredRequest,
  listMyApplications,
  submitApplication,
  type ApplyPorts,
  type LinkOutcome,
  type MyApplicationsPorts,
  type SignedIn,
} from '@credalent/candidate-accounts/composition';
import type { CandidatesContract } from '@credalent/candidates';
import {
  addressOnFileAsSystem,
  createCandidates,
  displayNamesInWorkspace,
  personHasEmailAsSystem,
  readPersonAsSystem,
  survivingPersonAsSystem,
} from '@credalent/candidates/composition';
import type { EvidenceContract, PortalAnswer, PortalScope } from '@credalent/evidence';
import { createEvidence, createEvidencePortal, createEvidenceRecords } from '@credalent/evidence/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createConsumer, type Handler } from '@credalent/db/consumer';
import { createApplyUploads, createBlobStore } from '@credalent/files/composition';
import { IntakeError, STAGES, type IntakeContract } from '@credalent/intake';
import {
  applicationRecords,
  createIntake,
  readApplicationSourceAsSystem,
  readApplicationStageAsSystem,
  recordCandidateFactsAsSystem,
} from '@credalent/intake/composition';
import { readInterviewStatesAsSystem } from '@credalent/interviews/composition';
import type { ApplyReads, Competency, JobsContract } from '@credalent/jobs';
import { createIdentity } from '@credalent/identity/composition';
import { credalentSender } from '@credalent/notifications';
import { createEmailHandler, createNotifications, NOTIFICATIONS_QUEUE } from '@credalent/notifications/composition';
import {
  createApplyReads,
  createApprovedRubricReads,
  createJobs,
  createPublicJobs,
  readJobTitleAsSystem,
  readListingAsSystem,
} from '@credalent/jobs/composition';
import {
  WorkspacePausedError,
  type CandidateSite,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import {
  createCandidateSite,
  createWorkspaces,
  workspaceActiveAsSystem,
  workspaceSuspendedAsSystem,
} from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { recheckReads } from './recheckReads.ts';

// AIV-P3-008 "Apply for a job" against real PostgreSQL (as the non-owner aivera_app role) and Azurite: the apply form's
// read of a published job, its CV upload, and the one workspace transaction that writes the application, its outbox
// event, the consent and the workspace link, through the shipped `submitApplication` (candidate-accounts) with the real
// modules wired as the app wires them. Synthetic cast only.

// What apps/web's server actions read of the request and the environment; the database and modules behind them are real.
const web = vi.hoisted(() => ({
  session: null as string | null,
  pilot: 'off' as 'on' | 'off',
  db: (): unknown => null,
  uploads: (): unknown => null,
  identity: (): unknown => null,
  // The candidate site's clock (AIV-P3-017): the real one unless a scenario sets it.
  now: null as Date | null,
}));
vi.mock('../../../apps/web/src/server/env.ts', () => ({
  env: () => ({
    PILOT_MODE: web.pilot,
    APP_ENV: 'local',
    OUTBOUND: 'on',
    AUTH_URL: 'https://credalent.example',
    NOTIFICATIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  }),
}));
vi.mock('../../../apps/web/src/server/db.ts', () => ({ getDb: () => web.db(), getSideDb: () => web.db() }));
vi.mock('../../../apps/web/src/server/auth.ts', () => ({ getIdentity: () => web.identity() }));
vi.mock('../../../apps/web/src/server/candidateAuth.ts', () => ({
  getCandidateSessionUserId: async () => web.session,
}));
vi.mock('../../../apps/web/src/server/apply.ts', async (actual) => {
  const { createApplyReads: reads } = await import('@credalent/jobs/composition');
  return {
    ...(await actual<object>()),
    getApplyUploads: () => web.uploads(),
    getApplyReads: () => reads(web.db() as Db, () => web.now ?? new Date()),
  };
});
vi.mock('../../../apps/web/src/features/candidate-apply/services/limit.ts', () => ({ applyAllowed: async () => true }));

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin of the demo workspace
const SARA = '0190d4a2-0000-7000-8000-00000000c501'; // a candidate account (identity user id)
const KEY = '0190d4a2-0000-7000-8000-00000000a901'; // a form's random upload key
const OTHER_KEY = '0190d4a2-0000-7000-8000-00000000a902';
const PDF = 'application/pdf';
const NOW = new Date('2026-11-25T09:00:00.000Z');
/** A wall-clock time in Dubai (UTC+4), the candidate site's zone (AIV-P3-017). */
const dubai = (wallClock: string) => new Date(`${wallClock}+04:00`);

let pg: StartedPostgreSqlContainer;
let azurite: StartedAzuriteContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let candidates: CandidatesContract;
let reads: ApplyReads;
let site: CandidateSite;
let accounts: CandidateAccountsContract;
let uploads: ReturnType<typeof createApplyUploads>;
let w1: string;
let sae: string;
let qa: string;
let saeSlug: string;
let qaSlug: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${pg.getHost()}:${pg.getPort()}/${pg.getDatabase()}`;
const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => workspaces.withWorkspace({ userId: ALEX }, w1, fn);
const count = async (table: string) =>
  Number((await admin.execute<{ n: string }>(sql`select count(*) as n from ${sql.raw(table)}`))[0]?.n);

const rubricOf = (rows: [string, number][]): Competency[] =>
  rows.map(([name, weightPercent], i) => ({
    name,
    evidenceExpected: `Evidence for ${name}`,
    weightPercent,
    levelNeeded: 3,
    type: i < 2 ? 'mandatory' : 'desirable',
    origin: 'from_description',
  }));
// The heaviest two are not first in the list, so picking the first two would fail.
const SAE_RUBRIC = rubricOf([
  ['Python service engineering', 15],
  ['LLM systems in production', 25],
  ['Product judgement', 15],
  ['Retrieval and evaluation', 20],
  ['Data privacy by design', 15],
  ['Clear technical writing', 10],
]);
const QA_RUBRIC = rubricOf([
  ['Defect finding and reporting', 20],
  ['Test automation design', 30],
  ['CI integration', 15],
  ['Test data', 15],
  ['Communication', 10],
  ['Domain knowledge', 10],
]);

async function approved(jobId: string, competencies: Competency[]) {
  const version = await as((ctx) => jobs.saveRubric(ctx, jobId, { successStatement: 'Ships.', competencies }));
  await as((ctx) => jobs.submitRubric(ctx, version.id));
  await as((ctx) => jobs.approveRubric(ctx, version.id, 'Synthetic: approved for the test.'));
}

/** The browser's part: ask for a ticket as this form's key, PUT the file; settled clean (scanning is off). */
async function uploadCv(applyKey: string, body: Buffer, settle = true) {
  const ticket = await uploads.inUploader(w1, applyKey, (u) =>
    uploads.requestUpload(u, { fileName: 'cv.pdf', contentType: PDF, size: body.length }),
  );
  const put = await fetch(ticket.uploadUrl, {
    method: 'PUT',
    body: new Uint8Array(body),
    headers: { 'x-ms-blob-type': 'BlockBlob', 'x-ms-blob-content-type': PDF },
  });
  expect(put.status).toBe(201);
  if (settle) expect(await uploads.inUploader(w1, applyKey, (u) => uploads.complete(u, ticket.fileId))).toBe('clean');
  return ticket.fileId;
}

type Form = { name?: string; cvFileId?: string | null; links?: string[]; applyKey?: string; source?: 'linkedin' };
let formKeys = 0;
const freshKey = () => `0190d4a2-0000-7000-8000-0000000b${String(++formKeys).padStart(4, '0')}`;
/** The shipped function's ports, wired as apps/web's `sendApplication` wires them. */
const ports = (): ApplyPorts<WorkspaceContext> => ({
  site,
  intake,
  accountsIn: (tx) => candidateAccountsIn(tx, () => NOW),
  isOwnCleanCv: async (ctx, applyKey, fileId) =>
    (await uploads.cleanCvHash({ tx: ctx.tx, workspaceId: w1, userId: applyKey }, fileId)) !== null,
  confirm: async () => undefined,
  notConfirmed: (error) => {
    throw error;
  },
  lockAccount: async () => undefined,
  linked: async () => undefined,
  audit: createAudit(app, () => NOW),
});
const apply = (jobId: string, form: Form, signedIn: SignedIn, wired = ports()) =>
  submitApplication(
    wired,
    { workspaceId: w1, jobId },
    {
      applyKey: form.applyKey ?? freshKey(),
      fullName: form.name ?? 'Sara Al Qahtani',
      location: '',
      cvFileId: form.cvFileId ?? null,
      links: form.links ?? [],
      source: form.source ?? 'careers_page',
    },
    signedIn,
  );
const SARA_SIGNED_IN: SignedIn = { accountId: SARA, verifiedEmail: 'sara.alqahtani@example.com' };
/** A candidate with an account of their own for this verified email. */
const accountFor = (verifiedEmail: string): SignedIn => ({ accountId: crypto.randomUUID(), verifiedEmail });
/** Refused because the CV is not this form's clean upload. */
const refused = (form: Form) => expect(apply(sae, form, accountFor('a.cv@example.com'))).rejects.toThrow(CvNotAccepted);
const sha256 = (body: Buffer) => createHash('sha256').update(body).digest('hex');

/**
 * An application a guest sent before applying needed an account (AIV-P3-016), as it was stored: a person no identifier of
 * theirs finds, and the claim under the key derived from the email they typed (candidate-accounts' guestKey.ts).
 */
async function guestApplied(jobId: string, email: string, displayName: string) {
  const { applicationId, personId } = await as((ctx) =>
    intake.receiveApplication(ctx, {
      jobId,
      source: 'careers_page',
      person: {
        displayName,
        synthetic: true,
        identifiers: [{ type: 'cv_hash', value: sha256(Buffer.from(crypto.randomUUID())) }],
      },
    }),
  );
  const key = sha256(Buffer.from(`guest-application:${email}`))
    .slice(0, 32)
    .split('');
  key[12] = '8';
  key[16] = ((Number.parseInt(key[16] ?? '', 16) & 3) | 8).toString(16);
  await admin.execute(sql`insert into candidate_accounts.guest_application
    (guest_key, workspace_id, workspace_candidate_id, job_id, granted_at, text_version)
    values (${key.join('')}::uuid, ${w1}, ${personId}, ${jobId}, ${NOW.toISOString()}, 'apply-to-job-v1')`);
  return applicationId;
}

/** The upload portal as apps/web's `getPortal` builds it, with no storage: files are evidence-portal.test.ts. */
const portal = () =>
  createEvidencePortal({
    db: app,
    readPerson: readPersonAsSystem,
    readJobTitle: readJobTitleAsSystem,
    readCompetencies: async (tx, workspaceId, jobId) =>
      (await createApprovedRubricReads().approvedRubric(tx, workspaceId, jobId))?.competencies ?? [],
    cleanPortalFile: async () => false,
    workspaceActive: workspaceActiveAsSystem,
    deletePortalFiles: async () => 0,
    audit: createAudit(app, () => NOW),
    now: () => NOW,
  });
/** Wired as apps/web's `getMyApplications` wires it. */
const listPorts = (): MyApplicationsPorts => ({
  accounts,
  inWorkspace: (workspaceId, work) => withWorkspace(app, workspaceId, work),
  survivingPerson: survivingPersonAsSystem,
  application: readApplicationStageAsSystem,
  interviews: (tx, workspaceId, application) => readInterviewStatesAsSystem(tx, workspaceId, application, NOW),
  request: (...args) => portal().requestFor(...args),
  listing: readListingAsSystem,
  paused: workspaceSuspendedAsSystem,
});
const mine = (accountId: string) => listMyApplications(listPorts(), accountId);
const setStage = (applicationId: string, stage: string) =>
  admin.execute(sql`update intake.application set stage = ${stage} where id = ${applicationId}`);

const inbox = (jobId: string) => as((ctx) => intake.listNewApplications(ctx, jobId));
/** The apply form's read of a job taking applications; null otherwise (AIV-P3-017: past its close day too). */
const openTarget = async (slug: string) => {
  const found = await reads.findApplyTarget(slug);
  return found && 'workspaceId' in found ? found : null;
};

beforeAll(async () => {
  [pg, azurite] = await Promise.all([
    new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start(),
    new AzuriteContainer('mcr.microsoft.com/azure-storage/azurite:3.35.0')
      .withInMemoryPersistence()
      .withSkipApiVersionCheck()
      .start(),
  ]);
  admin = createDb(pg.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 3 });
  const audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  candidates = createCandidates(workspaces, () => NOW, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(() => NOW),
  });
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, () => NOW);
  reads = createApplyReads(app);
  site = createCandidateSite(app, audit);
  accounts = createCandidateAccounts(app, () => NOW);
  const sharedKey = new StorageSharedKeyCredential(azurite.getAccountName(), azurite.getAccountKey());
  const storage = new BlobServiceClient(azurite.getBlobEndpoint(), sharedKey);
  for (const name of ['uploads-quarantine', 'cvs', 'evidence']) await storage.createContainer(name);
  uploads = createApplyUploads({
    db: app,
    blobs: createBlobStore({ url: azurite.getBlobEndpoint(), sharedKey }),
    malwareScanning: false,
  });
  w1 = (
    await workspaces.createWorkspace({
      name: 'Demo Hiring Co',
      company: 'Demo Hiring Co',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: ALEX,
    })
  ).id;
  const create = (title: string, jobType: 'ai_llm_engineering' | 'qa_test_automation') =>
    as((ctx) => jobs.createJob(ctx, { title, jobType, description: `${title}, synthetic.`, synthetic: true }));
  sae = (await create('Senior AI Engineer', 'ai_llm_engineering')).id;
  qa = (await create('QA Automation Engineer', 'qa_test_automation')).id;
  await approved(sae, SAE_RUBRIC);
  await approved(qa, QA_RUBRIC);
  await as((ctx) => jobs.publishJob(ctx, sae, { publicDescriptor: 'A BNPL fintech' }));
  await as((ctx) => jobs.publishJob(ctx, qa, { publicDescriptor: 'A logistics platform' }));
  // The listings' slugs, as the candidate site reads them.
  const listed = await createPublicJobs(app).listPublicJobs();
  const slugOf = (title: string) => listed.find((j) => j.title === title)?.slug ?? '';
  saeSlug = slugOf('Senior AI Engineer');
  qaSlug = slugOf('QA Automation Engineer');
}, 240_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await pg?.stop();
  await azurite?.stop();
});

describe('Feature: Apply for a job', () => {
  it('Scenario Outline: The work section asks for the two heaviest competencies, and no weight leaves the server', async () => {
    const saeTarget = await openTarget(saeSlug);
    expect(saeTarget?.competencyCount).toBe(6);
    expect(saeTarget?.competencies.map((c) => c.name)).toEqual([
      'LLM systems in production',
      'Retrieval and evaluation',
    ]);
    const qaTarget = await openTarget(qaSlug);
    expect(qaTarget?.competencies.map((c) => c.name)).toEqual([
      'Test automation design',
      'Defect finding and reporting',
    ]);
    // AIV-P1-374: the candidate-facing wording only (none stated here, so null); never the recruiter's.
    expect(qaTarget?.competencies[0]).toEqual({ name: 'Test automation design', candidateEvidence: null });
    expect(JSON.stringify(qaTarget?.competencies)).not.toContain('Evidence for');
    expect(JSON.stringify(qaTarget?.competencies)).not.toMatch(/weight|%/i);
  });

  it('a slug no open job has gives nothing: an unknown one, and a job that was taken down', async () => {
    expect(await reads.findApplyTarget('no-such-job-000000000000')).toBeNull();
    await as((ctx) => jobs.unpublishJob(ctx, qa));
    expect(await reads.findApplyTarget(qaSlug)).toBeNull();
    await as((ctx) => jobs.publishJob(ctx, qa, { publicDescriptor: 'A logistics platform' }));
    expect(await reads.findApplyTarget(qaSlug)).not.toBeNull();
  });

  it('Scenario: Sending an application: it lands in the recruiter Inbox as "Careers page", read with the applicant\'s consent', async () => {
    const cv = await uploadCv(KEY, Buffer.from('%PDF-1.7\nsynthetic CV one\n'));
    const done = await apply(
      sae,
      {
        name: 'Lina Haddad',
        cvFileId: cv,
        links: ['https://github.com/example/llm-eval-harness'],
        applyKey: KEY,
      },
      accountFor('lina.haddad@example.com'),
    );
    const [row] = await inbox(sae);
    expect(row).toMatchObject({ applicationId: done.applicationId, displayName: 'Lina Haddad' });
    expect(row?.arrivals.map((a) => a.source)).toEqual(['careers_page']);
    // The worker reads an arrival with no batch only because the applicant consented.
    const { sourceId } = (
      await admin.execute<{ sourceId: string }>(
        sql`select id as "sourceId" from intake.application_source where application_id = ${done.applicationId}`,
      )
    )[0] ?? { sourceId: '' };
    const arrival = await withWorkspace(app, w1, (tx) => readApplicationSourceAsSystem(tx, w1, sourceId));
    expect(arrival).toMatchObject({
      batchId: null,
      consented: true,
      fileIds: [cv],
      links: ['https://github.com/example/llm-eval-harness'],
    });
    // The outbox event, the audit entry, the consent and the link were written with it.
    expect(await count(`intake.outbox where payload->>'sourceId' = '${sourceId}'`)).toBe(1);
    expect(await count(`audit.entry where action = 'application.received' and actor_type = 'candidate'`)).toBe(1);
    expect([await count('candidate_accounts.consent'), await count('candidate_accounts.workspace_link')]).toEqual([
      1, 1,
    ]);
  });

  it('Scenario: A signed-in application links my account to that workspace only', async () => {
    const done = await apply(sae, {}, SARA_SIGNED_IN);
    expect(
      (
        await admin.execute<{ emails: string[] }>(sql`select emails from candidates.person where id = ${done.personId}`)
      )[0],
    ).toEqual({ emails: ['sara.alqahtani@example.com'] });
    const links = await accounts.withAccount(SARA, (ctx) => accounts.listMyWorkspaceLinks(ctx));
    expect(links).toEqual([
      expect.objectContaining({ workspaceId: w1, workspaceCandidateId: done.personId, reason: 'applied' }),
    ]);
    const [consent] = await admin.execute<{ purpose: string; job_id: string; withdrawn_at: Date | null }>(
      sql`select purpose, job_id, withdrawn_at from candidate_accounts.consent where account_id = ${SARA}`,
    );
    expect(consent).toEqual({ purpose: 'apply_to_job', job_id: sae, withdrawn_at: null });
    // No row of any table outside candidate_accounts holds the account id: not the person, application, source,
    // outbox event, audit entry nor file.
    const tables = await admin.execute<{ schema: string; name: string }>(sql`
      select n.nspname as schema, c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname not in ('pg_catalog', 'information_schema', 'candidate_accounts')
        and n.nspname not like 'pg_%'`);
    const holding: string[] = [];
    for (const { schema, name } of tables)
      if (
        Number(
          (
            await admin.execute<{ n: string }>(
              sql`select count(*) as n from ${sql.identifier(schema)}.${sql.identifier(name)} t where row_to_json(t)::text like ${`%${SARA}%`}`,
            )
          )[0]?.n,
        ) > 0
      )
        holding.push(`${schema}.${name}`);
    expect(holding).toEqual([]);
  });

  it('AIV-P3-018 Scenario: a LinkedIn-tagged application is recorded as LinkedIn, once, and a later direct one does not overwrite it', async () => {
    const amal = accountFor('amal.nasser@example.com');
    const applications = await count('intake.application');
    const key = freshKey();
    const done = await apply(sae, { name: 'Amal Nasser', applyKey: key, source: 'linkedin' }, amal);
    const [row] = (await inbox(sae)).filter((r) => r.applicationId === done.applicationId);
    expect(row?.arrivals.map((a) => a.source)).toEqual(['linkedin']);
    expect(await count('intake.application')).toBe(applications + 1);
    expect(
      await count(`audit.entry where action = 'application.received' and after->>'source' = 'linkedin'`),
    ).toBeGreaterThanOrEqual(1);
    // SAFETY: mutation check: hasCareersSource limited to 'careers_page' -> the second expect failed (a direct reapply added a second source)
    // The same form again, and the same verified person on another form of the same job: refused, nothing added.
    await expect(apply(sae, { name: 'Amal Nasser', applyKey: key, source: 'linkedin' }, amal)).rejects.toMatchObject({
      code: 'already_applied',
    });
    await expect(apply(sae, { name: 'Amal Nasser' }, amal)).rejects.toMatchObject({ code: 'already_applied' });
    expect(await count(`intake.application_source where application_id = '${done.applicationId}'`)).toBe(1);
  });

  it('a LinkedIn source a recruiter recorded does not refuse the candidate who then applies, nor tell them they are known', async () => {
    const nadia = accountFor('nadia.rahal@example.com');
    await as((ctx) =>
      intake.receiveApplication(ctx, {
        jobId: sae,
        source: 'linkedin',
        person: {
          displayName: 'Nadia Rahal',
          synthetic: true,
          identifiers: [{ type: 'email', value: nadia.verifiedEmail }],
        },
      }),
    );
    // SAFETY: mutation check: hasCareersSource back to `source in (linkedin, careers_page)` -> this test failed (already_applied)
    await expect(apply(sae, { name: 'Nadia Rahal', source: 'linkedin' }, nadia)).resolves.toMatchObject({
      applicationId: expect.any(String),
    });
  });

  it('Scenario: Applying twice to the same job as the same signed-in candidate: refused, writing nothing; another job is fine', async () => {
    const tables = [
      'intake.application',
      'intake.application_source',
      'intake.outbox',
      'candidate_accounts.consent',
      'candidate_accounts.workspace_link',
      'candidates.person',
    ];
    const before = await Promise.all(tables.map(count));
    await expect(apply(sae, {}, SARA_SIGNED_IN)).rejects.toMatchObject({
      code: 'already_applied',
    });
    expect(await Promise.all(tables.map(count))).toEqual(before);
    expect(await apply(qa, {}, SARA_SIGNED_IN)).toMatchObject({
      applicationId: expect.any(String),
    });
  });

  it('Scenario: Sending the same form twice is one application, with nothing written by the second', async () => {
    const key = freshKey();
    const nour = accountFor('nour.saleh@example.com');
    await apply(sae, { name: 'Nour Saleh', applyKey: key }, nour);
    const before = [
      await count('intake.application'),
      await count('intake.application_source'),
      await count('candidates.person'),
    ];
    await expect(apply(sae, { name: 'Nour Saleh', applyKey: key }, nour)).rejects.toMatchObject({
      code: 'already_applied',
    });
    expect([
      await count('intake.application'),
      await count('intake.application_source'),
      await count('candidates.person'),
    ]).toEqual(before);
  });

  it('Scenario: the application, outbox event, consent and link commit together or not at all', async () => {
    const tables = [
      'intake.application',
      'intake.application_source',
      'intake.outbox',
      'candidates.person',
      'candidate_accounts.consent',
      'candidate_accounts.workspace_link',
      'audit.entry',
    ];
    const before = await Promise.all(tables.map(count));
    // The audit entry is the last write: failing it rolls back everything before it.
    const failing = { ...ports(), audit: { record: () => Promise.reject(new Error('boom')) } };
    await expect(
      apply(
        sae,
        { name: 'Omar Rahman' },
        { accountId: '0190d4a2-0000-7000-8000-00000000c503', verifiedEmail: 'omar.rahman@example.com' },
        failing,
      ),
    ).rejects.toThrow('boom');
    expect(await Promise.all(tables.map(count))).toEqual(before);
  });

  // SAFETY: mutation check: dropped `await ports.recordFacts?.(…)` from submitApplication -> this test failed (no facts row)
  it('Scenario: Practical facts are set on the apply page: what she gave is hers, in the application’s transaction', async () => {
    const audit = createAudit(app, () => NOW);
    const given = {
      salary: null,
      negotiable: null,
      noticeDays: 60,
      rightToWork: null,
      location: null,
      canWorkFromJobLocation: null,
      shifts: [],
    };
    const withFacts: ApplyPorts<WorkspaceContext> = {
      ...ports(),
      recordFacts: (ctx, { personId }) =>
        recordCandidateFactsAsSystem(ctx.tx, ctx.workspaceId, { personId, jobId: sae }, given, audit, () => NOW),
    };
    const signedIn = accountFor('maria.santos@example.com');
    const { applicationId, personId } = await apply(sae, { name: 'Maria Santos' }, signedIn, withFacts);
    const stored = await as((ctx) => intake.getPracticalFacts(ctx, applicationId));
    expect(stored).toMatchObject({ noticeDays: 60, salary: null, rightToWork: null, shifts: [] });
    expect(stored?.sources).toEqual({ noticeDays: { source: 'candidate', by: personId, at: NOW.toISOString() } });
    // Both audit entries come last, as the candidate: the facts by field name only, then the application.
    const entries = await audit.listFor(w1, { type: 'application', id: applicationId });
    expect(entries.map((e) => [e.action, e.actor, e.after])).toEqual([
      [
        'application.facts.updated',
        { type: 'candidate', id: personId },
        { jobId: sae, source: 'candidate', fields: 'noticeDays' },
      ],
      ['application.received', { type: 'candidate', id: personId }, { jobId: sae, source: 'careers_page' }],
    ]);
    expect(JSON.stringify(entries)).not.toMatch(/\b60\b/);
    // The final audit failing rolls the facts back with the application.
    const before = await count('intake.practical_facts');
    await expect(
      apply(sae, { name: 'Omar Rahman' }, accountFor('omar.rahman.facts@example.com'), {
        ...withFacts,
        audit: { record: () => Promise.reject(new Error('boom')) },
      }),
    ).rejects.toThrow('boom');
    expect(await count('intake.practical_facts')).toBe(before);
  });

  // SAFETY: mutation check: removed the restore of app.candidate_account_id after the work -> this test failed (the account's scope stayed set)
  it("a workspace transaction does not keep the account's scope after the account's work", async () => {
    const [seen] = await site.inWorkspace(w1, async (ctx) => {
      const inTx = candidateAccountsIn(ctx.tx, () => NOW);
      await inTx.withAccount(SARA, (a) => inTx.getMyAccount(a));
      return [
        ...(await ctx.tx.execute<{ account: string | null }>(
          sql`select current_setting('app.candidate_account_id', true) as account`,
        )),
      ];
    });
    expect(seen?.account ?? '').toBe('');
  });

  // SAFETY: mutation check: removed the applicantConsented check in receiveCareersApplication -> this test failed
  it('Scenario: Consent is required: intake refuses an application without it, writing nothing', async () => {
    const before = await count('intake.application');
    await site.inWorkspace(w1, (ctx) =>
      expect(
        intake.receiveCareersApplication(ctx, {
          jobId: sae,
          applyKey: freshKey(),
          applicant: {
            displayName: 'Omar Rahman',
            email: 'omar.rahman@example.com',
            synthetic: true,
          },
          applicantConsented: false as never,
        }),
      ).rejects.toThrow(IntakeError),
    );
    expect(await count('intake.application')).toBe(before);
  });

  // SAFETY: mutation check: removed the uploadedBy check from findCleanUpload (files) -> this test failed (another form's CV was filed)
  it("Scenario: A CV that is not this form's clean upload is refused: a scan still pending, another form's, or not a CV", async () => {
    const pending = await uploadCv(KEY, Buffer.from('%PDF-1.7\nsynthetic CV pending\n'), false);
    const clean = await uploadCv(KEY, Buffer.from('%PDF-1.7\nsynthetic CV two\n'));
    const before = await count('intake.application');
    await refused({ cvFileId: pending, applyKey: KEY });
    await refused({ cvFileId: clean, applyKey: OTHER_KEY });
    await refused({
      cvFileId: '0190d4a2-0000-7000-8000-00000000f0ff',
      applyKey: KEY,
    });
    expect(await count('intake.application')).toBe(before);
  });

  it('a form key may upload only a few CVs, so one key cannot fill storage', async () => {
    const key = '0190d4a2-0000-7000-8000-00000000a903';
    for (const n of [1, 2, 3]) await uploadCv(key, Buffer.from(`%PDF-1.7\nsynthetic CV key ${n}\n`));
    await expect(uploadCv(key, Buffer.from('%PDF-1.7\nsynthetic CV key 4\n'))).rejects.toMatchObject({
      code: 'too_many',
    });
  });

  it('Scenario: A workspace that takes no new work reads as a job no longer open', async () => {
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${w1}`);
    await expect(apply(sae, {}, accountFor('a.suspended@example.com'))).rejects.toThrow(WorkspacePausedError);
    await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${w1}`);
  });

  it('Scenario: Nobody is rejected on submission: every application starts at "new"', async () => {
    const stages = await admin.execute<{ stage: string }>(sql`select distinct stage from intake.application`);
    expect([...stages]).toEqual([{ stage: 'new' }]);
  });
});

// AIV-P3-012, after the scenarios above: it moves stages, which "every application starts at new" reads.
describe('Feature: My applications', () => {
  const HUDA = '0190d4a2-0000-7000-8000-00000000c601';
  const ARJUN = '0190d4a2-0000-7000-8000-00000000c602';
  const huda: SignedIn = { accountId: HUDA, verifiedEmail: 'huda.almansoori@example.com' };
  let hudaSae: { applicationId: string; personId: string };
  let hudaQa: { applicationId: string; personId: string };
  let arjunSae: { applicationId: string; personId: string };

  beforeAll(async () => {
    hudaSae = await apply(sae, { name: 'Huda Al Mansoori' }, huda);
    hudaQa = await apply(qa, { name: 'Huda Al Mansoori' }, huda);
    arjunSae = await apply(
      sae,
      { name: 'Arjun Mehta' },
      { accountId: ARJUN, verifiedEmail: 'arjun.mehta@example.com' },
    );
  });

  it('Scenario: a candidate sees their two applications, each with its stage', async () => {
    await setStage(hudaSae.applicationId, 'interview');
    await setStage(hudaQa.applicationId, 'assessing');
    await admin.execute(sql`insert into interviews.interview
      (id, workspace_id, application_id, job_id, candidate_id, round, interviewer_user_id, status, rubric_version_id,
       competency_ids, created_by, created_at)
      values (gen_random_uuid(), ${w1}, ${hudaSae.applicationId}, ${sae}, ${hudaSae.personId}, 1, ${ALEX}, 'completed',
        gen_random_uuid(), '{}', ${ALEX}, ${NOW.toISOString()})`);
    const list = await mine(HUDA);
    expect(list).toHaveLength(2);
    expect(list).toContainEqual({
      id: hudaSae.applicationId,
      title: 'Senior AI Engineer',
      descriptor: 'A BNPL fintech',
      location: null,
      slug: saeSlug,
      stage: 'round_complete',
      round: 1,
      request: null,
      paused: false,
    });
    expect(list).toContainEqual(
      expect.objectContaining({ title: 'QA Automation Engineer', stage: 'evidence_reviewed', round: null }),
    );
  });

  // SAFETY: mutation check: added backedScore to myApplicationSchema -> this test failed
  it('Scenario: Internal data never reaches the candidate', async () => {
    expect(Object.keys(myApplicationSchema.shape)).toEqual([
      'id',
      'title',
      'descriptor',
      'location',
      'slug',
      'stage',
      'round',
      'paused',
      'request',
    ]);
    const scored = {
      ...listPorts(),
      listing: async (...args: Parameters<typeof readListingAsSystem>) => {
        const listing = await readListingAsSystem(...args);
        return listing && { ...listing, backedScore: 62 };
      },
    };
    await expect(listMyApplications(scored, HUDA)).rejects.toThrow(/backedScore/);
  });

  it('the mapping is total over the recruiter stages', async () => {
    for (const stage of STAGES) {
      // A removed application says where it came from and why (AIV-P1-465, application_removal_check).
      if (stage === 'removed')
        await admin.execute(sql`update intake.application set stage = 'removed', removed_from_stage = 'new',
          removed_by = ${ALEX}, removed_at = ${NOW.toISOString()}, removal_reason = 'wrong_cv'
          where id = ${arjunSae.applicationId}`);
      else await setStage(arjunSae.applicationId, stage);
      expect((await mine(ARJUN)).map((a) => a.stage)).toEqual([expect.any(String)]);
    }
    await admin.execute(sql`update intake.application set stage = 'new', removed_from_stage = null, removed_by = null,
      removed_at = null, removal_reason = null where id = ${arjunSae.applicationId}`);
  });

  // SAFETY: mutation check: removed the person filter from findForPersonAndJob (intake) -> this test failed
  it("Scenario: One candidate never sees another's applications", async () => {
    expect((await mine(ARJUN)).map((a) => a.id)).toEqual([arjunSae.applicationId]);
    expect((await mine(HUDA)).map((a) => a.id)).not.toContain(arjunSae.applicationId);
    expect(await mine('0190d4a2-0000-7000-8000-00000000c603')).toEqual([]);
  });

  it('a sent evidence request waits until its link expires or it is answered', async () => {
    const requestId = crypto.randomUUID();
    const stateWith = async (status: string, expiresAt: string) => {
      await admin.execute(sql`update evidence.request set status = ${status} where id = ${requestId}`);
      await admin.execute(
        sql`update evidence.portal_token set expires_at = ${expiresAt} where request_id = ${requestId}`,
      );
      const [a] = await mine(ARJUN);
      return [a?.stage, a?.request?.state];
    };
    await admin.execute(sql`insert into evidence.request
      (id, workspace_id, candidate_id, job_id, requested_by, message, status, sent_at, created_at)
      values (${requestId}, ${w1}, ${arjunSae.personId}, ${sae}, ${ALEX}, 'Synthetic.', 'sent', ${NOW.toISOString()},
        ${NOW.toISOString()})`);
    await admin.execute(sql`insert into evidence.portal_token (workspace_id, request_id, token_hash, expires_at, created_at)
      values (${w1}, ${requestId}, ${sha256(Buffer.from(requestId))}, '2026-12-09T09:00:00Z', ${NOW.toISOString()})`);
    expect(await stateWith('sent', '2026-12-09T09:00:00Z')).toEqual(['evidence_requested', 'waiting']);
    expect(await stateWith('quiet', '2026-12-09T09:00:00Z')).toEqual(['evidence_requested', 'waiting']);
    expect(await stateWith('sent', '2026-11-24T09:00:00Z')).toEqual(['received', undefined]);
    expect(await stateWith('answered', '2026-12-09T09:00:00Z')).toEqual(['received', 'sent']);
  });

  it('a job taken down stays listed with no page to open', async () => {
    await as((ctx) => jobs.unpublishJob(ctx, qa));
    expect(await mine(HUDA)).toContainEqual(expect.objectContaining({ title: 'QA Automation Engineer', slug: null }));
  });

  // SAFETY: mutation check: joined consent to workspace_link by workspace instead of consent id -> this test failed
  it("a merge shows the one application left, and undoing a wrong merge never shows the other person's", async () => {
    const omar: SignedIn = {
      accountId: '0190d4a2-0000-7000-8000-00000000c604',
      verifiedEmail: 'omar.aziz@example.com',
    };
    const mineOnSae = await apply(sae, { name: 'Omar Aziz' }, omar);
    const other = await as((ctx) =>
      intake.receiveApplication(ctx, {
        jobId: sae,
        source: 'referral',
        person: {
          displayName: 'Omar Azizi',
          synthetic: true,
          identifiers: [{ type: 'email', value: 'omar.azizi@example.com' }],
        },
      }),
    );
    const { mergeId } = await as((ctx) =>
      candidates.mergePeople(ctx, other.personId, mineOnSae.personId, 'Synthetic: same person.'),
    );
    expect((await mine(omar.accountId)).map((a) => a.title)).toEqual(['Senior AI Engineer']);
    // Applying while merged files the application under the survivor, so the account is linked to both records.
    await as((ctx) => jobs.publishJob(ctx, qa, { publicDescriptor: 'A logistics platform' }));
    const onQa = await apply(qa, { name: 'Omar Aziz' }, omar);
    expect(onQa.personId).toBe(other.personId);

    await as((ctx) => candidates.unmergePeople(ctx, mergeId, 'Synthetic: two different people.'));
    // The application sent while merged is filed under the other person, so that link leads nowhere now (AIV-P3-013).
    expect((await mine(omar.accountId)).map((a) => a.id)).toEqual([mineOnSae.applicationId]);
  });

  it('a withdrawn consent is no longer read', async () => {
    const [{ id } = { id: '' }] = await admin.execute<{ id: string }>(
      sql`select id from candidate_accounts.consent where account_id = ${ARJUN}`,
    );
    await accounts.withAccount(ARJUN, (ctx) => accounts.withdrawConsent(ctx, id));
    expect(await mine(ARJUN)).toEqual([]);
  });
});

const EMAIL_KEY = Buffer.alloc(32, 7).toString('base64');
const ISSUER = 'https://tenant.example/v2.0';

const PRIYA = 'priya.nair@example.com';
const RANA = 'rana.khalil@example.com';
/** The confirmation queued as apps/web's `sendApplication` queues it. */
const confirming = (): ApplyPorts<WorkspaceContext> => {
  const notifications = createNotifications({
    encryptionKey: EMAIL_KEY,
    origin: 'https://credalent.example',
    synthetic: true,
    now: () => NOW,
  });
  return {
    ...ports(),
    confirm: (ctx, { applicationId, personId, to }) =>
      notifications.queueEmail(ctx, {
        template: 'application-received',
        to,
        causedBy: applicationId,
        sender: credalentSender('A BNPL fintech'),
        data: {
          jobTitle: 'Senior AI Engineer',
          descriptor: 'A BNPL fintech',
          competencies: 'six',
          receivedAt: NOW,
          link: 'https://credalent.example/candidates/me',
          deleteUrl: notifications.deleteUrl(w1, personId),
        },
      }),
  };
};
/** Delivers the application's EmailQueued.v1 to the worker's consumer, with ACS answering `status`. */
async function deliver(applicationId: string, status: number) {
  const [event] = await admin.execute<{ id: string; type: string; payload: unknown }>(sql`
    select o.id, o.type, o.payload from notifications.outbox o
    join notifications.message m on m.id = (o.payload->>'messageId')::uuid where m.caused_by = ${applicationId}`);
  const bodies: Record<string, unknown>[] = [];
  const settled: string[] = [];
  const consumer = createConsumer({
    db: app,
    queue: NOTIFICATIONS_QUEUE,
    now: () => NOW,
    handlers: [
      createEmailHandler({
        encryptionKey: EMAIL_KEY,
        recheck: recheckReads,
        now: () => NOW,
        acs: {
          endpoint: 'https://acs.credalent.example',
          senderAddress: 'DoNotReply@credalent.example',
          token: async () => 'test-token',
          fetch: async (_url, init) => {
            bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
            return Response.json({ id: `acs-${applicationId}` }, { status });
          },
        },
      }) as Handler<unknown>,
    ],
  });
  await consumer.handle({
    body: { ...event, workspaceId: w1, occurredAt: NOW.toISOString(), correlationId: null },
    deliveryCount: 1,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
  });
  return { bodies, settled };
}
const statusOf = async (applicationId: string) =>
  (
    await admin.execute<{ status: string }>(
      sql`select status from notifications.message where caused_by = ${applicationId}`,
    )
  ).map((r) => r.status);
const signInToken = (subject: string, email: string, emailVerified: boolean | undefined) => ({
  issuer: ISSUER,
  subject,
  email,
  emailVerified,
  displayName: null,
});
/** My applications as its page loads it: the account's verified email claims first, then the list. */
const openPage = async (accountId: string, verifiedEmail: string) => {
  await accounts.withAccount(accountId, (ctx) => accounts.linkGuestApplications(ctx, verifiedEmail));
  return listMyApplications(listPorts(), accountId);
};

describe('Feature: Application confirmation and guest linking', () => {
  it('Scenario: Confirmation email, and the message is delivered once', async () => {
    const { applicationId } = await apply(sae, { name: 'Rana Khalil' }, accountFor(RANA), confirming());
    const first = await deliver(applicationId, 202);
    expect(first.settled).toEqual(['complete']);
    expect(first.bodies).toHaveLength(1);
    expect(first.bodies[0]).toMatchObject({
      recipients: { to: [{ address: RANA }] },
      content: { subject: 'Application sent for Senior AI Engineer' },
    });
    // No recruiter sends it, so there is nobody to reply to; and no score, workspace or client is named.
    expect(first.bodies[0]).not.toHaveProperty('replyTo');
    expect(JSON.stringify(first.bodies[0])).toContain(
      'A recruiter will review your work against the six competencies.',
    );
    expect(JSON.stringify(first.bodies[0])).not.toMatch(/score|Demo Hiring Co|Rana Khalil/i);
    const again = await deliver(applicationId, 202);
    expect(again).toEqual({ bodies: [], settled: ['complete'] });
    expect(await statusOf(applicationId)).toEqual(['sent']);
  });

  it('Scenario: Email failure does not lose the application: it stays recorded and the worker retries', async () => {
    const { applicationId } = await apply(sae, {}, accountFor('b.retry@example.com'), confirming());
    expect((await deliver(applicationId, 503)).settled).toEqual(['abandon']);
    expect(await count(`intake.application where id = '${applicationId}'`)).toBe(1);
    expect(await statusOf(applicationId)).toEqual(['queued']);
    expect((await deliver(applicationId, 202)).settled).toEqual(['complete']);
    expect(await statusOf(applicationId)).toEqual(['sent']);
  });

  // SAFETY: mutation check: called ports.confirm in the application's own transaction, with no savepoint -> this test failed
  it('a confirmation that cannot be queued is dropped, and the application stands', async () => {
    const notConfirmed = vi.fn();
    const { applicationId } = await apply(sae, {}, accountFor('c.nomail@example.com'), {
      ...ports(),
      // A failed statement: without a savepoint it would abort the whole transaction.
      confirm: (ctx) => ctx.tx.execute(sql`select 1 / 0`),
      notConfirmed,
    });
    expect(notConfirmed).toHaveBeenCalledOnce();
    expect(await count(`intake.application where id = '${applicationId}'`)).toBe(1);
    expect(await statusOf(applicationId)).toEqual([]);
  });

  it('an application that fails to commit keeps no consent and queues no email', async () => {
    const tables = ['candidate_accounts.consent', 'notifications.message', 'intake.application'];
    const before = await Promise.all(tables.map(count));
    const failing = { ...confirming(), audit: { record: () => Promise.reject(new Error('boom')) } };
    await expect(apply(sae, {}, accountFor(PRIYA), failing)).rejects.toThrow('boom');
    expect(await Promise.all(tables.map(count))).toEqual(before);
  });

  // SAFETY: mutation check: removed the trustedEmail check from upsertUserFromIdToken (identity) -> this test failed
  it('Scenario: Earlier guest applications are still found, once the same email is verified and never before', async () => {
    await guestApplied(qa, PRIYA, 'Priya Nair');
    const identity = createIdentity(app, { trustedIssuer: ISSUER });
    await expect(identity.upsertUserFromIdToken(signInToken('priya', PRIYA, false))).rejects.toMatchObject({
      code: 'unverified_email',
    });
    expect(await count('candidate_accounts.guest_application')).toBeGreaterThan(0);

    const user = await identity.upsertUserFromIdToken(signInToken('priya', 'Priya.Nair@example.com', true));
    const [{ id, title } = { id: '', title: '' }, ...more] = await openPage(user.id, user.email);
    expect([title, more]).toEqual(['QA Automation Engineer', []]);
    // The consent is the one given on the form; the claim is gone, so opening the page again adds nothing.
    const consents = () =>
      admin.execute(
        sql`select purpose, job_id, text_version from candidate_accounts.consent where account_id = ${user.id}`,
      );
    expect([...(await consents())]).toEqual([{ purpose: 'apply_to_job', job_id: qa, text_version: 'apply-to-job-v1' }]);
    expect((await openPage(user.id, user.email)).map((a) => a.id)).toEqual([id]);
    expect(await consents()).toHaveLength(1);
  });

  // SAFETY: mutation check: takeGuestApplications without its key filter, policy USING (true) -> this test failed
  it("another account's verified email claims nobody else's guest application", async () => {
    await guestApplied(qa, 'lina.haddad@example.com', 'Lina Haddad');
    const before = await count('candidate_accounts.guest_application');
    expect(await openPage('0190d4a2-0000-7000-8000-00000000c701', 'someone.else@example.com')).toEqual([]);
    expect(await count('candidate_accounts.guest_application')).toBe(before);
    // Row-level security alone: with no filter, a transaction sees no claim but its own scope's.
    const seen = await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`select 1 from candidate_accounts.guest_application`),
    );
    expect(seen).toHaveLength(0);
  });

  it('two sign-ins at once link a guest application once', async () => {
    const email = 'nour.twice@example.com';
    const nour = '0190d4a2-0000-7000-8000-00000000c702';
    await guestApplied(sae, email, 'Nour Saleh');
    await Promise.all([openPage(nour, email), openPage(nour, email)]);
    expect(await count(`candidate_accounts.consent where account_id = '${nour}'`)).toBe(1);
  });
});

// AIV-P3-013.
const evidenceModule = (): EvidenceContract =>
  createEvidence(
    workspaces,
    createAudit(app, () => NOW),
    () => NOW,
  );
/** A recruiter's request to `candidateId` about two open claims on the job: its id and the emailed link's token. */
async function sendRequest(candidateId: string, jobId: string) {
  const evidence = evidenceModule();
  const rubric = await withWorkspace(app, w1, (tx) => createApprovedRubricReads().approvedRubric(tx, w1, jobId));
  const competencies = (rubric?.competencies ?? []).slice(0, 2);
  return as(async (ctx) => {
    for (const { id, name } of competencies)
      await evidence.recordEvidence(ctx, {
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
            excerpt: `Synthetic claim about ${name}`,
            excerptSpan: 'page 2',
            provenance: 'claim',
            strength: 'supporting',
            limit: 'Synthetic limit statement.',
            competencies: [{ jobId, competencyId: id, level: 4 }],
          },
        ],
        synthetic: true,
      });
    const draft = await evidence.createDraftRequest(ctx, { candidateId, jobId });
    const { portalToken } = await evidence.sendRequest(
      ctx,
      draft.id,
      { message: 'Hi, a link please.', reason: 'Synthetic: missing evidence', followUp: false },
      async () => ({ messageId: crypto.randomUUID() }),
    );
    return { requestId: draft.id, token: portalToken, names: competencies.map((c) => c.name) };
  });
}
/** "I cannot share this. I would rather walk through it in the interview." for every item. */
const ratherInInterview = async (
  key: Parameters<ReturnType<typeof portal>['openPortal']>[0],
): Promise<PortalAnswer[]> =>
  ((await portal().openPortal(key))?.items ?? []).map(({ competencyId }) => ({
    competencyId,
    link: null,
    fileId: null,
    interview: true,
  }));
const statusOfRequest = async (requestId: string) =>
  (await admin.execute<{ status: string }>(sql`select status from evidence.request where id = ${requestId}`))[0]
    ?.status;

const listOf = (accountId: string) => listMyApplications(listPorts(), accountId);
const mineOf = (accountId: string, requestId: string) => findMyRequest(listPorts(), accountId, requestId);
/** A candidate the recruiter added, who never used the candidate site, and a request to them. */
async function recruiterAdded(name: string, email: string) {
  const person = { displayName: name, synthetic: true, identifiers: [{ type: 'email' as const, value: email }] };
  const { personId, applicationId } = await as((ctx) =>
    intake.receiveApplication(ctx, { jobId: sae, source: 'email', person }),
  );
  return { personId, applicationId, ...(await sendRequest(personId, sae)) };
}

const at = (time: string) => new Date(`2026-11-20T${time}:00.000Z`);
const syntheticPerson = async () => {
  const id = crypto.randomUUID();
  await admin.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic, created_at)
    values (${id}, ${w1}, 'Synthetic Person', '{}', '{}', true, ${at('08:00').toISOString()})`);
  return id;
};
const mergedBetween = (survivor: string, merged: string, from: string, until: string | null) =>
  admin.execute(sql`insert into candidates.merge (id, workspace_id, survivor_id, merged_id, reason, automatic, merged_at,
      undo_until, moved, undone_at, undone_by, undo_reason)
    values (gen_random_uuid(), ${w1}, ${survivor}, ${merged}, 'Synthetic.', true, ${at(from).toISOString()},
      ${at('23:00').toISOString()}, '{}', ${until && at(until).toISOString()}, ${until && ALEX}, ${until && 'Synthetic.'})`);
const leadsTo = (id: string, time: string) =>
  withWorkspace(app, w1, (tx) => survivingPersonAsSystem(tx, w1, id, at(time)));

/** The codes the link emails queued (AIV-P1-409), newest last: what the address on file would read. */
const emailedCodes: string[] = [];

/**
 * Links `accountId`, signed in with `verifiedEmail`, as apps/web's `sendAndLink` wires it (server/candidateApplications.ts
 * `linkPorts`), in the sending transaction; `outcome.value` is what it did.
 */
const linkFor =
  (accountId: string, verifiedEmail: string, outcome: { value?: LinkOutcome } = {}) =>
  async (scope: PortalScope) => {
    const notifications = createNotifications({
      encryptionKey: EMAIL_KEY,
      origin: 'https://credalent.example',
      synthetic: true,
      now: () => NOW,
    });
    outcome.value = await linkAnsweredRequest(
      {
        accounts: candidateAccountsIn(scope.tx, () => NOW),
        survivingPerson: survivingPersonAsSystem,
        emailOnFile: personHasEmailAsSystem,
        sendCode: async (tx, workspaceId, personId, { id, code }) => {
          const to = await addressOnFileAsSystem(tx, workspaceId, personId);
          if (!to) return false;
          emailedCodes.push(code);
          await notifications.queueEmail(
            { tx, workspaceId },
            {
              template: 'link-code',
              to,
              causedBy: id,
              sender: credalentSender('Credalent'),
              data: { code, deleteUrl: notifications.deleteUrl(workspaceId, personId) },
            },
          );
          return true;
        },
        lockAccount: async () => undefined,
        linked: async () => undefined,
        audit: createAudit(app, () => NOW),
      },
      { id: accountId, verifiedEmail },
      scope,
    );
  };

/** The code `accountId` typed, at `when`, as apps/web's `confirmMyLinkCode` wires it. */
const confirmAs = (accountId: string, code: string, when = NOW) =>
  confirmLinkCode(
    {
      accounts: createCandidateAccounts(app, () => when),
      accountsIn: (tx) => candidateAccountsIn(tx, () => when),
      inWorkspace: (workspaceId, work) => withWorkspace(app, workspaceId, work),
      survivingPerson: survivingPersonAsSystem,
      lockAccount: async () => undefined,
      linked: async () => undefined,
      audit: createAudit(app, () => when),
    },
    accountId,
    code,
  );

/** The workspace's `candidate_accounts.application_linked` entries about `personId`. */
const linkEntries = (personId: string) =>
  admin.execute<{ actor_type: string; actor_id: string; after: Record<string, unknown> }>(sql`
    select actor_type, actor_id, after from audit.entry
    where action = 'candidate_accounts.application_linked' and subject_id = ${personId} order by seq`);

describe('Feature: Evidence requests in My applications', () => {
  const SALMA = '0190d4a2-0000-7000-8000-00000000c801';
  const OMAR = '0190d4a2-0000-7000-8000-00000000c802';
  const STRANGER = '0190d4a2-0000-7000-8000-00000000c803';
  // SAFETY: mutation check: removed the `request.id === requestId` comparison from findMyRequest -> this test failed
  it("Scenario: A waiting request is shown, answered from the account, and another candidate's cannot be opened", async () => {
    const { personId, applicationId } = await apply(
      sae,
      { name: 'Salma Idris' },
      { accountId: SALMA, verifiedEmail: 'salma.idris@example.com' },
    );
    const { requestId, names } = await sendRequest(personId, sae);
    expect((await listOf(SALMA))[0]?.request).toEqual({
      id: requestId,
      state: 'waiting',
      count: 2,
      names: expect.any(Array),
    });
    expect((await listOf(SALMA))[0]?.request?.names.toSorted()).toEqual(names.toSorted());

    // Scenario: Another candidate's request cannot be opened, by someone with a request of their own on the same job.
    const stranger = await apply(
      sae,
      { name: 'Rami Khalil' },
      { accountId: STRANGER, verifiedEmail: 'rami.khalil@example.com' },
    );
    const theirs = await sendRequest(stranger.personId, sae);
    expect(await mineOf(STRANGER, theirs.requestId)).toEqual({ workspaceId: w1, requestId: theirs.requestId });
    expect(await mineOf(STRANGER, requestId)).toBeNull();

    const key = await mineOf(SALMA, requestId);
    if (!key) throw new Error('her own request was not found');
    const page = await portal().openPortal(key);
    expect(page).toMatchObject({ jobTitle: 'Senior AI Engineer', candidateName: 'Salma Idris', answered: false });
    // Scenario: Sharing nothing is allowed: the request is answered and the application stays as it was.
    expect(await portal().saveAnswers(key, await ratherInInterview(key), true)).toBe('sent');
    expect(await statusOfRequest(requestId)).toBe('answered');
    expect((await listOf(SALMA))[0]).toMatchObject({
      id: applicationId,
      stage: 'received',
      request: { state: 'sent' },
    });
    // A second send, from another tab or the emailed link, overwrites nothing.
    expect(await portal().saveAnswers(key, [], false)).toBe('answered');
  });

  it('Scenario: Answering an emailed request while signed in links it with consent, and the workspace learns nothing', async () => {
    const { personId, applicationId, requestId, token } = await recruiterAdded(
      'Omar Al Suwaidi',
      'omar.alsuwaidi@example.com',
    );
    expect(await mineOf(OMAR, requestId)).toBeNull();
    const outcome: { value?: LinkOutcome } = {};
    const sent = await portal().saveAnswers(
      token,
      await ratherInInterview(token),
      true,
      linkFor(OMAR, 'Omar.AlSuwaidi@example.com', outcome),
    );
    expect(outcome.value).toBe('linked');
    expect(sent).toBe('sent');
    const [consent] = await admin.execute(
      sql`select purpose, job_id, text_version from candidate_accounts.consent where account_id = ${OMAR}`,
    );
    expect(consent).toEqual({
      purpose: 'answer_evidence_request',
      job_id: sae,
      text_version: 'answer-evidence-request-v1',
    });
    const links = await accounts.withAccount(OMAR, (ctx) => accounts.listMyWorkspaceLinks(ctx));
    expect(links).toEqual([
      expect.objectContaining({ workspaceCandidateId: personId, reason: 'answered_evidence_request' }),
    ]);
    expect((await listOf(OMAR)).map((a) => [a.id, a.title])).toEqual([[applicationId, 'Senior AI Engineer']]);
    // AIV-P1-409 Scenario: The link is audited with opaque ids only: the link and the method, no account id, email or name.
    expect(await linkEntries(personId)).toEqual([
      { actor_type: 'candidate', actor_id: personId, after: { link: links[0]?.id, method: 'email-match' } },
    ]);

    // Scenario: The workspace does not learn about the account: its id is in no table outside candidate_accounts.
    const tables = await admin.execute<{ schema: string; name: string }>(sql`
      select n.nspname as schema, c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname not in ('information_schema', 'candidate_accounts') and n.nspname not like 'pg_%'`);
    for (const { schema, name } of tables) {
      const [held] = await admin.execute<{ n: number }>(
        sql`select count(*)::int as n from ${sql.identifier(schema)}.${sql.identifier(name)} t where row_to_json(t)::text like ${`%${OMAR}%`}`,
      );
      expect(held?.n, `${schema}.${name}`).toBe(0);
    }
  });

  it('Scenario: Answering without consent links nothing; a link that fails sends nothing', async () => {
    const { requestId, token } = await recruiterAdded('Yasmin Farouk', 'yasmin.farouk@example.com');
    const tables = ['candidate_accounts.consent', 'candidate_accounts.workspace_link'];
    const before = await Promise.all(tables.map(count));
    const answers = await ratherInInterview(token);
    await expect(
      portal().saveAnswers(token, answers, true, () => Promise.reject(new Error('link failed'))),
    ).rejects.toThrow('link failed');
    expect(await statusOfRequest(requestId)).toBe('opened');

    expect(await portal().saveAnswers(token, answers, true)).toBe('sent');
    expect(await statusOfRequest(requestId)).toBe('answered');
    expect(await Promise.all(tables.map(count))).toEqual(before);
  });

  // SAFETY: mutation check: removed the splitSince check from survivingPersonAsSystem -> this test failed
  it("a link made during a wrong merge never opens the other person's later request, once the merge is undone", async () => {
    const account = '0190d4a2-0000-7000-8000-00000000c804';
    const layla = await recruiterAdded('Layla Nasser', 'layla.nasser@example.com');
    const other = await as((ctx) =>
      intake.receiveApplication(ctx, {
        jobId: sae,
        source: 'referral',
        person: {
          displayName: 'Laila Nasir',
          synthetic: true,
          identifiers: [{ type: 'email', value: 'laila.nasir@example.com' }],
        },
      }),
    );
    const { mergeId } = await as((ctx) =>
      candidates.mergePeople(ctx, other.personId, layla.personId, 'Synthetic: same person.'),
    );
    const answers = await ratherInInterview(layla.token);
    await portal().saveAnswers(layla.token, answers, true, (scope) => {
      expect(scope.request.candidateId).toBe(other.personId);
      return linkFor(account, 'layla.nasser@example.com')(scope);
    });
    expect(await listOf(account)).toHaveLength(1);

    await as((ctx) => candidates.unmergePeople(ctx, mergeId, 'Synthetic: two different people.'));
    const { requestId } = await sendRequest(other.personId, sae);
    expect(await listOf(account)).toEqual([]);
    expect(await mineOf(account, requestId)).toBeNull();
  });

  // SAFETY: mutation check: removed the survivingPerson check from linkAnsweredRequest -> this test failed
  it('a request sent during a wrong merge links nobody once the merge is undone, and still answers without linking', async () => {
    const account = '0190d4a2-0000-7000-8000-00000000c805';
    const people = [];
    for (const name of ['Dana Saleh', 'Dana Salem'])
      people.push(
        await as((ctx) =>
          intake.receiveApplication(ctx, {
            jobId: sae,
            source: 'referral',
            person: {
              displayName: name,
              synthetic: true,
              identifiers: [{ type: 'email', value: `${name.toLowerCase().replace(' ', '.')}@example.com` }],
            },
          }),
        ),
      );
    const [survivor = '', merged = ''] = people.map((p) => p.personId);
    const { mergeId } = await as((ctx) => candidates.mergePeople(ctx, survivor, merged, 'Synthetic: same person.'));
    const { requestId, token } = await sendRequest(survivor, sae);
    await as((ctx) => candidates.unmergePeople(ctx, mergeId, 'Synthetic: two different people.'));
    const answers = await ratherInInterview(token);
    await expect(
      portal().saveAnswers(token, answers, true, linkFor(account, 'dana.saleh@example.com')),
    ).rejects.toThrow('request not linkable');
    expect([await statusOfRequest(requestId), await listOf(account)]).toEqual(['opened', []]);
    expect(await portal().saveAnswers(token, answers, true)).toBe('sent');
  });

  // SAFETY: mutation check: removed the merged_at bound, the undone_at bound, then the recursion from splitSince -> each time this test failed
  it('a link is closed only when it was made during a merge that was undone, directly or through a chain', async () => {
    const [m, s, t, kept] = [
      await syntheticPerson(),
      await syntheticPerson(),
      await syntheticPerson(),
      await syntheticPerson(),
    ];
    await mergedBetween(s, m, '10:00', '12:00');
    expect(await leadsTo(s, '09:00')).toBe(s);
    expect(await leadsTo(s, '11:00')).toBeNull();
    expect(await leadsTo(s, '12:01')).toBeNull();
    expect(await leadsTo(s, '12:02')).toBe(s);
    expect(await leadsTo(m, '11:00')).toBe(m);
    // A chain: while M was part of S, S was part of T. T and S are still one; only M was split off.
    await mergedBetween(t, s, '10:30', null);
    expect(await leadsTo(t, '11:00')).toBeNull();
    expect(await leadsTo(t, '10:15')).toBe(t);
    // A merge that stands closes nothing.
    await mergedBetween(kept, t, '13:00', null);
    expect(await leadsTo(kept, '14:00')).toBe(kept);
  });

  // SAFETY: mutation check: email-match check removed from the link use case -> forwarded-link-cannot-bind test failed
  it('AIV-P1-409 Scenario: a forwarded link cannot bind another account; the code sent to the address on file can', async () => {
    const maria = '0190d4a2-0000-7000-8000-00000000c811';
    const { personId, applicationId, requestId, token } = await recruiterAdded('Rana Malik', 'rana.malik@example.com');
    const outcome: { value?: LinkOutcome } = {};
    const tables = ['candidate_accounts.consent', 'candidate_accounts.workspace_link'];
    const before = await Promise.all(tables.map(count));
    // Plus-addressing is not folded: a look-alike address is another person's.
    const sent = await portal().saveAnswers(
      token,
      await ratherInInterview(token),
      true,
      linkFor(maria, 'rana.malik+maria@example.com', outcome),
    );
    // The answer still goes through the portal token; nothing is linked.
    expect([sent, outcome.value, await statusOfRequest(requestId)]).toEqual(['sent', 'codeSent', 'answered']);
    expect(await Promise.all(tables.map(count))).toEqual(before);
    expect(await linkEntries(personId)).toEqual([]);
    // Scenario: The unlinked account sees nothing of the candidate.
    expect(await listOf(maria)).toEqual([]);
    expect(await mineOf(maria, requestId)).toBeNull();
    // The code went to the address on file, sealed, caused by the waiting code's row, never by the account.
    const [code] = await admin.execute<{ id: string; code_hash: string; attempts: number }>(
      sql`select id, code_hash, attempts from candidate_accounts.link_code where account_id = ${maria}`,
    );
    const [message] = await admin.execute<{ template: string; sealed: string }>(
      sql`select template, sealed from notifications.message where caused_by = ${code?.id}`,
    );
    expect(message?.template).toBe('link-code');
    expect(message?.sealed).not.toContain('rana.malik@example.com');
    const typed = emailedCodes.at(-1) ?? '';
    expect(code?.code_hash).not.toContain(typed);

    // Scenario: A wrong code does not link, and counts a try.
    const wrong = typed === '000000' ? '000001' : '000000';
    expect(await confirmAs(maria, wrong)).toBe('wrong');
    expect(await listOf(maria)).toEqual([]);
    // Scenario: An expired code does not link (15 minutes from sending).
    expect(await confirmAs(maria, typed, new Date(NOW.getTime() + 15 * 60_000))).toBe('expired');
    expect(await listOf(maria)).toEqual([]);

    // Scenario: The code path links, audited with the method "code".
    expect(await confirmAs(maria, typed, new Date(NOW.getTime() + 14 * 60_000))).toBe('linked');
    expect((await listOf(maria)).map((a) => a.id)).toEqual([applicationId]);
    const [link] = await accounts.withAccount(maria, (ctx) => accounts.listMyWorkspaceLinks(ctx));
    expect(await linkEntries(personId)).toEqual([
      { actor_type: 'candidate', actor_id: personId, after: { link: link?.id, method: 'code' } },
    ]);
    // A used code links nothing again.
    expect(await confirmAs(maria, typed)).toBe('expired');
  });

  // SAFETY: mutation check: removed the attempts bound from redeemable -> this test failed
  it('AIV-P1-409: five wrong codes spend the code, the right one included; another account cannot use it', async () => {
    const [maria, rami] = ['0190d4a2-0000-7000-8000-00000000c812', '0190d4a2-0000-7000-8000-00000000c813'];
    const { token } = await recruiterAdded('Hessa Al Mazrouei', 'hessa.almazrouei@example.com');
    await portal().saveAnswers(token, await ratherInInterview(token), true, linkFor(maria, 'maria.santos@example.com'));
    const typed = emailedCodes.at(-1) ?? '';
    // Salted with the account: the right digits from another account find no code of theirs.
    expect(await confirmAs(rami, typed)).toBe('expired');
    const wrong = typed === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i++) expect(await confirmAs(maria, wrong)).toBe('wrong');
    expect(await confirmAs(maria, wrong)).toBe('expired');
    expect(await confirmAs(maria, typed)).toBe('expired');
    expect(await listOf(maria)).toEqual([]);
  });

  it('never links on "Save and finish later"', async () => {
    const { token } = await recruiterAdded('Tariq Haddad', 'tariq.haddad@example.com');
    const onSent = vi.fn(async () => undefined);
    expect(await portal().saveAnswers(token, await ratherInInterview(token), false, onSent)).toBe('saved');
    expect(onSent).not.toHaveBeenCalled();
  });

  it('a job that was never published shows its title and no listing', async () => {
    const draft = await as((ctx) =>
      jobs.createJob(ctx, {
        title: 'Data Engineer',
        jobType: 'ai_llm_engineering',
        description: 'Data Engineer, synthetic.',
        synthetic: true,
      }),
    );
    expect(await withWorkspace(app, w1, (tx) => readListingAsSystem(tx, w1, draft.id))).toEqual({
      title: 'Data Engineer',
      descriptor: null,
      location: null,
      slug: null,
    });
  });
});

/** What the apply form posts. */
const applyForm = (patch: object = {}) => ({
  slug: saeSlug,
  applyKey: freshKey(),
  fullName: 'Priya Nair',
  shownEmail: 'maha.farsi@example.com',
  location: '',
  cvFileId: null,
  workLinks: ['', ''],
  consent: true,
  ...patch,
});

/** An identity user with a verified email, signed up as a candidate unless `complete` is false. */
async function candidate(email: string, complete = true) {
  const { id } = await createIdentity(app, { trustedIssuer: ISSUER }).upsertUserFromIdToken(
    signInToken(email, email, true),
  );
  if (complete)
    await accounts.withAccount(id, (ctx) =>
      accounts.signUp(ctx, { fullName: 'Synthetic Candidate', workType: 'ai_llm_engineering' }),
    );
  return id;
}

// AIV-P3-016: the apply form's own server actions, called as a browser can call them, over the real modules.
describe('Feature: A free account to apply', () => {
  type Uploaded = { ok: true; fileId: string; uploadUrl: string } | { ok: false; error: string };
  type Actions = {
    sendApplication: (input: unknown) => Promise<{ ok: boolean; error?: string }>;
    requestApplyUpload: (slug: unknown, applyKey: unknown, input: unknown) => Promise<Uploaded>;
    completeApplyUpload: (slug: unknown, applyKey: unknown, fileId: unknown) => Promise<string | null>;
    applyUploadStatus: (slug: unknown, applyKey: unknown, fileId: unknown) => Promise<string | null>;
  };
  const CV = { purpose: 'cv', fileName: 'cv.pdf', contentType: PDF, size: 30 };
  const TABLES = [
    'intake.application',
    'intake.application_source',
    'intake.outbox',
    'candidates.person',
    'files.file',
    'notifications.message',
    'candidate_accounts.consent',
    'candidate_accounts.workspace_link',
    'audit.entry',
  ];
  const written = () => Promise.all(TABLES.map(count));
  let actions: Actions;
  let maha: string;
  let dana: string;

  beforeAll(async () => {
    web.db = () => app;
    web.uploads = () => uploads;
    web.identity = () => createIdentity(app, { trustedIssuer: ISSUER });
    // A variable path: the app's own tsconfig checks the file, not this suite's.
    const path = join(import.meta.dirname, '../../../apps/web/src/features/candidate-apply/services/apply.ts');
    actions = (await import(path)) as Actions;
    [maha, dana] = [await candidate('maha.farsi@example.com'), await candidate('dana.aziz@example.com')];
  });

  // SAFETY: mutation check: removed the session check from sendApplication -> this test failed
  // SAFETY: mutation check: removed the session check from asUploader (the three upload actions) -> this test failed
  // SAFETY: mutation check: accepted an account with sign-up not finished -> this test failed (the application was sent)
  it('Scenario: A guest cannot apply by calling the server: each action is refused and nothing is written', async () => {
    web.session = maha;
    const applyKey = freshKey();
    const upload = await actions.requestApplyUpload(saeSlug, applyKey, CV);
    const fileId = upload.ok ? upload.fileId : '';
    expect(await actions.applyUploadStatus(saeSlug, applyKey, fileId)).toBe('pending');
    // Signed out, and signed in with sign-up not finished: the same refusals, even with a real form's key and file.
    for (const session of [null, await candidate('unfinished@example.com', false)]) {
      web.session = session;
      const before = await written();
      expect(await actions.sendApplication(applyForm({ applyKey }))).toEqual({ ok: false, error: 'accountNeeded' });
      expect(await actions.requestApplyUpload(saeSlug, applyKey, CV)).toEqual({ ok: false, error: 'accountNeeded' });
      expect(await actions.completeApplyUpload(saeSlug, applyKey, fileId)).toBe('accountNeeded');
      expect(await actions.applyUploadStatus(saeSlug, applyKey, fileId)).toBe('accountNeeded');
      expect(await written()).toEqual(before);
    }
    web.session = maha;
    expect(await actions.applyUploadStatus(saeSlug, applyKey, fileId)).toBe('pending');
  });

  it("the application's email is the account's verified one; an email posted with the form is refused", async () => {
    web.session = maha;
    const before = await written();
    expect(await actions.sendApplication(applyForm({ email: 'someone.else@example.com' }))).toEqual({
      ok: false,
      error: 'invalid',
    });
    expect(await written()).toEqual(before);
    expect(await actions.sendApplication(applyForm({ fullName: 'Maha Farsi' }))).toEqual({ ok: true });
    const people = await admin.execute<{ emails: string[] }>(
      sql`select emails from candidates.person where display_name = 'Maha Farsi'`,
    );
    expect([...people]).toEqual([{ emails: ['maha.farsi@example.com'] }]);
    expect((await mine(maha)).map((a) => a.title)).toEqual(['Senior AI Engineer']);
  });

  // SAFETY: mutation check: removed the shownEmail comparison -> this test failed (the form went out as the other account)
  it('a form opened as one account is never sent as another that signed in since', async () => {
    web.session = dana;
    const before = await written();
    expect(await actions.sendApplication(applyForm())).toEqual({ ok: false, error: 'accountChanged' });
    expect(await written()).toEqual(before);
  });

  // SAFETY: mutation check: left the account out of ownKey's hash -> this test failed (the other account read the upload's status)
  it("one account never reaches another's upload, even with its form key and file id", async () => {
    const applyKey = freshKey();
    const body = Buffer.from('%PDF-1.7\nsynthetic CV, Maha\n');
    // The session had ended when the CV was first chosen; signed in again, the same form uploads it and sends it.
    web.session = null;
    expect(await actions.requestApplyUpload(qaSlug, applyKey, { ...CV, size: body.length })).toMatchObject({
      error: 'accountNeeded',
    });
    web.session = maha;
    const upload = await actions.requestApplyUpload(qaSlug, applyKey, { ...CV, size: body.length });
    if (!upload.ok) throw new Error(upload.error);
    const put = await fetch(upload.uploadUrl, {
      method: 'PUT',
      body: new Uint8Array(body),
      headers: { 'x-ms-blob-type': 'BlockBlob', 'x-ms-blob-content-type': PDF },
    });
    expect(put.status).toBe(201);
    const { fileId } = upload;
    const theft = applyForm({ slug: qaSlug, fullName: 'Dana Aziz', applyKey, cvFileId: fileId });

    web.session = dana;
    expect(await actions.applyUploadStatus(qaSlug, applyKey, fileId).catch(() => null)).toBeNull();
    expect(await actions.completeApplyUpload(qaSlug, applyKey, fileId).catch(() => null)).toBeNull();
    web.session = maha;
    expect(await actions.completeApplyUpload(qaSlug, applyKey, fileId)).toBe('clean');
    web.session = dana;
    const before = await written();
    expect(await actions.sendApplication({ ...theft, shownEmail: 'dana.aziz@example.com' })).toEqual({
      ok: false,
      error: 'cvNotAccepted',
    });
    expect(await written()).toEqual(before);

    web.session = maha;
    expect(await actions.sendApplication({ ...theft, fullName: 'Maha Farsi' })).toEqual({ ok: true });
    expect(await count(`intake.application_source where file_ids = array['${fileId}']::uuid[]`)).toBe(1);
    // The workspace's rows never hold the account id (ADR-009).
    expect(await count(`files.file t where row_to_json(t)::text like '%${maha}%'`)).toBe(0);
    expect(await count(`intake.application_source t where row_to_json(t)::text like '%${maha}%'`)).toBe(0);
  });

  // SAFETY: mutation check: removed candidateSite() from an upload action -> this test failed
  it('Scenario: Closed while the pilot runs: each action answers 404 before it reads any input', async () => {
    web.session = maha;
    web.pilot = 'on';
    const read = vi.fn();
    const input = new Proxy({}, { get: read, has: read, ownKeys: read, getOwnPropertyDescriptor: read });
    const before = await written();
    for (const call of [
      () => actions.sendApplication(input),
      () => actions.requestApplyUpload(input, input, input),
      () => actions.completeApplyUpload(input, input, input),
      () => actions.applyUploadStatus(input, input, input),
    ])
      await expect(call()).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
    expect(read).not.toHaveBeenCalled();
    expect(await written()).toEqual(before);
    web.pilot = 'off';
  });

  // SAFETY: mutation check: `paused` in server/candidateApplications.ts made to answer false -> this test failed
  it('AIV-P2-037: while their workspace is suspended their applications read as paused, as apps/web wires the list', async () => {
    // Loaded by path, so this package's typecheck does not follow apps/web's "@/" imports.
    const { getMyApplications } = (await import(
      join(import.meta.dirname, '../../../apps/web/src/server/candidateApplications.ts')
    )) as { getMyApplications: (userId: string) => Promise<{ paused?: boolean }[]> };
    const paused = async () => [
      ...new Set((await getMyApplications('0190d4a2-0000-7000-8000-00000000c601')).map((a) => a.paused)),
    ];
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${w1}`);
    try {
      expect(await paused()).toEqual([true]);
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${w1}`);
    }
    expect(await paused()).toEqual([false]);
  });
});

// AIV-P3-017: the apply form's own server actions over the real modules, with the candidate site's clock set per
// scenario in Dubai (UTC+4). The days are read again by every send and upload, at that moment.
describe('Feature: Application open and close dates on a job', () => {
  type Actions = {
    sendApplication: (input: unknown) => Promise<{ ok: boolean; error?: string; closedOn?: string }>;
    requestApplyUpload: (slug: unknown, applyKey: unknown, input: unknown) => Promise<{ ok: boolean; error?: string }>;
  };
  const CV = { purpose: 'cv', fileName: 'cv.pdf', contentType: PDF, size: 30 };
  const TABLES = ['intake.application', 'files.file', 'notifications.message', 'candidate_accounts.consent'];
  const written = () => Promise.all(TABLES.map(count));
  let actions: Actions;
  let mle: string;
  let slug: string;
  let signUps = 0;
  /** A fresh candidate account signed in, and its form for this job. */
  const signedInForm = async (patch: object = {}) => {
    const email = `dated.${++signUps}@example.com`;
    web.session = await candidate(email);
    return applyForm({ slug, shownEmail: email, fullName: 'Synthetic Candidate', ...patch });
  };
  const stages = async () =>
    [
      ...(await admin.execute<{ stage: string }>(
        sql`select stage from intake.application where job_id = ${mle} order by received_at, id`,
      )),
    ].map((r) => r.stage);
  const jobStage = async () => (await as((ctx) => jobs.getJob(ctx, mle)))?.stage;

  beforeAll(async () => {
    web.db = () => app;
    web.uploads = () => uploads;
    web.identity = () => createIdentity(app, { trustedIssuer: ISSUER });
    const path = join(import.meta.dirname, '../../../apps/web/src/features/candidate-apply/services/apply.ts');
    actions = (await import(path)) as Actions;
    mle = (
      await as((ctx) =>
        jobs.createJob(ctx, {
          title: 'Applied ML Engineer',
          jobType: 'ai_llm_engineering',
          description: 'Applied ML Engineer, synthetic.',
          synthetic: true,
        }),
      )
    ).id;
    await approved(mle, SAE_RUBRIC);
    await as((ctx) =>
      jobs.publishJob(ctx, mle, {
        publicDescriptor: 'An AI start-up',
        applicationsOpenOn: '2026-12-14',
        applicationsCloseOn: '2026-12-31',
      }),
    );
    const listed = await createPublicJobs(app, () => dubai('2026-12-20T12:00:00')).listPublicJobs();
    slug = listed.find((j) => j.title === 'Applied ML Engineer')?.slug ?? '';
  });

  afterAll(() => {
    web.now = null;
  });

  it('Scenario Outline: The clock decides, at the moment of the request: the send', async () => {
    for (const [time, result] of [
      ['2026-12-13T23:59:00', { ok: false, error: 'gone' }],
      ['2026-12-14T00:00:00', { ok: true }],
      ['2026-12-31T23:59:00', { ok: true }],
      ['2027-01-01T00:00:00', { ok: false, error: 'closed', closedOn: '2026-12-31' }],
    ] as const) {
      web.now = dubai(time);
      const form = await signedInForm();
      const before = await written();
      expect(await actions.sendApplication(form), time).toEqual(result);
      if (!result.ok) expect(await written(), time).toEqual(before);
    }
    expect(await stages()).toEqual(['new', 'new']);
  });

  // SAFETY: mutation check: sendApplication no longer refused a target past its close day (the days checked only when the
  // form opened) -> this test failed (not refused as closed)
  // SAFETY: mutation check: findApplyTarget ignored the days (its state forced to 'open') -> this test failed (the late form was sent)
  it('Scenario: A form opened before the deadline is refused after it: no application, file or email', async () => {
    web.now = dubai('2026-12-31T23:50:00');
    const form = await signedInForm();
    expect(await createApplyReads(app, () => dubai('2026-12-31T23:50:00')).findApplyTarget(slug)).toMatchObject({
      title: 'Applied ML Engineer',
    });
    web.now = dubai('2027-01-01T00:05:00');
    const before = await written();
    expect(await actions.requestApplyUpload(slug, form.applyKey, CV)).toEqual({ ok: false, error: 'failed' });
    expect(await actions.sendApplication(form)).toEqual({ ok: false, error: 'closed', closedOn: '2026-12-31' });
    expect(await written()).toEqual(before);
  });

  // SAFETY: mutation check: updateJobDetails moved the job to the closed stage when its applications closed -> this test failed
  it('Scenario: Only public applications stop: the stage, every application and nobody contacted; CVs can still be added', async () => {
    web.now = NOW;
    const [stage, applications, messages] = [await jobStage(), await stages(), await count('notifications.message')];
    // The recruiter closes applications now, with a close day already past (the jobs clock is NOW, 25 Nov 2026).
    await as(async (ctx) => {
      const job = await jobs.getJob(ctx, mle);
      if (!job) throw new Error('expected the job');
      await jobs.updateJobDetails(ctx, mle, {
        title: job.title,
        description: job.description,
        location: job.location,
        applicationsOpenOn: null,
        applicationsCloseOn: '2026-11-24',
      });
    });
    expect(await actions.sendApplication(await signedInForm())).toMatchObject({ ok: false, error: 'closed' });
    expect([await jobStage(), await stages(), await count('notifications.message')]).toEqual([
      stage,
      applications,
      messages,
    ]);
    const person = {
      displayName: 'Synthetic Added',
      synthetic: true,
      identifiers: [{ type: 'email' as const, value: 'synthetic.added@example.com' }],
    };
    await as((ctx) => intake.receiveApplication(ctx, { jobId: mle, source: 'email', person }));
    expect(await stages()).toEqual([...applications, 'new']);
  });
});
