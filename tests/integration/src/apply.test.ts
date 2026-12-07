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
  CvNotAccepted,
  findMyRequest,
  linkAnsweredRequest,
  listMyApplications,
  submitApplication,
  type ApplyPorts,
  type MyApplicationsPorts,
  type SignedIn,
} from '@credalent/candidate-accounts/composition';
import type { CandidatesContract } from '@credalent/candidates';
import {
  createCandidates,
  displayNamesInWorkspace,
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
import { createCandidateSite, createWorkspaces, workspaceActiveAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P3-008 "Apply for a job" against real PostgreSQL (as the non-owner aivera_app role) and Azurite: the apply form's
// read of a published job, its CV upload, and the one workspace transaction that writes the application, its outbox
// event, the consent and the workspace link, through the shipped `submitApplication` (candidate-accounts) with the real
// modules wired as the app wires them. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin of the demo workspace
const SARA = '0190d4a2-0000-7000-8000-00000000c501'; // a candidate account (identity user id)
const KEY = '0190d4a2-0000-7000-8000-00000000a901'; // a form's random upload key
const OTHER_KEY = '0190d4a2-0000-7000-8000-00000000a902';
const PDF = 'application/pdf';
const NOW = new Date('2026-11-25T09:00:00.000Z');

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

type Form = { email: string; name?: string; cvFileId?: string | null; links?: string[]; applyKey?: string };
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
  audit: createAudit(app, () => NOW),
});
const apply = (jobId: string, form: Form, signedIn: SignedIn, wired = ports()) =>
  submitApplication(
    wired,
    { workspaceId: w1, jobId },
    {
      applyKey: form.applyKey ?? freshKey(),
      fullName: form.name ?? 'Sara Al Qahtani',
      email: form.email,
      location: '',
      cvFileId: form.cvFileId ?? null,
      links: form.links ?? [],
    },
    signedIn,
  );
const SARA_SIGNED_IN: SignedIn = { accountId: SARA, verifiedEmail: 'sara.alqahtani@example.com' };
/** The guest's send, refused because its CV is not this form's clean upload. */
const refused = (jobId: string, form: Form) => expect(apply(jobId, form, null)).rejects.toThrow(CvNotAccepted);
const sha256 = (body: Buffer) => createHash('sha256').update(body).digest('hex');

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
});
const mine = (accountId: string) => listMyApplications(listPorts(), accountId);
const setStage = (applicationId: string, stage: string) =>
  admin.execute(sql`update intake.application set stage = ${stage} where id = ${applicationId}`);

