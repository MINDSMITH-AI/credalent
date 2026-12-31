import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { BlobServiceClient, StorageSharedKeyCredential } from '@azure/storage-blob';
import { AzuriteContainer, type StartedAzuriteContainer } from '@testcontainers/azurite';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import type { CandidatesContract } from '@credalent/candidates';
import { createCandidates, createContactRecorder, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createConsumer, type Delivery, limiter } from '@credalent/db/consumer';
import type { FilesContract } from '@credalent/files';
import {
  createBlobStore,
  createCleanFileReader,
  createCvLinkFetcher,
  createFiles,
  type BlobStore,
  type Resolve,
} from '@credalent/files/composition';
import {
  IntakeError,
  type IntakeContract,
  type RowChoice,
  type RowMatch,
  SheetRowsChanged,
  type SheetImportView,
} from '@credalent/intake';
import { createEvidenceRecords } from '@credalent/evidence/composition';
import { applicationRecords, createIntake, createSheetImportHandler } from '@credalent/intake/composition';
import { createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { failUnmocked } from './unmocked.ts';

// AIV-P1-103: importing candidates from a CSV or Excel file, against real PostgreSQL (as the non-owner aivera_app role)
// and Azurite, through the worker's consumer as apps/backend/worker wires it. The sheet's CV links are answered by msw
// over Node's real HTTPS client with a stubbed resolver (93.184.215.14 stands in for a public address). Synthetic cast
// (docs/00-product/personas.md), @example.com addresses and .credalent.example hosts only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const xlsxFixture = join(import.meta.dirname, '..', 'fixtures', 'sheets', 'candidates-12.xlsx');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';
const SARA = '0190d4a2-0000-7000-8000-00000000a1e3';
const OMAR = '0190d4a2-0000-7000-8000-00000000a1e2';
const HUDA = '0190d4a2-0000-7000-8000-00000000d0da';
const NOW = new Date('2026-11-28T09:00:00.000Z');
/** When a person's record is created; moved on by a test that needs one older than another. */
let clock = NOW;
const PUBLIC = '93.184.215.14';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The 12 rows of tests/integration/fixtures/sheets/candidates-12.xlsx, as a CSV. */
const NAMES = [
  'Sara Al Qahtani',
  'Arjun Menon',
  'Huda Al Mansoori',
  'Daniel Novak',
  'Priya Nair',
  'Omar Al Suwaidi',
  'Maria Santos',
  'Hessa Al Mazrouei',
  'Karim Nasser',
  'Rana Khoury',
  'Anjali Iyer',
  'Tarek Mansour',
];
const emailOf = (name: string) => `${name.toLowerCase().replaceAll(' ', '.')}@example.com`;
const linkOf = (name: string) => `https://${name.split(' ')[0]?.toLowerCase()}.credalent.example/cv.pdf`;
const person = (name: string, link = '') => [name, emailOf(name), link];
const csvOf = (rows: string[][]) => Buffer.from(rows.map((r) => r.join(',')).join('\r\n'));
const TWELVE = csvOf([['Full name', 'E-mail', 'Resume URL'], ...NAMES.map((n) => [n, emailOf(n), linkOf(n)])]);

let pg: StartedPostgreSqlContainer;
let azurite: StartedAzuriteContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: ReturnType<typeof createJobs>;
let blobs: BlobStore;
let files: FilesContract;
let intake: IntakeContract;
let candidates: CandidatesContract;
let w1: string;
let w2: string;
let jobId: string;
/** A new job for the scenarios after the first, whose 12 people are on `jobId` from then on. */
let newJob: (title?: string, clientId?: string) => Promise<string>;

const resolve: Resolve = async (host) => (host.endsWith('.credalent.example') ? [{ address: PUBLIC, family: 4 }] : []);
const server = setupServer(
  http.get(`https://${PUBLIC}/gone.pdf`, () => new HttpResponse('Not here', { status: 404 })),
  http.get(`https://${PUBLIC}/cv.pdf`, ({ request }) => {
    return new HttpResponse(`%PDF-1.7\nsynthetic CV ${request.headers.get('host')}\n`, {
      headers: { 'content-type': 'application/pdf' },
    });
  }),
);

const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>, workspaceId = w1) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);

/** The browser's part (useDirectUpload): ask, PUT with the SAS URL, and with scanning off settle it at once. */
async function uploadSheet(body: Buffer, contentType = 'text/csv', fileName = 'candidates.csv') {
  const ticket = await as(ALEX, (ctx) =>
    files.requestUpload(ctx, { purpose: 'candidate_sheet', fileName, contentType, size: body.length }),
  );
  const put = await fetch(ticket.uploadUrl, {
    method: 'PUT',
    body: new Uint8Array(body),
    headers: { 'x-ms-blob-type': 'BlockBlob', 'x-ms-blob-content-type': contentType },
  });
  expect(put.status).toBe(201);
  expect(await as(ALEX, (ctx) => files.markCleanWithoutScan(ctx, ticket.fileId))).toBe('clean');
  return ticket.fileId;
}

/** Delivers every SheetImportRequested.v1 in intake.outbox to the worker's consumer; one already handled is skipped. */
async function runWorker() {
  const handler = createSheetImportHandler({
    readCleanFile: createCleanFileReader(blobs),
    fetchCv: createCvLinkFetcher({ db: app, blobs, malwareScanning: false, now: () => NOW, resolve }),
  });
  const consumer = createConsumer({
    slots: limiter(3),
    db: app,
    queue: 'pack-summary',
    handlers: [handler],
    now: () => NOW,
  });
  const rows = await admin.execute<{ id: string; workspace_id: string; payload: unknown }>(
    sql`select id, workspace_id, payload from intake.outbox where type = 'SheetImportRequested.v1' order by id`,
  );
  const settled: string[] = [];
  for (const row of rows) {
    const delivery: Delivery = {
      body: {
        id: row.id,
        type: 'SheetImportRequested.v1',
        workspaceId: row.workspace_id,
        payload: row.payload,
        occurredAt: NOW.toISOString(),
        correlationId: null,
      },
      deliveryCount: 1,
      complete: async () => void settled.push('complete'),
      abandon: async () => void settled.push('abandon'),
      deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
    };
    await consumer.handle(delivery);
  }
  return settled;
}

