import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { EvidenceContract } from '@credalent/evidence';
import { createEvidence } from '@credalent/evidence/composition';
import type { Competency, JobsContract, WorkspaceLibrary } from '@credalent/jobs';
import { createJobs, createLibrary } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-159: which must-haves a CV mentions, read on real PostgreSQL as aivera_app. Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-0000000159a1'; // recruiter and admin
const HANA = '0190d4a2-0000-7000-8000-0000000159a2'; // hiring owner of the QA job
const NOW = new Date('2026-12-20T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let evidence: EvidenceContract;
let library: WorkspaceLibrary;
let demo: string;
let other: string;
let qa: string;
let fatima: string;
let youssef: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const asAyesha = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => as(AYESHA, demo, fn);

const competency = (name: string, weightPercent: number, type: Competency['type']): Competency => ({
  name,
  evidenceExpected: name === 'Test automation' ? 'Playwright tests' : 'A repository or a document',
  weightPercent,
  levelNeeded: 3,
  type,
  origin: 'from_description',
});

const personWithCv = async (displayName: string, lines: string[]) => {
  const { personId } = await asAyesha((ctx) =>
    createCandidates(workspaces, () => NOW).findOrCreatePerson(ctx, {
      displayName,
      identifiers: [{ type: 'email', value: `${displayName.toLowerCase().replaceAll(' ', '.')}@example.com` }],
      synthetic: true,
    }),
  );
  await asAyesha((ctx) =>
    evidence.recordEvidence(ctx, {
      candidateId: personId,
      source: {
        kind: 'cv',
        label: 'CV',
        url: null,
        blobFileId: null,
        capturedAt: NOW,
        checkedAt: null,
        checkMethod: null,
      },
      items: lines.map((excerpt) => ({
        excerpt,
        excerptSpan: null,
        provenance: 'claim' as const,
        strength: 'claim' as const,
        limit: 'CV statement only; nothing to inspect yet.',
      })),
      synthetic: true,
    }),
  );
  return personId;
};

const read = (userId: string) =>
  as(userId, demo, async (ctx) => {
    const mustHaves = await jobs.listMustHaveTerms(ctx, [qa]);
    return evidence.listCvMentionsForJobs(
      ctx,
      new Map([[qa, { candidateIds: [fatima, youssef], mustHaves: mustHaves.get(qa) ?? [] }]]),
    );
  });

const counts = () =>
  admin.execute(sql`select (select count(*) from evidence.outbox)::int as evidence,
    (select count(*) from jobs.outbox)::int as jobs, (select count(*) from evidence.item)::int as items,
    (select count(*) from assessment.result)::int as results`);

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  const audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  library = createLibrary(workspaces, audit, () => NOW);
  evidence = createEvidence(workspaces, audit, () => NOW);
  const make = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'QA',
        synthetic: true,
        creatorUserId: AYESHA,
      })
    ).id;
  demo = await make('Demo hiring team');
  other = await make('Gulf Talent Partners');
  await withWorkspace(app, demo, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${demo}, ${HANA}, 'hiring_owner', 'active')`,
    ),
  );
  qa = (
    await asAyesha((ctx) =>
      jobs.createJob(ctx, {
        title: 'QA Automation Engineer',
        jobType: 'qa_test_automation',
        description: 'QA Automation Engineer, synthetic demo job.',
        synthetic: true,
        hiringOwnerUserId: HANA,
      }),
    )
  ).id;
  // The alias lives in the workspace library, never in the rubric's snapshot.
  await asAyesha((ctx) =>
    library.saveDefinition(ctx, {
      kind: 'skill',
      mode: 'new',
      packKey: '',
      key: 'northwind_clusters',
      name: 'Cluster operations',
      category: 'method',
      description: 'Runs clusters.',
      levels: ['Names it.', 'Uses it with help.', 'Uses it alone.', 'Leads its use.', 'Sets the standard.'],
      indicators: null,
      negativeIndicators: null,
      aliases: ['K8s'],
    }),
  );
  await asAyesha(async (ctx) => {
    const version = await jobs.saveRubric(ctx, qa, {
      successStatement: 'Ships.',
      competencies: [
        competency('Test automation', 40, 'mandatory'),
        competency('Platform', 30, 'mandatory'),
        competency('Communication', 30, 'mandatory'),
      ],
      skills: [
        {
          skillKey: 'northwind_clusters',
          source: 'workspace',
          competencies: ['Platform'],
          levelNeeded: 3,
          type: 'mandatory',
          weightPercent: null,
        },
      ],
    });
    await jobs.approveRubric(ctx, version.id, 'Synthetic: approved for the test.', { revision: version.revision });
  });
  fatima = await personWithCv('Fatima Al Hammadi', ['playwright', 'Ran K8s clusters in production.']);
  youssef = await personWithCv('Youssef Aziz', ['Led a small team.']);
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Which must-haves a CV mentions', () => {
  it('matches required skills by name or alias and the wording of the competency, queuing and storing nothing', async () => {
    const before = await counts();
    const found = (await read(AYESHA)).get(qa);
    expect(found?.get(fatima)?.mustHaves.map((m) => [m.name, m.mention])).toEqual([
      ['Test automation', 'mentioned'],
      ['Platform', 'mentioned'],
      ['Communication', 'cannot_tell'],
    ]);
    // Thin mentions hide nobody: he is answered too.
    expect(found?.get(youssef)).toMatchObject({ fromCv: true });
    expect(found?.get(youssef)?.mustHaves.map((m) => m.mention)).toEqual([
      'not_mentioned',
      'not_mentioned',
      'cannot_tell',
    ]);
    expect(await counts()).toEqual(before);
  });

  it('shows mentions once a scoring guide is approved after the CVs arrived, queuing no evidence work', async () => {
    const job = await asAyesha((ctx) =>
      jobs.createJob(ctx, {
        title: 'QA Automation Engineer II',
        jobType: 'qa_test_automation',
        description: 'Synthetic demo job.',
        synthetic: true,
      }),
    );
    const version = await asAyesha((ctx) =>
      jobs.saveRubric(ctx, job.id, {
        successStatement: 'Ships.',
        competencies: [competency('Test automation', 100, 'mandatory')],
      }),
    );
    expect(await asAyesha((ctx) => jobs.listMustHaveTerms(ctx, [job.id]))).toEqual(new Map());
    const evidenceBefore = (await counts())[0]?.['evidence'];
    await asAyesha((ctx) =>
      jobs.approveRubric(ctx, version.id, 'Synthetic: approved for the test.', { revision: version.revision }),
    );
    const found = await asAyesha(async (ctx) => {
      const mustHaves = (await jobs.listMustHaveTerms(ctx, [job.id])).get(job.id) ?? [];
      return evidence.listCvMentionsForJobs(ctx, new Map([[job.id, { candidateIds: [fatima], mustHaves }]]));
    });
    expect(
      found
        .get(job.id)
        ?.get(fatima)
        ?.mustHaves.map((m) => m.mention),
    ).toEqual(['mentioned']);
    expect((await counts())[0]?.['evidence']).toBe(evidenceBefore);
  });

  // SAFETY: mutation check: removed the authorize in listCvMentionsForJobs -> this failed
  it('refuses a hiring owner, even of that job', async () => {
    await expect(read(HANA)).rejects.toBeInstanceOf(ForbiddenError);
  });

  // The other workspace's session asks for this one by id: only row-level security stands between them.
  // SAFETY: mutation check: disabled row level security on evidence.item and evidence.source -> this failed
  it("returns no CV item of another workspace with the repository's workspace filter satisfied", async () => {
    const found = await as(AYESHA, other, (ctx) =>
      evidence.listCvMentionsForJobs(
        { ...ctx, workspaceId: demo },
        new Map([[qa, { candidateIds: [fatima], mustHaves: [] }]]),
      ),
    );
    expect(found.get(qa)?.get(fatima)?.fromCv).toBe(false);
  });
});