const inbox = (jobId: string) => as((ctx) => intake.listNewApplications(ctx, jobId));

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
    const saeTarget = await reads.findApplyTarget(saeSlug);
    expect(saeTarget?.competencyCount).toBe(6);
    expect(saeTarget?.competencies.map((c) => c.name)).toEqual([
      'LLM systems in production',
      'Retrieval and evaluation',
    ]);
    const qaTarget = await reads.findApplyTarget(qaSlug);
    expect(qaTarget?.competencies.map((c) => c.name)).toEqual([
      'Test automation design',
      'Defect finding and reporting',
    ]);
    expect(qaTarget?.competencies[0]).toEqual({
      name: 'Test automation design',
      evidenceExpected: 'Evidence for Test automation design',
    });
    expect(JSON.stringify(qaTarget?.competencies)).not.toMatch(/weight|%/i);
  });

  it('a slug no open job has gives nothing: an unknown one, and a job that was taken down', async () => {
    expect(await reads.findApplyTarget('no-such-job-000000000000')).toBeNull();
    await as((ctx) => jobs.unpublishJob(ctx, qa));
    expect(await reads.findApplyTarget(qaSlug)).toBeNull();
    await as((ctx) => jobs.publishJob(ctx, qa, { publicDescriptor: 'A logistics platform' }));
    expect(await reads.findApplyTarget(qaSlug)).not.toBeNull();
  });

  it('Scenario: Sending an application as a guest: it lands in the recruiter Inbox as "Careers page", read with the applicant\'s consent', async () => {
    const cv = await uploadCv(KEY, Buffer.from('%PDF-1.7\nsynthetic CV one\n'));
    const done = await apply(
      sae,
      {
        email: 'lina.haddad@example.com',
        name: 'Lina Haddad',
        cvFileId: cv,
        links: ['https://github.com/example/llm-eval-harness'],
        applyKey: KEY,
      },
      null,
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
    // The outbox event and the audit entry were written with it, and a guest has no consent or link row.
    expect(await count(`intake.outbox where payload->>'sourceId' = '${sourceId}'`)).toBe(1);
    expect(await count(`audit.entry where action = 'application.received' and actor_type = 'candidate'`)).toBe(1);
    expect([await count('candidate_accounts.consent'), await count('candidate_accounts.workspace_link')]).toEqual([
      0, 0,
    ]);
  });

  it('Scenario: A signed-in application links my account to that workspace only', async () => {
    // The typed email is ignored for a signed-in candidate: the identity provider's verified one is used.
    const done = await apply(sae, { email: 'typed.by.anyone@example.com', name: 'Sara Al Qahtani' }, SARA_SIGNED_IN);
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
    await expect(apply(sae, { email: 'ignored@example.com' }, SARA_SIGNED_IN)).rejects.toMatchObject({
      code: 'already_applied',
    });
    expect(await Promise.all(tables.map(count))).toEqual(before);
    expect(await apply(qa, { email: 'ignored@example.com' }, SARA_SIGNED_IN)).toMatchObject({
      applicationId: expect.any(String),
    });
  });

  it('Scenario: Sending the same form twice is one application, with nothing written by the second', async () => {
    const key = freshKey();
    await apply(sae, { email: 'nour.saleh@example.com', name: 'Nour Saleh', applyKey: key }, null);
    const before = [
      await count('intake.application'),
      await count('intake.application_source'),
      await count('candidates.person'),
    ];
    await expect(
      apply(sae, { email: 'nour.saleh@example.com', name: 'Nour Saleh', applyKey: key }, null),
    ).rejects.toMatchObject({ code: 'already_applied' });
    expect([
      await count('intake.application'),
      await count('intake.application_source'),
      await count('candidates.person'),
    ]).toEqual(before);
  });

  // SAFETY: mutation check: routed an unverified applicant through findOrCreatePerson (matching by the typed email) -> this test failed (the guest joined the existing person)
  it("Scenario: A guest typing an existing person's email and CV never joins, merges with or learns about them", async () => {
    const cv = Buffer.from('%PDF-1.7\nsynthetic CV of Maria\n');
    // A recruiter's own record of Maria on this job, with her email and the hash of her CV.
    const maria = await as((ctx) =>
      intake.receiveApplication(ctx, {
        jobId: sae,
        source: 'linkedin',
        person: {
          displayName: 'Maria Santos',
          synthetic: true,
          identifiers: [
            { type: 'email', value: 'maria.santos@example.com' },
            { type: 'cv_hash', value: sha256(cv) },
          ],
        },
      }),
    );
    const guestKey = freshKey();
    const cvFile = await uploadCv(guestKey, cv);
    const tables = ['candidates.person_identifier', 'candidates.merge', 'intake.application_source'];
    const before = await Promise.all(tables.map(count));
    const [mariaSources] = await admin.execute<{ n: string }>(
      sql`select count(*) as n from intake.application_source where application_id = ${maria.applicationId}`,
    );
    // The same typed email and the same CV file: the answer is the one any guest gets, no error and no hint.
    const guest = await apply(
      sae,
      { email: 'MARIA.Santos@example.com', name: 'Mariam S.', cvFileId: cvFile, applyKey: guestKey },
      null,
    );
    expect(guest.personId).not.toBe(maria.personId);
    expect(guest.applicationId).not.toBe(maria.applicationId);
    // Nothing was attached to Maria, nothing merged, and her application gained no source.
    const after = await Promise.all(tables.map(count));
    expect(after).toEqual([before[0], before[1], (before[2] ?? 0) + 1]);
    expect(
      (
        await admin.execute<{ n: string }>(
          sql`select count(*) as n from intake.application_source where application_id = ${maria.applicationId}`,
        )
      )[0],
    ).toEqual(mariaSources);
    // The guest holds the email as contact only, so a person reviews it as a likely duplicate.
    expect(
      await admin.execute(sql`select 1 from candidates.person_identifier where person_id = ${guest.personId}`),
    ).toHaveLength(0);
    const [report] = await as((ctx) => candidates.detectDuplicates(ctx, [guest.personId]));
    expect(report?.possible).toEqual([
      { personId: maria.personId, displayName: 'Maria Santos', reason: 'same_contact' },
    ]);
  });

  it("Scenario: A signed-in candidate typing another person's email is linked to their own record, never the other's", async () => {
    const victim = await as((ctx) =>
      intake.receiveApplication(ctx, {
        jobId: sae,
        source: 'email',
        person: {
          displayName: 'Hamad Al Nuaimi',
          synthetic: true,
          identifiers: [{ type: 'email', value: 'hamad.alnuaimi@example.com' }],
        },
      }),
    );
    const omar = '0190d4a2-0000-7000-8000-00000000c504';
    const done = await apply(
      qa,
      { email: 'hamad.alnuaimi@example.com', name: 'Omar Rahman' },
      { accountId: omar, verifiedEmail: 'omar.rahman@example.com' },
    );
    expect(done.personId).not.toBe(victim.personId);
    const links = await accounts.withAccount(omar, (ctx) => accounts.listMyWorkspaceLinks(ctx));
    expect(links.map((l) => l.workspaceCandidateId)).toEqual([done.personId]);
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
        { email: 'ignored@example.com', name: 'Omar Rahman' },
        { accountId: '0190d4a2-0000-7000-8000-00000000c503', verifiedEmail: 'omar.rahman@example.com' },
        failing,
      ),
    ).rejects.toThrow('boom');
    expect(await Promise.all(tables.map(count))).toEqual(before);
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
            emailVerified: false,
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
    await refused(sae, { email: 'a.pending@example.com', cvFileId: pending, applyKey: KEY });
    await refused(sae, { email: 'a.other@example.com', cvFileId: clean, applyKey: OTHER_KEY });
    await refused(sae, {
      email: 'a.missing@example.com',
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
    await expect(apply(sae, { email: 'a.suspended@example.com' }, null)).rejects.toThrow(WorkspacePausedError);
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
    hudaSae = await apply(sae, { email: 'x@example.com', name: 'Huda Al Mansoori' }, huda);
    hudaQa = await apply(qa, { email: 'x@example.com', name: 'Huda Al Mansoori' }, huda);
    arjunSae = await apply(
      sae,
      { email: 'x@example.com', name: 'Arjun Mehta' },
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
      await setStage(arjunSae.applicationId, stage);
      expect((await mine(ARJUN)).map((a) => a.stage)).toEqual([expect.any(String)]);
    }
    await setStage(arjunSae.applicationId, 'new');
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
    const mineOnSae = await apply(sae, { email: 'x@example.com', name: 'Omar Aziz' }, omar);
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
    const onQa = await apply(qa, { email: 'x@example.com', name: 'Omar Aziz' }, omar);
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
    const { applicationId } = await apply(sae, { email: PRIYA, name: 'Priya Nair' }, null, confirming());
    const first = await deliver(applicationId, 202);
    expect(first.settled).toEqual(['complete']);
    expect(first.bodies).toHaveLength(1);
    expect(first.bodies[0]).toMatchObject({
      recipients: { to: [{ address: PRIYA }] },
      content: { subject: 'Application sent for Senior AI Engineer' },
    });
    // No recruiter sends it, so there is nobody to reply to; and no score, workspace or client is named.
    expect(first.bodies[0]).not.toHaveProperty('replyTo');
    expect(JSON.stringify(first.bodies[0])).toContain(
      'A recruiter will review your work against the six competencies.',
    );
    expect(JSON.stringify(first.bodies[0])).not.toMatch(/score|Demo Hiring Co|Priya Nair/i);
    const again = await deliver(applicationId, 202);
    expect(again).toEqual({ bodies: [], settled: ['complete'] });
    expect(await statusOf(applicationId)).toEqual(['sent']);
  });

  it('Scenario: Email failure does not lose the application: it stays recorded and the worker retries', async () => {
    const { applicationId } = await apply(sae, { email: 'b.retry@example.com' }, null, confirming());
    expect((await deliver(applicationId, 503)).settled).toEqual(['abandon']);
    expect(await count(`intake.application where id = '${applicationId}'`)).toBe(1);
    expect(await statusOf(applicationId)).toEqual(['queued']);
    expect((await deliver(applicationId, 202)).settled).toEqual(['complete']);
    expect(await statusOf(applicationId)).toEqual(['sent']);
  });

  // SAFETY: mutation check: called ports.confirm in the application's own transaction, with no savepoint -> this test failed
  it('a confirmation that cannot be queued is dropped, and the application and its claim stand', async () => {
    const notConfirmed = vi.fn();
    const { applicationId } = await apply(sae, { email: 'c.nomail@example.com' }, null, {
      ...ports(),
      // A failed statement: without a savepoint it would abort the whole transaction.
      confirm: (ctx) => ctx.tx.execute(sql`select 1 / 0`),
      notConfirmed,
    });
    expect(notConfirmed).toHaveBeenCalledOnce();
    expect(await count(`intake.application where id = '${applicationId}'`)).toBe(1);
    expect(await statusOf(applicationId)).toEqual([]);
  });

  it('a guest application that fails to commit keeps no claim and queues no email', async () => {
    const tables = ['candidate_accounts.guest_application', 'notifications.message', 'intake.application'];
    const before = await Promise.all(tables.map(count));
    const failing = { ...confirming(), audit: { record: () => Promise.reject(new Error('boom')) } };
    await expect(apply(sae, { email: PRIYA }, null, failing)).rejects.toThrow('boom');
    expect(await Promise.all(tables.map(count))).toEqual(before);
  });

  // SAFETY: mutation check: removed the isEmailVerified check from upsertUserFromIdToken (identity) -> this test failed
  it('Scenario: An unverified email links nothing; once verified, the guest applications are linked after sign-up', async () => {
    const identity = createIdentity(app, { trustedIssuer: ISSUER });
    await expect(identity.upsertUserFromIdToken(signInToken('priya', PRIYA, false))).rejects.toMatchObject({
      code: 'unverified_email',
    });
    expect(await count('candidate_accounts.guest_application')).toBeGreaterThan(0);

    const user = await identity.upsertUserFromIdToken(signInToken('priya', 'Priya.Nair@example.com', true));
    const [{ id, title } = { id: '', title: '' }, ...more] = await openPage(user.id, user.email);
    expect([title, more]).toEqual(['Senior AI Engineer', []]);
    // The consent is the one given on the form; the claim is gone, so opening the page again adds nothing.
    const consents = () =>
      admin.execute(
        sql`select purpose, job_id, text_version from candidate_accounts.consent where account_id = ${user.id}`,
      );
    expect([...(await consents())]).toEqual([
      { purpose: 'apply_to_job', job_id: sae, text_version: 'apply-to-job-v1' },
    ]);
    expect((await openPage(user.id, user.email)).map((a) => a.id)).toEqual([id]);
    expect(await consents()).toHaveLength(1);
  });

  // SAFETY: mutation check: takeGuestApplications without its key filter, policy USING (true) -> this test failed
  it("another account's verified email claims nobody else's guest application", async () => {
    await apply(qa, { email: 'lina.haddad@example.com', name: 'Lina Haddad' }, null);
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
    const account = '0190d4a2-0000-7000-8000-00000000c702';
    await apply(sae, { email, name: 'Nour Saleh' }, null);
    await Promise.all([openPage(account, email), openPage(account, email)]);
    expect(await count(`candidate_accounts.consent where account_id = '${account}'`)).toBe(1);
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
      { message: 'Hi, a link please.', followUp: false },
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

/** Links `accountId` as apps/web's `sendAndLink` does, in the sending transaction. */
const linkFor = (accountId: string) => (scope: PortalScope) =>
  linkAnsweredRequest(
    { accounts: candidateAccountsIn(scope.tx, () => NOW), survivingPerson: survivingPersonAsSystem },
    accountId,
    scope,
  );

describe('Feature: Evidence requests in My applications', () => {
  const SALMA = '0190d4a2-0000-7000-8000-00000000c801';
  const OMAR = '0190d4a2-0000-7000-8000-00000000c802';
  const STRANGER = '0190d4a2-0000-7000-8000-00000000c803';
  // SAFETY: mutation check: removed the `request.id === requestId` comparison from findMyRequest -> this test failed
  it("Scenario: A waiting request is shown, answered from the account, and another candidate's cannot be opened", async () => {
    const { personId, applicationId } = await apply(
      sae,
      { email: 'x@example.com', name: 'Salma Idris' },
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
      { email: 'x@example.com', name: 'Rami Khalil' },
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
    const sent = await portal().saveAnswers(token, await ratherInInterview(token), true, null, linkFor(OMAR));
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
      portal().saveAnswers(token, answers, true, null, () => Promise.reject(new Error('link failed'))),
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
    await portal().saveAnswers(layla.token, answers, true, null, (scope) => {
      expect(scope.request.candidateId).toBe(other.personId);
      return linkFor(account)(scope);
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
    await expect(portal().saveAnswers(token, answers, true, null, linkFor(account))).rejects.toThrow(
      'request not linkable',
    );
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

  it('never links on "Save and finish later"', async () => {
    const { token } = await recruiterAdded('Tariq Haddad', 'tariq.haddad@example.com');
    const onSent = vi.fn(async () => undefined);
    expect(await portal().saveAnswers(token, await ratherInInterview(token), false, null, onSent)).toBe('saved');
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