const view = (id: string, userId = ALEX, workspaceId = w1) =>
  as(userId, (ctx) => intake.getSheetImport(ctx, id), workspaceId);
const startImport = (fileId: string) =>
  as(ALEX, async (ctx) => (await intake.startSheetImport(ctx, { jobId, fileId })).sheetImportId);
const confirmMapping = (id: string, mapping: SheetImportView['mapping']) =>
  as(ALEX, (ctx) =>
    intake.confirmSheetMapping(ctx, {
      sheetImportId: id,
      mapping: { name: mapping.name ?? -1, email: mapping.email ?? -1, cvLink: mapping.cvLink, phone: mapping.phone },
    }),
  );
const addPeople = (id: string, choices?: RowChoice[], userId = ALEX) =>
  as(userId, (ctx) =>
    intake.addSheetImport(ctx, {
      sheetImportId: id,
      rightToProcessConfirmed: true,
      wordingKey: 'import.rightToProcess.v1',
      choices,
    }),
  );
const applicationsOnJob = async () =>
  Number(
    (await admin.execute<{ n: string }>(sql`select count(*) as n from intake.application where job_id = ${jobId}`))[0]
      ?.n,
  );

/** Upload, read and map a sheet as the recruiter would, through the worker; the view once its check is ready. */
async function importToCheck(body: Buffer, contentType?: string, fileName?: string) {
  const id = await startImport(await uploadSheet(body, contentType, fileName));
  expect(await runWorker()).not.toContain('abandon');
  const mapping = await view(id);
  expect(mapping.status).toBe('mapping');
  await confirmMapping(id, mapping.mapping);
  await runWorker();
  return { id, mapping, check: await view(id) };
}

