import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { EvidenceContract } from '@credalent/evidence';
import { createEvidence, seedRepositoryRead } from '@credalent/evidence/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-106 acceptance scenarios: the job-scoped read of the Evidence page's "Authorship checks" against real
// PostgreSQL as aivera_app. The applications are intake's `candidateJob` resolver, faked here with a map (its own tests
// cover it). Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const ALEX = '0190d4a2-0000-7000-8000-00000000a1e1';
const LINA = '0190d4a2-0000-7000-8000-0000000011aa';
const HASSAN = '0190d4a2-0000-7000-8000-00000000b0a1';
const JOB = '0190d4a2-0000-7000-8000-000000000b01';
const OTHER_JOB = '0190d4a2-0000-7000-8000-000000000b02';
const NOW = new Date('2026-12-10T09:00:00.000Z');
const id = (n: number) => `0190d4a2-0000-7000-8000-0000000c${String(n).padStart(4, '0')}`;

// The seven stored shapes of the ticket's outline, one candidate each, and Youssef's read with no commit matched to him
// (AIV-P1-459); Tarek never applied to the job.
const SARA = id(1);
const PRIYA = id(2);
const ARJUN = id(3);
const HUDA = id(4);
const OMAR = id(5);
const DANIEL = id(6);
const RANA = id(7);
const TAREK = id(8);
const YOUSSEF = id(9);
const login = (name: string) => `${name}-credalent-example`;
const reads = [
  {
    candidateId: SARA,
    label: 'llm-eval-harness',
    githubLogin: login('sara'),
    status: 'read',
    authored: 412,
    total: 460,
  },
  { candidateId: PRIYA, label: 'ticket-router', githubLogin: null, status: 'read', authored: 150, total: 160 },
  { candidateId: ARJUN, label: 'queue-saga', githubLogin: login('arjun'), status: 'read', authored: 83, total: 249 },
  { candidateId: HUDA, label: 'rag-kit', githubLogin: login('huda'), status: 'read', authored: 3, total: 18 },
  { candidateId: OMAR, label: 'rag-kit', githubLogin: login('omar'), status: 'fork' },
  { candidateId: DANIEL, label: 'support-search', githubLogin: login('daniel'), status: 'not_accessible' },
  { candidateId: RANA, label: 'eval-notebook', githubLogin: login('rana'), status: 'pending' },
  { candidateId: TAREK, label: 'checkout-e2e', githubLogin: login('tarek'), status: 'read', authored: 90, total: 100 },
  {
    candidateId: YOUSSEF,
    label: 'feature-store',
    githubLogin: login('youssef'),
    status: 'read',
    authored: 0,
    total: 17,
  },
] as const;
const applied = new Map<string, string[]>(
  reads.filter((r) => r.candidateId !== TAREK).map((r) => [r.candidateId, [JOB]]),
);
applied.set(TAREK, [OTHER_JOB]);
const onJob = [SARA, PRIYA, ARJUN, HUDA, OMAR, DANIEL, RANA, TAREK, YOUSSEF];

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let evidence: EvidenceContract;
let w1: string;
let w2: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const checks = (userId: string, workspaceId: string, candidateIds: readonly string[] = onJob) =>
  as(userId, workspaceId, (ctx) => evidence.listAuthorshipChecks(ctx, JOB, candidateIds));
const counts = (workspaceId: string) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute<{ sources: string; items: string; outbox: string; audit: string }>(
      sql`select (select count(*) from evidence.source) as sources, (select count(*) from evidence.item) as items,
        (select count(*) from evidence.outbox) as outbox, (select count(*) from audit.entry) as audit`,
    ),
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  const audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  evidence = createEvidence(
    workspaces,
    audit,
    () => NOW,
    async (_ctx, candidateId, jobId) => (applied.get(candidateId)?.includes(jobId) ? { jobId } : null),
  );
  const create = (name: string) =>
    workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId: ALEX });
  w1 = (await create('Demo hiring team')).id;
  w2 = (await create('Gulf Talent Partners')).id;
  await withWorkspace(app, w1, async (tx) => {
    await tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w1}, ${LINA}, 'interviewer', 'active')`,
    );
    await tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w1}, ${HASSAN}, 'hiring_owner', 'active')`,
    );
    for (const { candidateId, label, githubLogin, status, ...numbers } of reads)
      await seedRepositoryRead(tx, w1, {
        candidateId,
        label,
        url: `https://code.credalent.example/${candidateId}/${label}`,
        githubLogin,
        status,
        ...numbers,
        proof: {
          jobId: JOB,
          requestedBy: ALEX,
          accountId: 4200 + reads.findIndex((r) => r.candidateId === candidateId),
        },
        at: NOW,
      });
  });
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Each stored status and measure has one outcome', () => {
  it('maps every stored read to its outcome and numbers, for the job’s candidates only', async () => {
    const found = await checks(ALEX, w1);
    expect(
      found.map((f) => [f.candidateId, f.repository, f.check.outcome, f.check.counts?.authoredCommits ?? null]),
    ).toEqual(
      expect.arrayContaining([
        [SARA, 'llm-eval-harness', 'own', 412],
        [PRIYA, 'ticket-router', 'unclear', 150],
        [ARJUN, 'queue-saga', 'shared', 83],
        [HUDA, 'rag-kit', 'small', 3],
        [OMAR, 'rag-kit', 'fork', null],
        [DANIEL, 'support-search', 'check_live', null],
        [RANA, 'eval-notebook', 'checking', null],
        // AIV-P1-459: 0 of 17 is "Authorship unclear", not a small share.
        [YOUSSEF, 'feature-store', 'unmatched', 0],
      ]),
    );
    // Tarek applied to another job: his read is not this job's, though the caller named him.
    expect(found.map((f) => f.candidateId)).not.toContain(TAREK);
    expect(found).toHaveLength(8);
  });

  it('a rerun of the seed stores nothing new', async () => {
    const before = await counts(w1);
    await withWorkspace(app, w1, (tx) =>
      seedRepositoryRead(tx, w1, {
        candidateId: SARA,
        label: 'llm-eval-harness',
        url: `https://code.credalent.example/${SARA}/llm-eval-harness`,
        githubLogin: login('sara'),
        status: 'read',
        authored: 412,
        total: 460,
        at: NOW,
      }),
    );
    expect(await counts(w1)).toEqual(before);
  });
});

