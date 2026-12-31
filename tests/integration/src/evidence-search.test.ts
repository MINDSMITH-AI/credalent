import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import {
  createCandidates,
  displayNamesInWorkspace,
  namedPeopleAsSystem,
  nameUnnamedPerson,
} from '@credalent/candidates/composition';
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import {
  EvidenceRecordedV1,
  type EvidenceContract,
  type EvidenceSearchInput,
  type RecordEvidenceInput,
} from '@credalent/evidence';
import { createConsumer, type Handler } from '@credalent/db/consumer';
import { newEnvelope } from '@credalent/db/outbox';
import {
  createEvidence,
  createEvidenceMappingHandlers,
  EVIDENCE_QUEUE,
  personErasure,
} from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import type { Role, WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { receiveConfirmed } from './confirmedBatch.ts';

// AIV-P1-162, AIV-P1-794 acceptance scenarios: recorded evidence found by its words through the evidence contract, on
// PostgreSQL as the non-owner aivera_app role. No model and no worker takes part: nothing here is given one. The member's
// jobs and applicants are read as the top-bar search reads them (apps/web features/search). Synthetic cast (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const dropVectors = join(dbCli, '..', '..', '..', 'ai', 'src', 'infrastructure', 'migrations', '0004_drop_vectors.sql');

const AYESHA = '0190d4a2-0000-7000-8000-00000000a1e1'; // admin of Meridian Talent, records the evidence
const HASSAN = '0190d4a2-0000-7000-8000-0000000062aa'; // hiring owner granted Senior AI Engineer
const RASHID = '0190d4a2-0000-7000-8000-0000000062bb'; // hiring owner granted only QA Automation Engineer
const NOOR = '0190d4a2-0000-7000-8000-0000000062cc'; // interviewer granted no job
const CAMILLE = '0190d4a2-0000-7000-8000-0000000062ee'; // hiring owner granted Senior AI Engineer and Data Engineer
const OMAR = '0190d4a2-0000-7000-8000-0000000062dd'; // admin of Gulf Talent Partners
const NOW = new Date('2026-11-20T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let meridian: string;
let gulf: string;
let sae: string;
let sara: string;
let hessa: string;
let gulfJob: string;
let layla: string;
let qa: string;
let mark: string;
let rana: string; // applied, not named yet
let data: string; // a job of nobody's grant, which Sara applied to too
let harness: string; // Sara's evaluation harness item
let costClaim: string; // Sara's CV claim of a 40% cost cut
let hessaItem: string;
let gulfItem: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);

/** What the top-bar search sends: the member's applications on the jobs they see. */
async function applicationsOf(ctx: WorkspaceContext): Promise<EvidenceSearchInput['applications']> {
  const applications = [];
  for (const job of await jobs.listJobs(ctx))
    for (const a of await intake.listApplicationsForJob(ctx, job.id))
      applications.push({ candidateId: a.personId, jobId: job.id });
  return applications;
}
const searchAs = (userId: string, workspaceId: string, query: string) =>
  as(userId, workspaceId, async (ctx) =>
    evidence.searchEvidence(ctx, { query, applications: await applicationsOf(ctx) }),
  );
const idsOf = async (...args: Parameters<typeof searchAs>) => (await searchAs(...args)).map((h) => h.itemId);

const item = (
  candidateId: string,
  source: { kind: RecordEvidenceInput['source']['kind']; label: string },
  excerpt: string,
  provenance: 'corroborated' | 'submitted' | 'claim' = 'submitted',
): RecordEvidenceInput => ({
  candidateId,
  source: {
    ...source,
    url: null,
    blobFileId: null,
    capturedAt: new Date('2026-11-10T08:00:00.000Z'),
    checkedAt: null,
    checkMethod: null,
  },
  items: [
    {
      excerpt,
      excerptSpan: null,
      provenance,
      strength: provenance === 'corroborated' ? 'strong' : 'supporting',
      limit: 'A synthetic limit.',
      competencies: [],
    },
  ],
  synthetic: true,
});

async function record(userId: string, workspaceId: string, input: RecordEvidenceInput) {
  const { itemIds } = await as(userId, workspaceId, (ctx) => evidence.recordEvidence(ctx, input));
  const [id] = itemIds;
  if (!id) throw new Error('no item recorded');
  return id;
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  audit = createAudit(app, () => NOW);
  workspaces = createWorkspaces(app, audit);
  jobs = createJobs(workspaces, audit, () => NOW);
  intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit, () => NOW);
  evidence = createEvidence(
    workspaces,
    audit,
    () => NOW,
    createCandidateJobResolver(jobs),
    undefined,
    namedPeopleAsSystem,
  );

  const newWorkspace = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  meridian = await newWorkspace('Meridian Talent', AYESHA);
  gulf = await newWorkspace('Gulf Talent Partners', OMAR);
  for (const [userId, role] of [
    [HASSAN, 'hiring_owner'],
    [RASHID, 'hiring_owner'],
    [CAMILLE, 'hiring_owner'],
    [NOOR, 'interviewer'],
  ] as [string, Role][])
    await withWorkspace(app, meridian, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${meridian}, ${userId}, ${role}, 'active')`,
      ),
    );
  const newJob = (userId: string, workspaceId: string, title: string, hiringOwnerUserId: string | null) =>
    as(
      userId,
      workspaceId,
      async (ctx) =>
        (
          await jobs.createJob(ctx, {
            title,
            jobType: 'ai_llm_engineering',
            hiringOwnerUserId,
            description: `${title}, synthetic demo job.`,
            synthetic: true,
          })
        ).id,
    );
  const apply = async (userId: string, workspaceId: string, jobId: string, displayName: string, n: number) =>
    (
      await as(userId, workspaceId, (ctx) =>
        receiveConfirmed(intake, ctx, {
          jobId,
          person: {
            displayName,
            identifiers: [{ type: 'cv_hash', value: String(n).padStart(64, '0') }],
            synthetic: true,
          },
          source: 'linkedin',
          fileIds: [crypto.randomUUID()],
        }),
      )
    ).personId;
  sae = await newJob(AYESHA, meridian, 'Senior AI Engineer', HASSAN);
  qa = await newJob(AYESHA, meridian, 'QA Automation Engineer', RASHID);
  sara = await apply(AYESHA, meridian, sae, 'Sara Al Qahtani', 1);
  hessa = await apply(AYESHA, meridian, qa, 'Hessa Al Mazrouei', 2);
  data = await newJob(AYESHA, meridian, 'Data Engineer', null);
  expect(await apply(AYESHA, meridian, data, 'Sara Al Qahtani', 1)).toBe(sara);
  rana = await apply(AYESHA, meridian, sae, UNNAMED_APPLICANT, 9);
  mark = await apply(AYESHA, meridian, data, 'Mark Reyes', 10);
  gulfJob = await newJob(OMAR, gulf, 'Senior AI Engineer', null);
  layla = await apply(OMAR, gulf, gulfJob, 'Layla Haddad', 3);

  // Background: Sara's evidence for "Senior AI Engineer".
  harness = await record(
    AYESHA,
    meridian,
    item(
      sara,
      { kind: 'repository', label: 'llm-eval-harness' },
      'Built the evaluation harness for retrieval: 412 of 460 commits.',
      'corroborated',
    ),
  );
  costClaim = await record(
    AYESHA,
    meridian,
    item(sara, { kind: 'cv', label: 'CV' }, 'Reduced cost per request by 40% with cached retrieval.', 'claim'),
  );
  hessaItem = await record(
    AYESHA,
    meridian,
    item(hessa, { kind: 'document', label: 'Test plan' }, 'An evaluation harness for flaky end-to-end suites.'),
  );
  gulfItem = await record(
    OMAR,
    gulf,
    item(layla, { kind: 'repository', label: 'evaluation-harness' }, 'An evaluation harness, all commits hers.'),
  );
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Every word must match', () => {
  it('"evaluations harness" finds the item with its provenance and the job it opens on; "harness kubernetes" does not', async () => {
    expect(await searchAs(AYESHA, meridian, 'evaluations harness')).toContainEqual({
      itemId: harness,
      candidateId: sara,
      jobId: sae,
      anchorItemId: null,
      label: 'llm-eval-harness',
      excerpt: 'Built the evaluation harness for retrieval: 412 of 460 commits.',
      provenance: 'corroborated',
      sourceKind: 'repository',
    });
    expect(await searchAs(AYESHA, meridian, 'harness kubernetes')).toEqual([]);
  });

  it.each([
    ['the label alone', 'llm-eval-harness'],
    ['one word in the label, the other in the excerpt', 'llm retrieval'],
    ['other case, stop words and signs', 'The HARNESS for: "retrieval"!'],
    ['a number', '412 commits'],
  ])('finds it by %s', async (_, query) => {
    expect(await idsOf(AYESHA, meridian, query)).toEqual([harness]);
  });

  it.each(['zzzz', 'zzqxv<script>', 'harness zzqxv', "harness' | zzqxv:*", 'the of and', '!!', 'ha'])(
    '%j finds nothing',
    async (query) => {
      expect(await searchAs(AYESHA, meridian, query)).toEqual([]);
    },
  );

  it('reads a path, an accent and Arabic vowel marks as words, and a page of text is stored whole', async () => {
    const paths = await record(
      AYESHA,
      meridian,
      item(sara, { kind: 'repository', label: 'worker' }, 'Changed src/queues/dispatcher.py for the résumé importer.'),
    );
    const arabic = await record(
      AYESHA,
      meridian,
      item(sara, { kind: 'document', label: 'تقرير' }, 'بَنَت نموذج التقييم'),
    );
    expect(await idsOf(AYESHA, meridian, 'dispatcher queues resume')).toEqual([paths]);
    expect(await idsOf(AYESHA, meridian, 'src/queues/dispatcher.py')).toEqual([paths]);
    expect(await idsOf(AYESHA, meridian, 'بنت التقييم')).toEqual([arabic]);
    // Over a million characters, no word twice: past what one tsvector holds.
    // SAFETY: mutation check: removed left(…, 100000) from migration 0077 -> this test failed (54000)
    const page = Array.from({ length: 200_000 }, (_, n) => `w${n.toString(36)}`).join(' ');
    const long = await record(
      AYESHA,
      meridian,
      item(sara, { kind: 'shipped_product', label: 'Page' }, `Zanzibar ${page}`),
    );
    expect(await idsOf(AYESHA, meridian, 'zanzibar')).toEqual([long]);
  }, 60_000);

  it("opens the card the job's profile shows: once the item is linked to the job, the result anchors on it", async () => {
    const anchorOf = async () =>
      (await searchAs(AYESHA, meridian, 'evaluation harness')).find((h) => h.itemId === harness)?.anchorItemId;
    // Not on any card yet: the result opens the profile alone.
    expect(await anchorOf()).toBeNull();
    await as(AYESHA, meridian, (ctx) =>
      evidence.linkToCompetency(ctx, harness, { jobId: sae, competencyId: crypto.randomUUID(), level: 4 }, 'Checked'),
    );
    expect(await anchorOf()).toBe(harness);
  });

  // SAFETY: mutation check: anchored on the source's first mapped item (no `quoting`) in anchorOf -> this test failed (the rewrite's card)
  // SAFETY: mutation check: isNull(item.mappingId) removed from the store's search -> this test failed (the mapped copy was a hit too)
  it("a CV claim opens the mapping run's card quoting that claim, not another line of the same CV, and is found once", async () => {
    const lines = ['Led the retrieval rewrite for site search.', 'Halved the inference cost per request with caching.'];
    const { sourceId, itemIds } = await as(AYESHA, meridian, (ctx) =>
      evidence.recordEvidence(ctx, {
        ...item(sara, { kind: 'cv', label: 'CV' }, 'unused', 'claim'),
        items: lines.map((excerpt) => ({
          excerpt,
          excerptSpan: 'page 1',
          provenance: 'claim' as const,
          strength: 'supporting' as const,
          limit: 'A claim until a document or a second source supports it.',
          competencies: [],
        })),
      }),
    );
    // The job's mapping run, as the worker stores it (AIV-P1-027): its own items quoting each line, on the job's cards.
    const mapped = lines.map(() => crypto.randomUUID());
    await withWorkspace(app, meridian, async (tx) => {
      const run = crypto.randomUUID();
      await tx.execute(sql`insert into evidence.mapping
        (id, workspace_id, candidate_id, job_id, rubric_version_id, prompt_version, model, changes, created_at)
        values (${run}, ${meridian}, ${sara}, ${sae}, ${crypto.randomUUID()}, 'test@1', 'fake', '[]'::jsonb, ${NOW.toISOString()})`);
      for (const [n, excerpt] of lines.entries()) {
        await tx.execute(sql`insert into evidence.item (id, workspace_id, source_id, candidate_id, excerpt, provenance,
            strength, limit_statement, synthetic, created_at, mapping_id)
          values (${mapped[n]}, ${meridian}, ${sourceId}, ${sara}, ${excerpt}, 'claim', 'supporting', 'A claim.', true,
            ${NOW.toISOString()}, ${run})`);
        await tx.execute(sql`insert into evidence.competency_link (workspace_id, item_id, job_id, competency_id, level)
          values (${meridian}, ${mapped[n]}, ${sae}, ${crypto.randomUUID()}, 3)`);
      }
    });
    const found = await searchAs(AYESHA, meridian, 'inference cost caching');
    expect(found.map((h) => [h.itemId, h.anchorItemId])).toEqual([[itemIds[1], mapped[1]]]);
  });

  it('a claim is found as a claim, and the search writes nothing', async () => {
    const counts = () =>
      withWorkspace(app, meridian, async (tx) => [
        ...(await tx.execute(sql`select (select count(*) from evidence.outbox)::int as events,
          (select count(*) from audit.entry)::int as audited, (select count(*) from evidence.item)::int as items`)),
      ]);
    const before = await counts();
    expect(await searchAs(AYESHA, meridian, 'reduce cost')).toMatchObject([{ itemId: costClaim, provenance: 'claim' }]);
    // No score, rank or stage can move: nothing is written, so nothing is published or audited.
    expect(await counts()).toEqual(before);
  });
});

describe('Scenario: Names are not searched', () => {
  // SAFETY: mutation check: `names` sent empty to the store's search -> this test failed ("Sara" had to match too, so the harness was missed)
  // SAFETY: mutation check: the names removed from the query as typed, before it is stemmed -> this test failed ("Saras" found her letter)
  // SAFETY: mutation check: the names not stemmed as the query is -> this test failed ("Reyes" found his letter)
  it('"Sara evaluation harness" finds the harness whoever it belongs to, and a name alone finds nothing', async () => {
    const letter = await record(
      AYESHA,
      meridian,
      item(sara, { kind: 'document', label: 'Reference letter' }, 'Sara Al Qahtani led the migration.'),
    );
    expect(await idsOf(AYESHA, meridian, 'Sara evaluation harness')).toEqual(
      expect.arrayContaining([harness, hessaItem]),
    );
    expect(await idsOf(AYESHA, meridian, 'letter migration')).toEqual([letter]);
    // A name that itself ends as a plural does.
    await record(AYESHA, meridian, item(mark, { kind: 'document', label: 'Handover' }, 'Mark Reyes ran the handover.'));
    for (const name of [
      'Sara',
      'Sara Al Qahtani',
      'QAHTANI',
      'Saras',
      "Sara's",
      'qahtanis',
      'Hessa',
      'Hessas',
      'Reyes',
      'Mark Reyes',
    ])
      expect(await searchAs(AYESHA, meridian, name), name).toEqual([]);
  });
});

describe('Scenario: An applicant not named yet is not searched', () => {
  // SAFETY: mutation check: `named` holding every application's candidate in searchEvidence -> this test failed ("Rana" found her write-up)
  it("Rana Malik's write-up is found by neither her name nor its words until she is named, then by its words only", async () => {
    const writeUp = await record(
      AYESHA,
      meridian,
      item(rana, { kind: 'document', label: 'Write-up' }, 'Rana Malik wrote this evaluation harness.'),
    );
    expect(await searchAs(AYESHA, meridian, 'Rana')).toEqual([]);
    expect(await idsOf(AYESHA, meridian, 'evaluation harness')).not.toContain(writeUp);
    await withWorkspace(app, meridian, (tx) => nameUnnamedPerson(tx, meridian, rana, 'Rana Malik'));
    expect(await searchAs(AYESHA, meridian, 'Rana')).toEqual([]);
    expect(await idsOf(AYESHA, meridian, 'evaluation harness')).toContain(writeUp);
    await admin.execute(sql`delete from evidence.item where id = ${writeUp}`);
  });
});

/** Links the item to a competency of the job. */
const link = (itemId: string, jobId: string) =>
  as(AYESHA, meridian, (ctx) =>
    evidence.linkToCompetency(ctx, itemId, { jobId, competencyId: crypto.randomUUID(), level: 3 }, 'Checked'),
  );

describe('Scenario Outline: Only what the member may see', () => {
  beforeAll(async () => {
    await link(harness, sae);
    await link(hessaItem, qa);
  });

  // The three cases a hiring owner's profile hides (PR #2196 review). Ayesha, the admin, finds each, so the words match.
  // SAFETY: mutation check: `scoped` always false in searchEvidence -> all three failed (each came back to Hassan)
  it("another job's interview note is not found by a hiring owner of this job", async () => {
    const { itemIds } = await as(AYESHA, meridian, (ctx) =>
      evidence.recordInterviewSummary(ctx, {
        candidateId: sara,
        jobId: data,
        writtenAt: NOW,
        from: 'scorecard',
        items: [
          {
            competencyId: crypto.randomUUID(),
            excerpt: 'Hesitated on warehouse partitioning.',
            strength: 'medium',
            level: 2,
          },
        ],
        synthetic: true,
      }),
    );
    expect(await idsOf(AYESHA, meridian, 'warehouse partitioning')).toEqual(itemIds);
    expect(await searchAs(HASSAN, meridian, 'warehouse partitioning')).toEqual([]);
  });

  it("another job's reference call is not found by a hiring owner of this job", async () => {
    const claim = await record(
      AYESHA,
      meridian,
      item(sara, { kind: 'repository', label: 'warehouse-jobs' }, 'Wrote the nightly loads.', 'corroborated'),
    );
    await link(claim, data);
    const { itemIds } = await as(AYESHA, meridian, (ctx) =>
      evidence.recordReferenceCall(ctx, {
        candidateId: sara,
        jobId: data,
        calledOn: '2026-11-18',
        calledRole: 'manager',
        origin: 'nominated',
        relativeLevel: 'more_senior',
        overlapFrom: '2023-03',
        overlapTo: '2025-06',
        claims: [{ itemId: claim, answer: 'confirmed', notes: 'She wrote the nightly loads.' }],
      }),
    );
    expect(await idsOf(AYESHA, meridian, 'reference call')).toEqual(itemIds);
    expect(await searchAs(HASSAN, meridian, 'reference call')).toEqual([]);
  });

  // SAFETY: mutation check: the newest-run test dropped from placeOf (any link to the job is enough) -> this test failed (the earlier run's item came back)
  it('a page that opens with an email is not found by it, nor by a mapping run since replaced; its linked line is found by its own words', async () => {
    const page = 'sara.alqahtani@example.com +971 50 555 0100. Tuned the ledger reconciler for month end.';
    const { sourceId, itemIds } = await as(AYESHA, meridian, (ctx) =>
      evidence.recordEvidence(ctx, item(sara, { kind: 'shipped_product', label: 'Portfolio page' }, page)),
    );
    const quoted = async (excerpt: string, at: Date) => {
      const [run, id] = [crypto.randomUUID(), crypto.randomUUID()];
      await withWorkspace(app, meridian, async (tx) => {
        await tx.execute(sql`insert into evidence.mapping
          (id, workspace_id, candidate_id, job_id, rubric_version_id, prompt_version, model, changes, created_at)
          values (${run}, ${meridian}, ${sara}, ${sae}, ${crypto.randomUUID()}, 'test@1', 'fake', '[]'::jsonb, ${at.toISOString()})`);
        await tx.execute(sql`insert into evidence.item (id, workspace_id, source_id, candidate_id, excerpt, provenance,
            strength, limit_statement, synthetic, created_at, mapping_id)
          values (${id}, ${meridian}, ${sourceId}, ${sara}, ${excerpt}, 'submitted', 'supporting', 'A limit.', true,
            ${at.toISOString()}, ${run})`);
        await tx.execute(sql`insert into evidence.competency_link (workspace_id, item_id, job_id, competency_id, level)
          values (${meridian}, ${id}, ${sae}, ${crypto.randomUUID()}, 3)`);
      });
      return id;
    };
    await quoted('sara.alqahtani@example.com', new Date(NOW.getTime() + 60_000));
    const card = await quoted('Tuned the ledger reconciler for month end.', new Date(NOW.getTime() + 120_000));
    for (const query of ['example com', '971 50', 'alqahtani'])
      expect(await searchAs(HASSAN, meridian, query), query).toEqual([]);
    expect(await idsOf(AYESHA, meridian, '971 50')).toEqual(itemIds);
    expect(await searchAs(HASSAN, meridian, 'ledger reconciler')).toMatchObject([
      { itemId: card, anchorItemId: card, excerpt: 'Tuned the ledger reconciler for month end.' },
    ]);
  });

  // SAFETY: mutation check: only the candidate's first job looked at in searchEvidence -> this test failed (one of the two missing)
  it('Camille Fares, hiring owner granted two jobs of one candidate, finds what is linked to each, on its own job', async () => {
    for (const jobId of [sae, data])
      await admin.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, job_id, granted_by)
        values (gen_random_uuid(), ${meridian}, ${CAMILLE}, ${jobId}, ${AYESHA})`);
    const source = { kind: 'document', label: 'Archive notes' } as const;
    const payroll = await record(AYESHA, meridian, item(sara, source, 'Sharded the payroll archive.'));
    const invoices = await record(AYESHA, meridian, item(sara, source, 'Sharded the invoice archive.'));
    await link(payroll, sae);
    await link(invoices, data);
    const found = await searchAs(CAMILLE, meridian, 'sharded archive');
    expect(new Map(found.map((h) => [h.itemId, h.jobId]))).toEqual(
      new Map([
        [payroll, sae],
        [invoices, data],
      ]),
    );
    expect(await idsOf(HASSAN, meridian, 'sharded archive')).toEqual([payroll]);

    // One line of one source, linked to both jobs by a copy each, is one result; another source's same words are another.
    // SAFETY: mutation check: `jobId` added to `line` in searchEvidence -> this test failed (both copies shown)
    // SAFETY: mutation check: `sourceId` left out of `line` -> this test failed (the other source's item hidden)
    const same = item(sara, source, 'Compacted the audit backlog.');
    const { itemIds: copies } = await as(AYESHA, meridian, (ctx) =>
      evidence.recordEvidence(ctx, { ...same, items: [...same.items, ...same.items] }),
    );
    const elsewhere = await record(AYESHA, meridian, same);
    await link(copies[0] ?? '', sae);
    await link(copies[1] ?? '', data);
    await link(elsewhere, sae);
    const lines = await idsOf(CAMILLE, meridian, 'compacted backlog');
    expect(lines).toHaveLength(2);
    expect(lines).toContain(elsewhere);
  });

  it('Hassan Barakat, hiring owner granted "Senior AI Engineer", finds the harness', async () => {
    expect(await idsOf(HASSAN, meridian, 'evaluation harness')).toEqual([harness]);
  });

  // Several layers stop this (the links' job scope, the linked-to-the-job test, `candidate.view`); the last one's mutation check is in
  // modules/evidence search.test.ts.
  it('Rashid Al Nuaimi, hiring owner granted only "QA Automation Engineer": nothing of Sara is found, even if asked for her', async () => {
    expect(await idsOf(RASHID, meridian, 'evaluation harness')).toEqual([hessaItem]);
    // A caller that names Sara's application anyway still gets none of hers: the contract authorises each candidate.
    const tampered = await as(RASHID, meridian, async (ctx) =>
      evidence.searchEvidence(ctx, {
        query: 'evaluation harness',
        applications: [...(await applicationsOf(ctx)), { candidateId: sara, jobId: sae }],
      }),
    );
    expect(tampered.map((h) => h.candidateId)).toEqual([hessa]);
  });

  it('Noor Panel, an interviewer granted no job: nothing is found', async () => {
    expect(await searchAs(NOOR, meridian, 'evaluation harness')).toEqual([]);
  });

  // Two layers (ADR-005): the repository's workspace filter, and row-level security on evidence.item and evidence.source.
  // SAFETY: mutation check: eq(item.workspaceId, workspaceId) removed from the store's search -> still passed (row-level security alone);
  // SAFETY: mutation check: that, and evidence.item and evidence.source with NO FORCE and DISABLE ROW LEVEL SECURITY -> this test failed (Gulf's rows were read)
  it("a member of another workspace: Gulf Talent Partners' item is never found, even when its candidate is named", async () => {
    const asked = await as(AYESHA, meridian, async (ctx) =>
      evidence.searchEvidence(ctx, {
        query: 'evaluation harness',
        applications: [{ candidateId: layla, jobId: gulfJob }, ...(await applicationsOf(ctx))],
      }),
    );
    expect(asked.map((h) => h.itemId)).toEqual(expect.arrayContaining([harness, hessaItem]));
    expect(asked.map((h) => h.itemId)).not.toContain(gulfItem);
    // Row-level security by itself: no workspace filter, and Meridian's scope sees no Gulf row.
    const words = await withWorkspace(app, meridian, (tx) =>
      tx.execute<{ w: string }>(
        sql`select distinct workspace_id::text as w from evidence.item where search_words @@ plainto_tsquery('english', 'evaluation harness')`,
      ),
    );
    expect([...words].map((r) => r.w)).toEqual([meridian]);
    expect(await idsOf(OMAR, gulf, 'evaluation harness')).toEqual([gulfItem]);
  });
});