beforeAll(async () => {
  [pg, azurite] = await Promise.all([
    new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start(),
    new AzuriteContainer('mcr.microsoft.com/azure-storage/azurite:3.35.0')
      .withInMemoryPersistence()
      .withSkipApiVersionCheck()
      .start(),
  ]);
  // Azurite (http) passes through; an https request no handler answers fails, so no CV link reaches the network.
  server.listen({ onUnhandledFrame: failUnmocked('https://') });
  admin = createDb(pg.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: {
      ...process.env,
      DATABASE_MIGRATOR_URL: `postgres://aivera_migrator:local_dev_only@${pg.getHost()}:${pg.getPort()}/aivera`,
    },
  });
  app = createDb(`postgres://aivera_app:local_dev_only@${pg.getHost()}:${pg.getPort()}/aivera`, { max: 4 });
  const audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  const sharedKey = new StorageSharedKeyCredential(azurite.getAccountName(), azurite.getAccountKey());
  const storage = new BlobServiceClient(azurite.getBlobEndpoint(), sharedKey);
  for (const name of ['uploads-quarantine', 'cvs', 'evidence']) await storage.createContainer(name);
  blobs = createBlobStore({ url: azurite.getBlobEndpoint(), sharedKey });
  files = createFiles({ db: app, workspaces, audit, blobs, malwareScanning: false });
  jobs = createJobs(workspaces, audit, () => NOW);
  candidates = createCandidates(workspaces, () => clock, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(() => NOW),
  });
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, () => NOW);
  const workspace = (name: string, creatorUserId: string) =>
    workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId });
  w1 = (await workspace('Demo Hiring Co', ALEX)).id;
  w2 = (await workspace('Harbour Talent', OMAR)).id;
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      values (${w1}, ${SARA}, 'recruiter', 'active')`),
  );
  newJob = async (title = 'Senior AI Engineer', clientId?: string) =>
    (
      await as(ALEX, (ctx) =>
        jobs.createJob(ctx, {
          title,
          jobType: 'ai_llm_engineering',
          description: `${title}, synthetic.`,
          synthetic: true,
          ...(clientId && { clientId }),
        }),
      )
    ).id;
  jobId = await newJob();
});

afterAll(async () => {
  server.close();
  await app?.$client.end();
  await admin?.$client.end();
  await Promise.all([pg?.stop(), azurite?.stop()]);
});

const peopleOf = (check: SheetImportView) =>
  check.rows.flatMap((r) => (r.problem === null ? [{ name: r.name, email: r.email, cv: r.cv }] : []));

describe('Scenario: Map the columns and import', () => {
  let csvCheck: SheetImportView;

  it('proposes Name, Email and CV link, lists 12 people with their CVs, and adds nobody until confirmed', async () => {
    const { id, mapping, check } = await importToCheck(TWELVE);
    expect(mapping.headers).toEqual(['Full name', 'E-mail', 'Resume URL']);
    expect(mapping.mapping).toEqual({ name: 0, email: 1, cvLink: 2, phone: null });
    expect(check.status).toBe('ready');
    expect(peopleOf(check)).toEqual(NAMES.map((n) => ({ name: n, email: emailOf(n), cv: 'attached' })));
    csvCheck = check;
    // Every CV went through the files module as the recruiter's `cv` upload, settled clean (scanning off in dev).
    const cvs = await admin.execute<{ purpose: string; status: string; uploaded_by: string; blob_path: string }>(
      sql`select purpose, status, uploaded_by, blob_path from files.file where purpose = 'cv'`,
    );
    expect(cvs).toHaveLength(12);
    for (const cv of cvs) {
      expect(cv).toMatchObject({ purpose: 'cv', status: 'clean', uploaded_by: ALEX });
      expect(cv.blob_path).toMatch(/^cvs\/w\//);
    }
    // SAFETY: nothing is added before "Add 12 people to this job".
    // SAFETY: mutation check: getSheetImport added the ready rows through receiveBatch -> this test failed (12, not 0)
    expect(await applicationsOnJob()).toBe(0);

    await addPeople(id);
    const sources = await admin.execute<{ source: string; file_ids: string[] }>(
      sql`select s.source, s.file_ids from intake.application_source s
        join intake.application a on a.id = s.application_id where a.job_id = ${jobId}`,
    );
    expect(sources).toHaveLength(12);
    expect(sources.every((s) => s.source === 'spreadsheet' && s.file_ids.length === 1)).toBe(true);
    const [batch] = await admin.execute<{ after: { cvs: number } }>(
      sql`select after from audit.entry where action = 'intake.batch_confirmed'`,
    );
    expect(batch?.after.cvs).toBe(12);
    // SAFETY: mutation check: dropped `rows: null` from addSheetImport's move to added -> this test failed (12 rows kept)
    // The sheet's names, emails and links are not kept once the applications hold them (AGENTS.md 1.9).
    const [stored] = await admin.execute<{ rows: unknown }>(
      sql`select rows from intake.sheet_imports where id = ${id}`,
    );
    expect(stored?.rows).toBeNull();
    expect(await view(id)).toMatchObject({ status: 'added', rows: [] });
    await expect(addPeople(id)).rejects.toThrow(new IntakeError('sheet_not_ready'));
    expect(await applicationsOnJob()).toBe(12);
  });

  it('Scenario: Excel works the same way: the same 12 rows as an .xlsx give the same mapping and check', async () => {
    jobId = await newJob();
    const { mapping, check } = await importToCheck(readFileSync(xlsxFixture), XLSX, 'candidates.xlsx');
    expect(mapping.mapping).toEqual({ name: 0, email: 1, cvLink: 2, phone: null });
    // The CSV test above added the same 12 people to its own Senior AI Engineer job, so each now reads "Also in" it.
    expect(check.rows).toEqual(
      csvCheck.rows.map((r) =>
        r.problem === null ? { ...r, alsoIn: ['Senior AI Engineer'], person: expect.any(String) } : r,
      ),
    );
  });
});

describe('Scenario Outline: Rows that cannot be used are explained by row number', () => {
  it('row 4 missing email, row 7 email not valid, row 9 a 404 link, and links not HTTPS to a public host', async () => {
    jobId = await newJob();
    const { check } = await importToCheck(
      csvOf([
        ['Full name', 'E-mail', 'Resume URL'],
        person('Sneha Iyer'),
        person('Lukas Schmidt'),
        ['Karim Nasser', '', ''],
        person('Rana Khoury'),
        person('Anjali Iyer'),
        ['Tarek Mansour', 'not-an-email', ''],
        person('Priya Nair'),
        person('Maria Santos', 'https://maria.credalent.example/gone.pdf'),
        person('Daniel Novak', 'http://cv.credalent.example/a.pdf'),
        person('Arjun Menon', 'https://127.0.0.1/a.pdf'),
        person('Huda Al Mansoori', 'https://169.254.169.254/metadata'),
        person('Omar Al Suwaidi', 'https://10.0.0.5/cv.pdf'),
      ]),
    );
    const byRow = new Map(check.rows.map((r) => [r.row, r]));
    // A problem row carries its number and problem only, never the row's values.
    expect(byRow.get(4)).toEqual({ row: 4, problem: 'missing_email' });
    expect(byRow.get(7)).toEqual({ row: 7, problem: 'invalid_email' });
    for (const row of [9, 10, 11, 12, 13]) expect(byRow.get(row)).toMatchObject({ problem: null, cv: 'unreadable' });
    expect(byRow.get(2)).toMatchObject({ problem: null, cv: 'none' });
    // Each guard refusal makes no request at all: proven in cv-link-fetch.test.ts.
  });

  it('a sheet over 1,000 rows is refused whole, before any row is read', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => [`Sneha Iyer ${i}`, `sneha.iyer+${i}@example.com`, '']);
    const id = await startImport(await uploadSheet(csvOf([['Full name', 'E-mail', 'Resume URL'], ...rows])));
    await runWorker();
    expect(await view(id)).toMatchObject({ status: 'unreadable', problem: 'too_many_rows', headers: [] });
  });
});

describe('Scenario: People already on the job are flagged, not added twice (AIV-P1-172)', () => {
  // SAFETY: mutation check: removed the `onJob` email filter from addSheetImport and getSheetImport -> this test failed
  // (12 people to add, and a second application for the CV-only applicant)
  it('a row whose email, in any case, is on the record of someone on the job reads "Already on this job" and adds nobody', async () => {
    jobId = await newJob();
    // Sara applied with her email; Rana came from a CV upload, so her address is on her record only as CV contact.
    const sara = await as(ALEX, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId,
        person: {
          displayName: 'Sara Al Qahtani',
          identifiers: [{ type: 'email', value: emailOf('Sara Al Qahtani') }],
          synthetic: true,
        },
        source: 'recruiter',
      }),
    );
    const rana = await as(ALEX, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId,
        person: {
          displayName: 'Rana Khoury',
          identifiers: [{ type: 'cv_hash', value: 'a'.repeat(64) }],
          synthetic: true,
        },
        source: 'recruiter',
      }),
    );
    await withWorkspace(app, w1, (tx) =>
      createContactRecorder()(tx, w1, rana.personId, { emails: [emailOf('Rana Khoury')], phones: [] }),
    );
    const rows = NAMES.map((n) => [n, n === 'Sara Al Qahtani' ? emailOf(n).toUpperCase() : emailOf(n), '']);
    const { id, check } = await importToCheck(csvOf([['Full name', 'E-mail', 'Resume URL'], ...rows]));
    expect(check.rows.filter((r) => r.problem === 'on_job').map((r) => r.row)).toEqual([2, 11]);
    expect(peopleOf(check)).toHaveLength(10);
    expect(await applicationsOnJob()).toBe(2);

    await addPeople(id);
    expect(await applicationsOnJob()).toBe(12);
    // Neither has a second application, nor a spreadsheet source on the one they have.
    const theirs = await admin.execute<{ person_id: string; sources: number }>(
      sql`select a.person_id, count(s.id)::int as sources from intake.application a
        join intake.application_source s on s.application_id = a.id
        where a.job_id = ${jobId} and a.person_id in (${sara.personId}, ${rana.personId}) group by a.person_id`,
    );
    expect(theirs.map((r) => r.sources)).toEqual([1, 1]);
    const people = await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from intake.application where job_id = ${jobId}
        and person_id not in (${sara.personId}, ${rana.personId})`,
    );
    expect(people[0]?.n).toBe(10);
  });

  // SAFETY: mutation check: compared with the rows left out too -> this test failed (nobody to add)
  it('a row that shares only a phone with one left out is not folded into it, and can be added (AIV-P1-782)', async () => {
    const [omar, hala, phone] = ['Omar Haddad', 'Hala Saleh', '+971500000171'];
    jobId = await newJob();
    await as(ALEX, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId,
        person: { displayName: omar, identifiers: [{ type: 'email', value: emailOf(omar) }], synthetic: true },
        source: 'recruiter',
      }),
    );
    const { id, check } = await importToCheck(
      csvOf([
        ['Full name', 'E-mail', 'Phone'],
        [omar, emailOf(omar), phone],
        [hala, emailOf(hala), phone],
      ]),
    );
    expect(check.rows).toEqual([
      { row: 2, problem: 'on_job' },
      expect.objectContaining({ row: 3, problem: null, repeatOf: null }),
    ]);
    await addPeople(id);
    expect(await applicationsOnJob()).toBe(2);
  });
});