describe('Scenario: Work that is not theirs counts zero and changes nothing else', () => {
  // SAFETY: mutation check: dropped the `fork` early return and the `status === 'read'` guard from authorshipCheckOf, so a fork's stored commits were counted as the candidate's -> 'a fork or an inaccessible repository counts zero' failed
  it('a fork or an inaccessible repository counts zero, even with commit numbers stored on it', async () => {
    // Numbers on a non-read row cannot be written by the reader; force them in to prove nothing reads them.
    await withWorkspace(app, w1, (tx) =>
      tx.execute(
        sql`update evidence.repository_read set total_commits = 460, authored_commits = 412, generated_only_commits = 0,
          generated_checked = 0, commits_truncated = false where candidate_id in (${OMAR}, ${DANIEL})`,
      ),
    );
    const found = await checks(ALEX, w1);
    for (const candidateId of [OMAR, DANIEL]) {
      const line = found.find((f) => f.candidateId === candidateId);
      expect(line?.check.counts).toBeNull();
      expect(['fork', 'check_live']).toContain(line?.check.outcome);
    }
    // The reader wrote no item for either: nothing of them is cited, so nothing backs a score.
    const items = await as(ALEX, w1, (ctx) => evidence.listEvidenceForCandidate(ctx, OMAR, JOB));
    expect(items).toEqual([]);
    expect(await as(ALEX, w1, (ctx) => evidence.listEvidenceForCandidate(ctx, DANIEL, JOB))).toEqual([]);
  });

  it('reading the checks writes nothing: no source, item, event or audit entry', async () => {
    const before = await counts(w1);
    await checks(ALEX, w1);
    expect(await counts(w1)).toEqual(before);
  });
});

describe('Scenario: Job scope, server-side', () => {
  // SAFETY: mutation check: dropped the job resource from authorize in listAuthorshipChecks -> 'an interviewer or hiring owner reads the checks only for a job they are granted' failed
  it('an interviewer or hiring owner reads the checks only for a job they are granted', async () => {
    await expect(checks(LINA, w1)).rejects.toThrow(ForbiddenError);
    await expect(checks(HASSAN, w1)).rejects.toThrow(ForbiddenError);
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, job_id, granted_by)
        values (gen_random_uuid(), ${w1}, ${HASSAN}, ${JOB}, ${ALEX})`),
    );
    expect(await checks(HASSAN, w1)).toHaveLength(8);
    // The grant is on one job: another job's candidates give no job to authorise against.
    await expect(as(HASSAN, w1, (ctx) => evidence.listAuthorshipChecks(ctx, OTHER_JOB, [SARA]))).rejects.toThrow(
      ForbiddenError,
    );
    // Still refused for the interviewer, and nothing about a repository is in the refusal.
    await expect(checks(LINA, w1)).rejects.toThrow(ForbiddenError);
  });

  it('a granted hiring owner on a job with no one ranked yet gets an empty list, not a refusal', async () => {
    expect(await as(HASSAN, w1, (ctx) => evidence.listAuthorshipChecks(ctx, JOB, []))).toEqual([]);
  });

  it('what a granted hiring owner gets holds outcome, repository name, proof date and numbers, nothing more', async () => {
    const [first] = await checks(HASSAN, w1);
    expect(Object.keys(first ?? {}).toSorted()).toEqual(['candidateId', 'check', 'provenAt', 'repository', 'sourceId']);
    expect(Object.keys(first?.check ?? {}).toSorted()).toEqual(['counts', 'outcome']);
  });
});

describe('Scenario: Workspace isolation', () => {
  it("W2 reads none of W1's repository reads, even with no WHERE clause or W1's candidate ids", async () => {
    expect(await checks(ALEX, w2)).toEqual([]);
    expect([
      ...(await withWorkspace(app, w2, (tx) => tx.execute(sql`select * from evidence.repository_read`))),
    ]).toEqual([]);
  });
});

// AIV-P2-111 "A different account is recorded as what it is". Last in the file: it rewrites Sara's stored read.
describe('Scenario: A proven account that is not the CV profile’s', () => {
  it('says the accounts differ, shows no proof date for the profile, and keeps the gap', async () => {
    const sara = async () => (await checks(ALEX, w1)).find((f) => f.candidateId === SARA);
    expect(await sara()).toMatchObject({ provenAt: NOW });
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update evidence.repository_read set via = 'cv_profile', github_login = null,
        url = 'https://github.com/other-credalent-example/llm-eval-harness' where candidate_id = ${SARA}`),
    );
    const line = await sara();
    expect(line).toMatchObject({ proofDiffers: true, loginCapped: true });
    expect(line).not.toHaveProperty('provenAt');
  });
});