describe('Scenario: Nothing is missed for being far away', () => {
  it('one old item holding both words is found among 2,000 newer ones that hold neither, by the candidates index', async () => {
    const old = await record(
      AYESHA,
      meridian,
      item(sara, { kind: 'document', label: 'Runbook' }, 'Rotated the turbine telemetry nightly.'),
    );
    // Another 20,000 in the other workspace, so reading the whole table is not the cheap way.
    for (const [workspaceId, template, count] of [
      [meridian, old, 2_000],
      [gulf, gulfItem, 20_000],
    ] as const)
      await admin.execute(sql`insert into evidence.item (id, workspace_id, source_id, candidate_id, excerpt, provenance,
          strength, limit_statement, synthetic, created_at)
        select gen_random_uuid(), ${workspaceId}, i.source_id, i.candidate_id, 'Closed ticket ' || n || ' on time.', 'submitted',
          'supporting', 'Synthetic.', true, i.created_at + n * interval '1 second'
        from evidence.item i, generate_series(1, ${count}::int) n where i.id = ${template}`);
    await admin.execute(sql`update evidence.item set created_at = created_at - interval '1 year' where id = ${old}`);
    await admin.$client.unsafe('analyze evidence.item; analyze evidence.source');
    // The plan PostgreSQL used for the module's own statement, handed back as a notice.
    for (const setting of [
      `session_preload_libraries = 'auto_explain'`,
      'auto_explain.log_min_duration = 0',
      `auto_explain.log_level = 'notice'`,
    ])
      await admin.$client.unsafe(`alter role aivera_app set ${setting}`);
    const plans: string[] = [];
    const explained = drizzle({
      connection: { url: urlFor('aivera_app'), max: 1, onnotice: (notice) => plans.push(notice['message'] ?? '') },
    });
    try {
      const found = await createWorkspaces(explained, audit).withWorkspace({ userId: AYESHA }, meridian, async (ctx) =>
        evidence.searchEvidence(ctx, { query: 'turbine telemetry', applications: await applicationsOf(ctx) }),
      );
      expect(found.map((h) => h.itemId)).toEqual([old]);
    } finally {
      await explained.$client.end();
    }
    const plan = plans.find((p) => p.includes('plainto_tsquery') && p.includes('search_words')) ?? '';
    expect(plan).toContain('item_candidate_idx');
    expect(plan).not.toContain('Seq Scan on item');
  }, 60_000);
});