describe('Scenario: Sheet rows warn about earlier jobs and submissions to the client, and never block (AIV-P1-214)', () => {
  it('a row whose email is on record reads "Also in" and "Submitted to"; a new person reads neither; both are added', async () => {
    // Only an agency workspace has clients; the tests after this one read no client.
    await as(ALEX, (ctx) => workspaces.setWorkspaceType(ctx, 'agency'));
    const client = await as(ALEX, (ctx) => workspaces.addClient(ctx, 'Dune Logistics'));
    jobId = await newJob('Senior AI Engineer', client.id);
    const other = await newJob('Staff Backend Engineer', client.id);
    // Addresses no earlier test in this file filed, so each row's person is the one made here.
    const tarekEmail = 'tarek.mansour+client@example.com';
    const tarek = await as(ALEX, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId: other,
        person: {
          displayName: 'Tarek Mansour',
          identifiers: [{ type: 'email', value: tarekEmail }],
          synthetic: true,
        },
        source: 'recruiter',
      }),
    );
    const NOV_3 = new Date('2026-11-03T08:00:00.000Z');
    await admin.execute(
      sql`update intake.application set submitted_to_client_at = ${NOV_3.toISOString()} where id = ${tarek.applicationId}`,
    );
    const { id, check } = await importToCheck(
      csvOf([
        ['Full name', 'E-mail', 'Resume URL'],
        // In capitals: the row is filed under the lower-cased address, so the check finds him as the add would.
        ['Tarek Mansour', tarekEmail.toUpperCase(), ''],
        ['Rana Malik', emailOf('Rana Malik'), ''],
      ]),
    );
    expect(check.rows).toEqual([
      expect.objectContaining({
        row: 2,
        problem: null,
        alsoIn: ['Staff Backend Engineer'],
        submitted: { client: 'Dune Logistics', at: NOV_3 },
      }),
      expect.objectContaining({ row: 3, problem: null, alsoIn: [], submitted: null }),
    ]);
    await addPeople(id);
    expect(await applicationsOnJob()).toBe(2);
    // The confirmation is audited, and last: nothing of the add is written after it.
    const [last] = await admin.execute<{ action: string; actor_id: string; after: Record<string, unknown> }>(
      sql`select action, actor_id, after from audit.entry where workspace_id = ${w1} order by occurred_at desc, id desc limit 1`,
    );
    expect(last).toMatchObject({ action: 'intake.batch_confirmed', actor_id: ALEX, after: { jobId, people: 2 } });
  });

  it("another workspace's person with the same email is never named: no job title or client of theirs, RLS alone hides them", async () => {
    const theirJob = (
      await as(
        OMAR,
        (ctx) =>
          jobs.createJob(ctx, {
            title: 'Harbour Platform Lead',
            jobType: 'ai_llm_engineering',
            description: 'Harbour Platform Lead, synthetic.',
            synthetic: true,
          }),
        w2,
      )
    ).id;
    const theirs = await as(
      OMAR,
      (ctx) =>
        intake.receiveApplication(ctx, {
          jobId: theirJob,
          person: {
            displayName: 'Tarek Mansour',
            identifiers: [{ type: 'email', value: 'tarek.mansour+harbour@example.com' }],
            synthetic: true,
          },
          source: 'recruiter',
        }),
      w2,
    );
    jobId = await newJob();
    const { check } = await importToCheck(
      csvOf([
        ['Full name', 'E-mail', 'Resume URL'],
        ['Tarek Mansour', 'tarek.mansour+harbour@example.com', ''],
      ]),
    );
    expect(check.rows).toEqual([expect.objectContaining({ row: 2, problem: null, alsoIn: [], submitted: null })]);
    // SAFETY: mutation check: `alter table intake.application disable row level security` -> this test failed (1 read);
    // `alter table candidates.person_identifier disable row level security` -> this test failed (1 read)
    const seen = await withWorkspace(app, w1, (tx) =>
      tx.execute<{ n: number }>(
        sql`select (select count(*) from intake.application where id = ${theirs.applicationId})
          + (select count(*) from candidates.person_identifier where value = 'tarek.mansour+harbour@example.com') as n`,
      ),
    );
    expect(Number(seen[0]?.n)).toBe(0);
  });

  // SAFETY: mutation check: removed the authorize from getSheetImport's `own` -> this test failed (sheet_not_found, not 403)
  it('a hiring owner granted the job is refused the check, and reads nothing', async () => {
    jobId = await newJob();
    const { id } = await importToCheck(
      csvOf([
        ['Full name', 'E-mail'],
        ['Tarek Mansour', 'tarek.mansour+client@example.com'],
      ]),
    );
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${w1}, ${HUDA}, 'hiring_owner', 'active') on conflict do nothing`),
    );
    await as(ALEX, (ctx) => workspaces.grantJobAccess(ctx, { userId: HUDA, jobId }));
    await expect(view(id, HUDA)).rejects.toThrow(ForbiddenError);
  });
});

const matchesOf = (check: SheetImportView): (RowMatch | null)[] =>
  check.rows.map((r) => (r.problem === null ? r.match : null));
const onJob = async () =>
  (
    await admin.execute<{ person_id: string }>(sql`select person_id from intake.application where job_id = ${jobId}`)
  ).map((r) => r.person_id);
/** What is stored of the pair: their merges, `candidate.merged` entries, contact and identifiers. */
const stored = async ({ malik, khoury }: { malik: string; khoury: string }) => ({
  merges: [
    ...(await admin.execute(
      sql`select survivor_id, merged_id, automatic, merged_by from candidates.merge where merged_id in (${malik}, ${khoury})`,
    )),
  ],
  audited: [
    ...(await admin.execute(
      sql`select actor_type, actor_id, subject_id from audit.entry
        where action = 'candidate.merged' and subject_id in (${malik}, ${khoury})`,
    )),
  ],
  people: [
    ...(await admin.execute(
      sql`select p.id, p.emails, p.phones, array(select i.value from candidates.person_identifier i
          where i.person_id = p.id order by i.value) as identifiers
        from candidates.person p where p.id in (${malik}, ${khoury}) order by p.created_at`,
    )),
  ],
});

const spreadsheetSources = async () =>
  Number(
    (
      await admin.execute(sql`select count(*) as n from intake.application_source s
        join intake.application a on a.id = s.application_id where a.job_id = ${jobId} and s.source = 'spreadsheet'`)
    )[0]?.['n'],
  );

describe('Feature: A person confirms before an import joins two records (AIV-P1-789)', () => {
  let n = 0;
  /**
   * Two people of the workspace, neither on the job, and a sheet of 4 rows for 4 people whose row 3 has the email of the
   * first and the phone of the second. Each call's people are new.
   */
  async function twoPeople() {
    n += 1;
    const [email, phone] = [`rana.malik+${n}@example.com`, `+9715000100${String(n).padStart(2, '0')}`];
    const other = await newJob('Data Engineer');
    const apply = async (displayName: string, identifier: { type: 'email' | 'phone'; value: string }) =>
      (
        await as(ALEX, (ctx) =>
          intake.receiveApplication(ctx, {
            jobId: other,
            person: { displayName, identifiers: [identifier], synthetic: true },
            source: 'recruiter',
          }),
        )
      ).personId;
    clock = NOW;
    const malik = await apply('Rana Malik', { type: 'email', value: email });
    clock = new Date(NOW.getTime() + 60_000);
    const khoury = await apply('Rana Khoury', { type: 'phone', value: phone });
    jobId = await newJob('Staff Backend Engineer');
    const plain = (name: string) => [name, `${name.toLowerCase().replace(' ', '.')}+${n}@example.com`, ''];
    const { id, check } = await importToCheck(
      csvOf([
        ['Full name', 'E-mail', 'Phone'],
        plain('Omar Haddad'),
        ['Rana Malik', email, phone],
        plain('Hala Saleh'),
        plain('Anna Schmidt'),
      ]),
    );
    const shown = { row: 3, emailPersonId: malik, phonePersonId: khoury };
    return { id, check, malik, khoury, email, phone, shown };
  }
  type Pair = Awaited<ReturnType<typeof twoPeople>>;
  const untouched = ({ malik, khoury, email, phone }: Pair) => ({
    merges: [],
    audited: [],
    people: [
      { id: malik, emails: [email], phones: [], identifiers: [email] },
      { id: khoury, emails: [], phones: [phone], identifiers: [phone] },
    ],
  });

  // SAFETY: mutation check: filed rows with no choice instead of refusing them (`stands`) -> this test failed
  it('Scenario: The check marks the row and names both; an add without the choice is refused, and nothing changes', async () => {
    const pair = await twoPeople();
    expect(matchesOf(pair.check)).toEqual([
      null,
      {
        email: { id: pair.malik, name: 'Rana Malik', onJob: null },
        phone: { id: pair.khoury, name: 'Rana Khoury', onJob: null },
        joinInto: pair.malik,
      },
      null,
      null,
    ]);
    const refused = await addPeople(pair.id).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(SheetRowsChanged);
    expect((refused as SheetRowsChanged).rows).toEqual([3]);
    // The error says row numbers only.
    expect(String(refused)).not.toMatch(/rana|971/i);
    expect(await onJob()).toEqual([]);
    expect(await stored(pair)).toEqual(untouched(pair));
    expect(await view(pair.id)).toMatchObject({ status: 'ready' });
  });

  it('Scenario Outline: Join them. 4 people are added, the two records are one, in the recruiter’s name, and it can be undone', async () => {
    const pair = await twoPeople();
    await addPeople(pair.id, [{ ...pair.shown, choice: 'join', adds: true }]);
    const added = await onJob();
    expect(added).toHaveLength(4);
    expect(added).toContain(pair.malik);
    const { merges, audited } = await stored(pair);
    expect(merges).toEqual([{ survivor_id: pair.malik, merged_id: pair.khoury, automatic: false, merged_by: ALEX }]);
    expect(audited).toEqual([{ actor_type: 'user', actor_id: ALEX, subject_id: pair.khoury }]);
    // The join is audited first; the batch's confirmation is the transaction's last entry.
    const [last] = await admin.execute(
      sql`select action from audit.entry where workspace_id = ${w1} order by seq desc limit 1`,
    );
    expect(last?.['action']).toBe('intake.batch_confirmed');
    const [report] = await as(ALEX, (ctx) => candidates.detectDuplicates(ctx, [pair.malik]));
    expect(report?.merged).toMatchObject([{ undoable: true }]);
    await as(ALEX, (ctx) => candidates.unmergePeople(ctx, report?.merged[0]?.mergeId ?? '', 'Two people'));
    expect((await as(ALEX, (ctx) => candidates.getPerson(ctx, pair.khoury)))?.mergedIntoId).toBeNull();
  });

  // SAFETY: mutation check: left `among` out of the arrival in addSheetImport -> "Rana Khoury" failed (filed under Malik)
  it.each(['malik', 'khoury'] as const)(
    'Scenario Outline: Keep apart, it is %s. 4 people are added, and neither record gets what the other holds',
    async (who) => {
      const pair = await twoPeople();
      await addPeople(pair.id, [{ ...pair.shown, choice: 'apart', personId: pair[who] }]);
      const added = await onJob();
      expect(added).toHaveLength(4);
      expect(added.filter((p) => p === pair.malik || p === pair.khoury)).toEqual([pair[who]]);
      expect(await stored(pair)).toEqual(untouched(pair));
    },
  );

  it('Scenario Outline: Skip this row. The 3 others are added, and both records stay unchanged', async () => {
    const pair = await twoPeople();
    await addPeople(pair.id, [{ ...pair.shown, choice: 'skip' }]);
    const added = await onJob();
    expect(added).toHaveLength(3);
    expect(added).not.toEqual(expect.arrayContaining([pair.malik]));
    expect(added).not.toEqual(expect.arrayContaining([pair.khoury]));
    expect(await stored(pair)).toEqual(untouched(pair));
  });

  // SAFETY: mutation check: took the choice's ids as they came, without checking them against the records (`stands`)
  // -> this test failed (the add went through, joining Rana Malik to the third record)
  it('Scenario: The records changed after the check was read. Nobody is added or joined, and the row asks again', async () => {
    const pair = await twoPeople();
    const third = await as(ALEX, async (ctx) =>
      candidates.findOrCreatePerson(ctx, {
        displayName: 'Rana K. Khoury',
        identifiers: [{ type: 'email', value: `rana.khoury+${n}@example.com` }],
        synthetic: true,
      }),
    );
    await as(ALEX, (ctx) => candidates.mergePeople(ctx, third.personId, pair.khoury, 'Same Rana Khoury'));
    for (const choice of [
      { ...pair.shown, choice: 'join', adds: true },
      { ...pair.shown, choice: 'apart', personId: pair.khoury },
      // Someone the row does not match.
      { ...pair.shown, phonePersonId: third.personId, choice: 'apart', personId: pair.khoury },
    ] as const)
      await expect(addPeople(pair.id, [choice])).rejects.toMatchObject({ code: 'sheet_rows_changed', rows: [3] });
    expect(await onJob()).toEqual([]);
    expect((await as(ALEX, (ctx) => candidates.getPerson(ctx, pair.malik)))?.mergedIntoId).toBeNull();
    const again = await view(pair.id);
    expect(again.status).toBe('ready');
    expect(matchesOf(again)[1]?.phone).toEqual({ id: third.personId, name: 'Rana K. Khoury', onJob: null });
    await addPeople(pair.id, [{ ...pair.shown, phonePersonId: third.personId, choice: 'join', adds: true }]);
    expect(await onJob()).toHaveLength(4);
  });

  it('a choice for a row that no longer matches two people is asked again too', async () => {
    const pair = await twoPeople();
    await as(ALEX, (ctx) => candidates.mergePeople(ctx, pair.malik, pair.khoury, 'Same Rana'));
    await expect(addPeople(pair.id, [{ ...pair.shown, choice: 'apart', personId: pair.khoury }])).rejects.toMatchObject(
      { rows: [3] },
    );
    expect(matchesOf(await view(pair.id))).toEqual([null, null, null, null]);
    await addPeople(pair.id);
    expect(await onJob()).toHaveLength(4);
  });

  // The phone's holder has an application on this job already, as someone who applied by phone.
  const applyKhoury = (pair: Pair, stage: 'new' | 'removed' | 'withdrawn') =>
    as(ALEX, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId,
        person: {
          displayName: 'Rana Khoury',
          identifiers: [{ type: 'phone', value: pair.phone }],
          synthetic: true,
        },
        source: 'recruiter',
      }),
    ).then(({ applicationId }) =>
      admin.execute(
        stage === 'removed'
          ? sql`update intake.application set stage = 'removed', removed_from_stage = 'new', removed_by = ${ALEX},
              removed_at = ${NOW.toISOString()}, removal_reason = 'wrong_cv' where id = ${applicationId}`
          : sql`update intake.application set stage = ${stage} where id = ${applicationId}`,
      ),
    );
  // SAFETY: mutation check: dropped `!who.onJob` from `stands` -> this test failed (the row was filed onto their old
  // application)
  it.each([
    ['new', 'on_job'],
    ['removed', 'removed'],
    ['withdrawn', 'withdrawn'],
  ] as const)(
    'the phone’s holder is on the job (%s): the row says so, is never filed as theirs, and joining adds nobody',
    async (stage, state) => {
      const pair = await twoPeople();
      const joining = { ...pair.shown, choice: 'join' } as const;
      await applyKhoury(pair, stage);
      expect(matchesOf(await view(pair.id))[1]?.phone).toMatchObject({ id: pair.khoury, onJob: state });
      for (const choice of [
        { ...pair.shown, choice: 'apart', personId: pair.khoury },
        // Chosen while neither was on the job yet: the recruiter was told the row adds somebody.
        { ...joining, adds: true },
      ] as const)
        await expect(addPeople(pair.id, [choice])).rejects.toMatchObject({ rows: [3] });
      expect(await onJob()).toEqual([pair.khoury]);

      await addPeople(pair.id, [{ ...joining, adds: false }]);
      expect((await stored(pair)).merges).toHaveLength(1);
      // The three others, and the application that was there, now the joined person's at its own stage.
      expect(await spreadsheetSources()).toBe(3);
      const theirs = await admin.execute(
        sql`select stage from intake.application where job_id = ${jobId} and person_id = ${pair.malik}`,
      );
      expect([...theirs]).toEqual([{ stage }]);
    },
  );

  it('the phone’s holder is on the job, and the row is the other person: that person is added', async () => {
    const pair = await twoPeople();
    await applyKhoury(pair, 'new');
    await addPeople(pair.id, [{ ...pair.shown, choice: 'apart', personId: pair.malik }]);
    expect(await onJob()).toHaveLength(5);
    expect(await spreadsheetSources()).toBe(4);
  });

  it('one row joins, another keeps apart: neither answer wins, and both are asked again', async () => {
    const { malik, khoury, email, phone } = await twoPeople();
    const { id } = await importToCheck(
      csvOf([
        ['Full name', 'E-mail', 'Phone'],
        ['Rana Malik', email, phone],
        ['Rana M.', email, phone],
        ['Omar Haddad', `omar.haddad+again${n}@example.com`, ''],
      ]),
    );
    const shown = (row: number) => ({ row, emailPersonId: malik, phonePersonId: khoury });
    await expect(
      addPeople(id, [
        { ...shown(2), choice: 'join', adds: true },
        { ...shown(3), choice: 'apart', personId: khoury },
      ]),
    ).rejects.toMatchObject({ code: 'sheet_rows_changed', rows: [2, 3] });
    expect(await onJob()).toEqual([]);
    expect((await stored({ malik, khoury })).merges).toEqual([]);
    // The same answer twice is one join.
    await addPeople(id, [
      { ...shown(2), choice: 'join', adds: true },
      { ...shown(3), choice: 'join', adds: true },
    ]);
    expect(await onJob()).toHaveLength(2);
    expect((await stored({ malik, khoury })).merges).toHaveLength(1);
  });

  it('two new rows of one file with a third between them stay two people, offered as a possible duplicate', async () => {
    jobId = await newJob();
    const [one, two] = ['+971500020001', '+971500020002'];
    const { id, check } = await importToCheck(
      csvOf([
        ['Full name', 'E-mail', 'Phone'],
        ['Sami Haddad', 'sami.haddad@example.com', one],
        ['Samir Haddad', 'samir.haddad@example.com', two],
        ['Sami Haddad', 'sami.haddad@example.com', two],
      ]),
    );
    expect(matchesOf(check)).toEqual([null, null, null]);
    expect(check.rows.map((r) => (r.problem === null ? r.repeatOf : r.problem))).toEqual([null, null, 2]);
    await addPeople(id);
    const added = await onJob();
    expect(added).toHaveLength(2);
    const reports = await as(ALEX, (ctx) => candidates.detectDuplicates(ctx, added));
    expect(reports.flatMap((r) => r.possible.map((p) => p.reasons))).toEqual([['same_phone']]);
  });

  // SAFETY: mutation check: removed the authorize from `own` (sheetImports.ts) -> both failed (sheet_not_found, not 403)
  it.each([
    ['a hiring owner', '0190d4a2-0000-7000-8000-00000000d0db', 'hiring_owner'],
    ['an interviewer', '0190d4a2-0000-7000-8000-00000000d0dc', 'interviewer'],
  ])(
    'Scenario: Only the right people. %s granted the job sends a choice: 403, nothing stored',
    async (_who, id, role) => {
      const pair = await twoPeople();
      await withWorkspace(app, w1, (tx) =>
        tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${w1}, ${id}, ${role}, 'active')`),
      );
      await as(ALEX, (ctx) => workspaces.grantJobAccess(ctx, { userId: id, jobId }));
      await expect(addPeople(pair.id, [{ ...pair.shown, choice: 'join', adds: true }], id)).rejects.toThrow(
        ForbiddenError,
      );
      expect(await onJob()).toEqual([]);
      expect(await stored(pair)).toEqual(untouched(pair));
    },
  );

  it("another workspace's person is never named and never marks the row; row-level security alone hides them", async () => {
    n += 1;
    const [email, phone] = [`rana.malik+${n}@example.com`, `+9715000100${String(n).padStart(2, '0')}`];
    await as(
      OMAR,
      (ctx) =>
        candidates.findOrCreatePerson(ctx, {
          displayName: 'Rana Khoury',
          identifiers: [{ type: 'phone', value: phone }],
          synthetic: true,
        }),
      w2,
    );
    await as(ALEX, (ctx) =>
      candidates.findOrCreatePerson(ctx, {
        displayName: 'Rana Malik',
        identifiers: [{ type: 'email', value: email }],
        synthetic: true,
      }),
    );
    jobId = await newJob();
    const { check } = await importToCheck(
      csvOf([
        ['Full name', 'E-mail', 'Phone'],
        ['Rana Malik', email, phone],
      ]),
    );
    expect(matchesOf(check)).toEqual([null]);
    // No filter on the workspace. SAFETY: mutation check: ALTER POLICY person_identifier_tenant_isolation USING (true)
    // -> this read failed (1 row)
    const seen = await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`select 1 from candidates.person_identifier where value = ${phone}`),
    );
    expect(seen).toHaveLength(0);
  });
});

