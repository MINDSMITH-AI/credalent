import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { Competency, JobsContract } from '@credalent/jobs';
import { createFiles, type BlobStore } from '@credalent/files/composition';
import { createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type Role, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P1-670 against real PostgreSQL as the non-owner aivera_app role (ADR-004, ADR-005): the job description's source
// file is linked to the new job in its transaction, audited last, workspace-scoped, and never stored for a refused or
// retried save. Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin
const HEAD = '0190d4a2-0000-7000-8000-0000000052bb'; // hiring owner
const LINA = '0190d4a2-0000-7000-8000-0000000052dd'; // interviewer
const OMAR = '0190d4a2-0000-7000-8000-00000000a1e2'; // admin of the other workspace
const file = (n: number) => `0190d4a2-0000-7000-8000-0000000000f${n}`;
const FILE = file(1);
const NOW = new Date('2026-12-18T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let meridian: string;
let other: string;
let files: ReturnType<typeof createFiles>;
const stored = new Map<string, Buffer>();
const blobs: BlobStore = {
  uploadUrl: async (path) => `https://blob.credalent.example/${path}`,
  readUrl: async (path) => `https://blob.credalent.example/${path}`,
  read: async (path) => {
    const data = stored.get(path);
    return data ? { size: data.length, contentType: 'application/pdf', data } : null;
  },
  write: async (path, data) => void stored.set(path, data),
  delete: async (path) => void stored.delete(path),
};

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const addMember = (workspaceId: string, userId: string, role: Role) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${workspaceId}, ${userId}, ${role}, 'active')`,
    ),
  );

const competencies: Competency[] = [
  {
    name: 'Evaluation design',
    evidenceExpected: 'A repository or a document',
    weightPercent: 100,
    levelNeeded: 4,
    type: 'mandatory',
    origin: 'from_description',
  },
];
const newJob = (requestId: string, sourceFile?: () => Promise<string>) => ({
  title: 'Senior AI Engineer',
  jobType: 'ai_llm_engineering',
  description: 'Senior AI Engineer, Meridian Digital, Dubai, on-site.',
  location: 'Dubai',
  workPattern: 'on_site' as const,
  notes: 'Call with the Head of Product: first product is an Arabic and English assistant.',
  synthetic: true,
  competencies,
  requestId,
  ...(sourceFile && { sourceFile }),
});
const storePdf = (ctx: WorkspaceContext) =>
  files.storeUpload(ctx, {
    purpose: 'job_description',
    fileName: 'job-description.pdf',
    contentType: 'application/pdf',
    data: Buffer.from('%PDF-1.4 synthetic'),
  });
const req = (n: number) => `0190d4a2-0000-7000-8000-00000000b00${n}`;
const sourceRows = (workspaceId: string, userId = ALEX) =>
  as(userId, workspaceId, async ({ tx }) => [
    ...(await tx.execute<{ job_id: string; file_id: string }>(sql`select job_id, file_id from jobs.job_source_file`)),
  ]);

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  files = createFiles({ db: app, workspaces, audit, blobs, malwareScanning: false, now: () => NOW });
  const create = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  meridian = await create('Meridian Talent', ALEX);
  other = await create('Gulf Talent Partners', OMAR);
  await addMember(meridian, HEAD, 'hiring_owner');
  await addMember(meridian, LINA, 'interviewer');
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('AIV-P1-670: the source file is kept with the job', () => {
  it('saves the edited fields and the notes, links the file and audits it as the last entry', async () => {
    const store = vi.fn(async () => FILE);
    const { job } = await as(ALEX, meridian, (ctx) => jobs.createJobWithDraftRubric(ctx, newJob(req(1), store)));
    expect(store).toHaveBeenCalledTimes(1);
    expect(job).toMatchObject({ location: 'Dubai', workPattern: 'on_site', notes: expect.stringContaining('Arabic') });
    expect(await sourceRows(meridian)).toEqual([{ job_id: job.id, file_id: FILE }]);
    const entries = await audit.listFor(meridian, { type: 'job', id: job.id });
    expect(entries.map((e) => e.action)).toEqual(['job.created', 'job.source_file_attached']);
    // The file's id and nothing else: no name, no content (AGENTS.md 1.2).
    expect(JSON.stringify(entries.at(-1))).not.toMatch(/Meridian|pdf|docx/i);
    expect(entries.at(-1)?.after).toEqual({ fileId: FILE });
  });

  it('a retried save returns the job and stores no second file', async () => {
    const store = vi.fn(async () => file(2));
    const first = await as(ALEX, meridian, (ctx) => jobs.createJobWithDraftRubric(ctx, newJob(req(2), store)));
    const again = vi.fn(async () => file(3));
    const second = await as(ALEX, meridian, (ctx) => jobs.createJobWithDraftRubric(ctx, newJob(req(2), again)));
    expect(second.job.id).toBe(first.job.id);
    expect(again).not.toHaveBeenCalled();
  });

  it('a save with no file links nothing, and a refused save stores no file', async () => {
    const before = (await sourceRows(meridian)).length;
    await as(ALEX, meridian, (ctx) => jobs.createJobWithDraftRubric(ctx, newJob(req(3))));
    const store = vi.fn(async () => file(4));
    await expect(
      as(ALEX, meridian, (ctx) => jobs.createJobWithDraftRubric(ctx, { ...newJob(req(4), store), title: '  ' })),
    ).rejects.toThrow();
    expect(store).not.toHaveBeenCalled();
    expect((await sourceRows(meridian)).length).toBe(before);
  });

  // SAFETY: mutation check: removed the authorize('job.create') call from createJobWithDraftRubric -> the hiring owner's save went through and this test failed
  it('refuses a hiring owner and an interviewer, and stores no file', async () => {
    const store = vi.fn(async () => FILE);
    for (const user of [HEAD, LINA])
      await expect(
        as(user, meridian, (ctx) => jobs.createJobWithDraftRubric(ctx, newJob(req(user === HEAD ? 7 : 8), store))),
      ).rejects.toBeInstanceOf(ForbiddenError);
    expect(store).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: disabled row-level security on jobs.job_source_file for this test -> the other workspace read the row and this test failed
  it("another workspace reads no row, with the repository's workspace filter removed", async () => {
    expect((await sourceRows(meridian)).length).toBeGreaterThan(0);
    // Raw SQL in the other workspace's context: row-level security alone, no repository filter.
    expect(await sourceRows(other, OMAR)).toEqual([]);
    const forged = await as(OMAR, other, async ({ tx }) => [
      ...(await tx.execute(
        sql`update jobs.job_source_file set file_id = gen_random_uuid() where workspace_id = ${meridian} returning job_id`,
      )),
    ]);
    expect(forged).toEqual([]);
  });

  // SAFETY: mutation check: stored the file in its own transaction instead of the job's (a separate withWorkspace) -> the rolled-back job left its files.file row and this test failed
  it("the file's own row commits with the job and rolls back with it", async () => {
    const fileRows = (workspaceId: string) =>
      as(ALEX, workspaceId, async ({ tx }) => (await tx.execute(sql`select id from files.file`)).length);
    const before = await fileRows(meridian);
    const { job } = await as(ALEX, meridian, (ctx) =>
      jobs.createJobWithDraftRubric(
        ctx,
        newJob(req(5), () => storePdf(ctx)),
      ),
    );
    expect(await fileRows(meridian)).toBe(before + 1);
    const [linked] = await sourceRows(meridian).then((rows) => rows.filter((r) => r.job_id === job.id));
    expect(linked?.file_id).toBeTruthy();
    // The file is stored, then the save fails after it: the file row goes with the job.
    await expect(
      as(ALEX, meridian, (ctx) =>
        jobs.createJobWithDraftRubric(
          ctx,
          newJob(req(6), async () => {
            await storePdf(ctx);
            throw new Error('the save failed after the file was stored');
          }),
        ),
      ),
    ).rejects.toThrow();
    expect(await fileRows(meridian)).toBe(before + 1);
  });

  it('forces row-level security on the table', async () => {
    const [row] = await admin.execute<{ forced: boolean }>(
      sql`select relforcerowsecurity as forced from pg_class where oid = 'jobs.job_source_file'::regclass`,
    );
    expect(row?.forced).toBe(true);
  });
});

describe('AIV-P1-687: the other stated details are kept with the job', () => {
  const facts = {
    salary: { minMinor: 3_200_000, maxMinor: 3_800_000, currency: 'SAR', period: 'month' as const },
    openings: 1,
    interviewRounds: ['Recruiter screen', 'Final'],
  };

  it('saves them, keeps them through an unchanged edit, and audits a change by name only', async () => {
    const { job } = await as(ALEX, meridian, (ctx) =>
      jobs.createJobWithDraftRubric(ctx, { ...newJob(req(7)), team: 'Data Platform', facts }),
    );
    const edit = (changes: object) =>
      as(ALEX, meridian, (ctx) =>
        jobs.updateJobDetails(ctx, job.id, {
          title: job.title,
          description: job.description,
          location: job.location,
          ...changes,
        }),
      );
    const read = () => as(ALEX, meridian, (ctx) => jobs.getJob(ctx, job.id));
    expect(await read()).toMatchObject({ team: 'Data Platform', facts });
    await edit({ team: 'Data Platform', facts });
    expect((await audit.listFor(meridian, { type: 'job', id: job.id })).map((e) => e.action)).toEqual(['job.created']);
    await edit({ facts: { ...facts, openings: 2 } });
    expect((await audit.listFor(meridian, { type: 'job', id: job.id })).at(-1)?.after).toEqual({ changed: 'facts' });
    expect((await read())?.facts?.openings).toBe(2);
    await expect(edit({ facts: { openings: 0 } })).rejects.toMatchObject({ code: 'facts' });
  });
});

describe('AIV-P1-687: who reads the stated details', () => {
  const facts = {
    salary: { minMinor: 100, maxMinor: 200, currency: 'SAR' },
    bonus: 'Annual bonus',
    visa: 'Transferable Iqama preferred',
    openings: 1,
  };

  // SAFETY: mutation check: ALTER TABLE jobs.job DISABLE ROW LEVEL SECURITY -> this test failed (Meridian's facts were returned)
  it("another workspace's read with no WHERE clause never returns them", async () => {
    await as(ALEX, meridian, (ctx) => jobs.createJobWithDraftRubric(ctx, { ...newJob(req(8)), facts }));
    const found = await as(OMAR, other, async ({ tx }) => [
      ...(await tx.execute<{ facts: unknown }>(sql`select id, facts from jobs.job`)),
    ]);
    expect(found).toEqual([]);
  });

  // SAFETY: mutation check: shownTo returned the job unchanged -> this test failed (the hiring owner read the salary)
  it('pay and visa are read by admins and recruiters only, and a drifted row reads as none', async () => {
    const { job } = await as(ALEX, meridian, (ctx) =>
      jobs.createJobWithDraftRubric(ctx, { ...newJob(req(9)), hiringOwnerUserId: HEAD, facts }),
    );
    const read = (userId: string) => as(userId, meridian, (ctx) => jobs.getJob(ctx, job.id));
    expect((await read(ALEX))?.facts).toEqual(facts);
    expect((await read(HEAD))?.facts).toEqual({ openings: 1 });
    const header = await as(HEAD, meridian, (ctx) => jobs.getJobHeader(ctx, job.id));
    expect(header?.job.facts).toEqual({ openings: 1 });
    const listed = await as(HEAD, meridian, (ctx) => jobs.listJobsForDesk(ctx));
    expect(listed.find((j) => j.id === job.id)?.facts).toEqual({ openings: 1 });

    await admin.$client.unsafe(`update jobs.job set facts = '{"openings": "many"}' where id = '${job.id}'`);
    expect((await read(ALEX))?.facts).toBeNull();
  });
});