describe('Scenario: Deleted evidence is gone at once', () => {
  it("erasing Hessa leaves none of her items to find and keeps Sara's, with no other job", async () => {
    expect(await idsOf(AYESHA, meridian, 'flaky suites')).toEqual([hessaItem]);
    await withWorkspace(app, meridian, (tx) => personErasure.erase(tx, meridian, hessa));
    expect(await searchAs(AYESHA, meridian, 'flaky suites')).toEqual([]);
    expect(await idsOf(AYESHA, meridian, 'evaluation harness')).toEqual([harness]);
  });
});

describe('Scenario: The stored vectors are removed', () => {
  // SAFETY: mutation check: TRUNCATE removed from migration 0004_drop_vectors -> this test failed (the vector stayed)
  it('the migration empties a filled table and changes no other', async () => {
    const items = () => admin.execute(sql`select count(*)::int as n from evidence.item`);
    const before = [...(await items())];
    // The table as the release before leaves it: no rule, one vector.
    await admin.execute(sql`drop rule chunk_keeps_nothing on search.chunk`);
    await admin.execute(sql`insert into search.chunk (id, workspace_id, owner_module, owner_id, chunk_index, start_offset,
        end_offset, text_hash, embedding, created_at)
      values (gen_random_uuid(), ${gulf}, 'evidence', ${gulfItem}, 0, 0, 10, 'h', array_fill(0, array[3072])::halfvec, now())`);
    expect(await admin.execute(sql`select 1 from search.chunk`)).toHaveLength(1);
    await admin.$client.unsafe(readFileSync(dropVectors, 'utf8'));
    expect(await admin.execute(sql`select 1 from search.chunk`)).toHaveLength(0);
    expect([...(await items())]).toEqual(before);
  });

  // The release before this one still runs while this one deploys, or after a rollback: its writes must neither fail nor
  // keep anything, and its deletions must still work.
  // SAFETY: mutation check: the rule removed from migration 0004_drop_vectors -> this test failed (one vector kept)
  it("none is left, an older worker's write is accepted and keeps nothing, and its delete finds nothing", async () => {
    await withWorkspace(app, meridian, async (tx) => {
      await tx.execute(sql`insert into search.chunk (id, workspace_id, owner_module, owner_id, chunk_index, start_offset,
          end_offset, text_hash, embedding, created_at)
        values (gen_random_uuid(), ${meridian}, 'evidence', ${harness}, 0, 0, 10, 'h', array_fill(0, array[3072])::halfvec, now())`);
      expect(await tx.execute(sql`delete from search.chunk returning id`)).toHaveLength(0);
    });
    expect(await admin.execute(sql`select 1 from search.chunk`)).toHaveLength(0);
  });
});