describe('Scenario: The import says who left the job (AIV-P1-789)', () => {
  it('"removed" and "withdrawn" for people who are off the job again, and adds neither', async () => {
    jobId = await newJob();
    const apply = async (name: string) =>
      (
        await as(ALEX, (ctx) =>
          intake.receiveApplication(ctx, {
            jobId,
            person: { displayName: name, identifiers: [{ type: 'email', value: emailOf(name) }], synthetic: true },
            source: 'recruiter',
          }),
        )
      ).applicationId;
    const removed = await apply('Lina Farouk');
    // Removing and withdrawing are other suites' writes; only the stage matters here.
    await admin.execute(sql`update intake.application set stage = 'removed', removed_from_stage = 'new',
      removed_by = ${ALEX}, removed_at = ${NOW.toISOString()}, removal_reason = 'wrong_cv' where id = ${removed}`);
    const withdrawn = await apply('Yousef Karim');
    await admin.execute(sql`update intake.application set stage = 'withdrawn' where id = ${withdrawn}`);
    await apply('Dina Farah');
    const { check } = await importToCheck(
      csvOf([['Full name', 'E-mail'], ...['Lina Farouk', 'Yousef Karim', 'Dina Farah'].map((x) => [x, emailOf(x)])]),
    );
    expect(check.rows).toEqual([
      { row: 2, problem: 'removed' },
      { row: 3, problem: 'withdrawn' },
      { row: 4, problem: 'on_job' },
    ]);
  });
});

describe('Fetched CVs go through quarantine and the scan', () => {
  it('with malware scanning on, a fetched CV waits in uploads-quarantine as a pending cv file', async () => {
    const fetchCv = createCvLinkFetcher({ db: app, blobs, malwareScanning: true, now: () => NOW, resolve });
    const fileId = await fetchCv(w1, ALEX, 'https://hessa.credalent.example/cv.pdf');
    const [file] = await admin.execute<{ status: string; blob_path: string; purpose: string }>(
      sql`select status, blob_path, purpose from files.file where id = ${fileId}`,
    );
    expect(file).toEqual({ status: 'pending', purpose: 'cv', blob_path: `uploads-quarantine/w/${w1}/${fileId}` });
    expect(await blobs.read(file?.blob_path ?? '', 1024)).not.toBeNull();
  });

  // AIV-P1-232 (add_cvs_from_chat) links what the fetcher stored as the member who confirmed: the uploader recorded
  // here must be the one `findCleanUpload` checks, and the settled file must carry the hash `linkCleanCvs` files by.
  it('a CV fetched for a member, once clean, is offered for linking to that member only, with its hash', async () => {
    const fetchCv = createCvLinkFetcher({ db: app, blobs, malwareScanning: false, now: () => NOW, resolve });
    const fileId = (await fetchCv(w1, ALEX, 'https://hessa.credalent.example/cv.pdf')) ?? '';
    expect(await as(ALEX, (ctx) => files.getStatus(ctx, fileId))).toBe('clean');
    expect(await as(ALEX, (ctx) => files.findCleanUpload(ctx, fileId))).toEqual({
      purpose: 'cv',
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(await as(SARA, (ctx) => files.findCleanUpload(ctx, fileId))).toBeNull();
  });
});

describe('Row-level security and ownership of a sheet import', () => {
  it('another workspace, and another member of the same one, cannot read it; RLS alone hides its rows', async () => {
    const { id } = await importToCheck(
      csvOf([
        ['Name', 'Email'],
        ['Sneha Iyer', 'sneha.iyer@example.com'],
      ]),
    );
    await expect(view(id, OMAR, w2)).rejects.toThrow(new IntakeError('sheet_not_found'));
    await expect(view(id, SARA)).rejects.toThrow(new IntakeError('sheet_not_found'));
    // SAFETY: mutation check: disabled row-level security on intake.sheet_imports -> this test failed (W2 counted W1 rows)
    const seen = await withWorkspace(app, w2, (tx) =>
      tx.execute<{ n: number }>(sql`select count(*)::int as n from intake.sheet_imports`),
    );
    expect(seen[0]?.n).toBe(0);
  });
});

describe('Scenario: The sheet never leaves the database and Blob', () => {
  // SAFETY: mutation check: console.log(JSON.stringify(withCvs)) in advanceSheetImport -> this test failed (names logged)
  it('no log line or error message holds a name, email or CV link of the sheet', async () => {
    const out: string[] = [];
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      out.push(String(chunk));
      return true;
    });
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      out.push(String(chunk));
      return true;
    });
    // Vitest routes console output around process.stdout, so console is captured too.
    const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void out.push(JSON.stringify(args))),
    );
    const errors: string[] = [];
    jobId = await newJob();
    try {
      const { id } = await importToCheck(TWELVE);
      await addPeople(id).catch((error: unknown) => errors.push(String(error)));
      // A redelivery, a refused second add and a refused mapping are logged or thrown too.
      await runWorker();
      await addPeople(id).catch((error: unknown) => errors.push(String(error)));
      await confirmMapping(id, { name: 0, email: 0, cvLink: null, phone: null }).catch((error: unknown) =>
        errors.push(String(error)),
      );
    } finally {
      write.mockRestore();
      stderr.mockRestore();
      for (const spy of consoles) spy.mockRestore();
    }
    expect(errors.length).toBeGreaterThan(0);
    const written = [...out, ...errors].join('\n').toLowerCase();
    for (const name of NAMES) {
      for (const value of [name, emailOf(name), linkOf(name), name.split(' ')[0] ?? name])
        expect(written).not.toContain(value.toLowerCase());
    }
  });
});