describe('Scenario: a leftover index message from the release before', () => {
  it('ends complete: its other work was done already, and the index job is no longer asked for', async () => {
    const mapped: string[] = [];
    const consumer = createConsumer({
      db: app,
      queue: EVIDENCE_QUEUE,
      handlers: createEvidenceMappingHandlers({
        applications: { jobsForCandidate: async (_tx: unknown, _w: string, id: string) => (mapped.push(id), []) },
      } as never).filter((h) => h.event.type === EvidenceRecordedV1.type) as Handler<unknown>[],
      now: () => NOW,
    });
    const body = newEnvelope(EvidenceRecordedV1, {
      workspaceId: meridian,
      payload: { candidateId: sara, sourceId: crypto.randomUUID(), itemIds: [harness] },
      occurredAt: NOW,
    });
    const settled: string[] = [];
    // The old worker's delivery did the mapping's part and was abandoned by the index job; this one is its redelivery.
    for (const deliveryCount of [1, 2])
      await consumer.handle({
        body,
        deliveryCount,
        complete: async () => void settled.push('complete'),
        abandon: async () => void settled.push('abandon'),
        deadLetter: async (reason) => void settled.push(reason),
      });
    expect(settled).toEqual(['complete', 'complete']);
    expect(mapped).toEqual([sara]);
  });
});
