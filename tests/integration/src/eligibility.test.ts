import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { MatchingContract } from '@credalent/assessment';
import { createAssessment, createMatching } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import type { CandidatesContract } from '@credalent/candidates';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createDecisions } from '@credalent/decisions/composition';
import { CV_SKILL_LIMIT, type EvidenceContract } from '@credalent/evidence';
import { createEvidence, createEvidenceRecords } from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import { applicationRecords, createIntake } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-155: who can be added to a job, composed over the real modules on PostgreSQL as aivera_app. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-0000000155a1'; // recruiter and admin
const HANA = '0190d4a2-0000-7000-8000-0000000155a2'; // hiring owner of the QA job
const NOOR = '0190d4a2-0000-7000-8000-0000000155a3'; // interviewer
const NOW = new Date('2026-12-20T09:00:00.000Z');

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let candidates: CandidatesContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let matching: MatchingContract;
let demo: string;
let other: string;
let qa: string;
let backend: string;
const ids: Record<string, string> = {};

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const asAyesha = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) => as(AYESHA, demo, fn);

const person = (displayName: string, workspaceId = demo) =>
  as(AYESHA, workspaceId, async (ctx) => {
    const { personId } = await candidates.findOrCreatePerson(ctx, {
      displayName,
      identifiers: [{ type: 'email', value: `${displayName.toLowerCase().replaceAll(' ', '.')}@example.com` }],
      synthetic: true,
    });
    return personId;
  });

const cv = (candidateId: string, lines: [string, string][]) =>
  asAyesha((ctx) =>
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
      items: lines.map(([excerpt, limit]) => ({
        excerpt,
        excerptSpan: null,
        provenance: 'claim' as const,
        strength: 'claim' as const,
        limit,
      })),
      synthetic: true,
    }),
  );

const apply = (personName: string, jobId: string, stage?: string) =>
  asAyesha(async (ctx) => {
    const { applicationId } = await intake.receiveApplication(ctx, {
      jobId,
      person: {
        displayName: personName,
        identifiers: [{ type: 'email', value: `${personName.toLowerCase().replaceAll(' ', '.')}@example.com` }],
        synthetic: true,
      },
      // The source label a recruiter sets by hand is not consent.
      source: 'careers_page',
    });
    return applicationId;
  }).then(async (applicationId) => {
    if (stage) await admin.execute(sql`update intake.application set stage = ${stage} where id = ${applicationId}`);
  });

const id = (name: string) => ids[name] as string;
const list = (userId = AYESHA, jobId = qa) => as(userId, demo, (ctx) => matching.listEligible(ctx, jobId));
const names = (people: { displayName: string }[]) => people.map((p) => p.displayName).toSorted();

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
  candidates = createCandidates(workspaces, () => NOW, {
    audit,
    applications: applicationRecords,
    evidence: createEvidenceRecords(() => NOW),
  });
  intake = createIntake(workspaces, candidates, jobs, displayNamesInWorkspace, audit, () => NOW);
  evidence = createEvidence(workspaces, audit, () => NOW);
  const assessment = createAssessment(workspaces, audit, jobs, () => NOW);
  const decisions = createDecisions(workspaces, jobs, assessment, audit, () => NOW);
  // No model is passed in: the read has no way to call one.
  matching = createMatching(workspaces, { jobs, evidence, candidates, intake, decisions });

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
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${demo}, ${HANA}, 'hiring_owner', 'active'), (${demo}, ${NOOR}, 'interviewer', 'active')`),
  );
  const job = async (title: string) =>
    (
      await asAyesha((ctx) =>
        jobs.createJob(ctx, {
          title,
          jobType: 'qa_test_automation',
          description: 'Synthetic demo job.',
          synthetic: true,
        }),
      )
    ).id;
  qa = await job('QA Automation Engineer');
  backend = await job('Staff Backend Engineer');
  await asAyesha(async (ctx) => {
    await workspaces.grantJobAccess(ctx, { userId: HANA, jobId: qa });
    await workspaces.grantJobAccess(ctx, { userId: NOOR, jobId: qa });
    const version = await jobs.saveRubric(ctx, qa, {
      successStatement: 'Ships.',
      competencies: [
        {
          name: 'Communication',
          evidenceExpected: 'A document',
          weightPercent: 60,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        },
        // Terms come from every competency, not only the must-haves.
        {
          name: 'Test automation',
          evidenceExpected: 'Playwright tests',
          weightPercent: 40,
          levelNeeded: 3,
          type: 'desirable',
          origin: 'from_description',
        },
      ],
    });
    await jobs.approveRubric(ctx, version.id, 'Synthetic: approved for the test.', { revision: version.revision });
  });

  for (const name of [
    'Imran Qureshi',
    'Noura Al Ketbi',
    'Lukas Schmidt',
    'Hala Saleh',
    'Youssef Aziz',
    'Fatima Al Hammadi',
    'Priya Nair',
    'Sara Khan',
    'Zaid Karim',
    'Mariam Haddad',
    'Ravi Menon',
    'Tariq Nasser',
  ])
    ids[name] = await person(name);
  await person('Leila Farouk', other);

  await apply('Imran Qureshi', backend, 'not_advanced');
  await apply('Lukas Schmidt', backend, 'interview');
  await apply('Noura Al Ketbi', backend);
  await apply('Hala Saleh', qa);
  await apply('Mariam Haddad', backend, 'withdrawn');
  // Youssef lists skills and nothing related; Fatima's related work is in another CV line; Noura has no listed skill.
  await cv(id('Youssef Aziz'), [['Figma', CV_SKILL_LIMIT]]);
  await cv(id('Fatima Al Hammadi'), [
    ['Figma', CV_SKILL_LIMIT],
    ['Wrote Playwright tests for a payments app.', 'CV statement only.'],
  ]);
  await cv(id('Noura Al Ketbi'), [['Led a small team.', 'CV statement only.']]);
  await asAyesha((ctx) =>
    intake.receiveCareersApplication(ctx, {
      jobId: backend,
      applyKey: '0190d4a2-0000-7000-8000-0000000155b1',
      applicantConsented: true,
      applicant: { displayName: 'Omar Haddad', email: 'omar.haddad@example.com', synthetic: true },
    }),
  );
  // Ravi's record is merged into Tariq's, and Ravi was the one hired: the hire follows the merge.
  await asAyesha((ctx) =>
    candidates.mergePeople(ctx, id('Tariq Nasser'), id('Ravi Menon'), 'Synthetic: the same person.'),
  );
  // A hire's pack and a deletion request are other journeys' writes; only the rows matter here.
  await admin.$client.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    for (const hired of [id('Priya Nair'), id('Ravi Menon')])
      await tx`insert into decisions.hire (workspace_id, pack_id, candidate_id, job_id, recorded_by, recorded_at, note)
        values (${demo}, gen_random_uuid(), ${hired}, gen_random_uuid(), ${AYESHA}, ${NOW.toISOString()}, 'Synthetic.')`;
    await tx`update candidates.person set archived_at = ${NOW.toISOString()}, archived_by = ${AYESHA},
      archive_reason = 'Synthetic: put aside.' where id = ${id('Sara Khan')}`;
    await tx`insert into candidates.deletion_request (id, workspace_id, candidate_id, requested_at)
      values (gen_random_uuid(), ${demo}, ${id('Zaid Karim')}, ${NOW.toISOString()})`;
  });
}, 240_000);

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Who can be added to a job from your candidates', () => {
  // SAFETY: mutation check: `archived: false` in listConsiderable -> this failed
  // SAFETY: mutation check: removed the deletion-request filter in listConsiderable -> this failed
  // SAFETY: mutation check: passed an empty hiredIds -> this failed
  // SAFETY: mutation check: removed the withdrawn rule -> this failed
  // SAFETY: mutation check: removed the isSkillMention guard (no parsed skills would be left out) -> this failed
  it('lists everyone eligible and counts everyone left out under one reason', async () => {
    const { eligible, leftOut } = await list();
    expect(names(eligible)).toEqual([
      'Fatima Al Hammadi',
      'Imran Qureshi',
      'Lukas Schmidt',
      'Noura Al Ketbi',
      'Omar Haddad',
    ]);
    expect(Object.fromEntries(Object.entries(leftOut).map(([reason, people]) => [reason, names(people)]))).toEqual({
      already_on_job: ['Hala Saleh'],
      // Tariq is the surviving record of the person hired as Ravi.
      hired: ['Priya Nair', 'Tariq Nasser'],
      withdrawn: ['Mariam Haddad'],
      archived: ['Sara Khan'],
      no_related_skills: ['Youssef Aziz'],
    });
    const of = (name: string) => eligible.find((p) => p.displayName === name);
    expect(of('Imran Qureshi')).toMatchObject({
      hidden: true,
      notAdvanced: true,
      latestOutcome: { jobId: backend, outcome: 'not_advanced' },
    });
    expect(of('Lukas Schmidt')).toMatchObject({ hidden: true, inInterviewElsewhere: true });
    // "Careers page" set by hand is not consent; the apply form's is.
    expect(of('Noura Al Ketbi')).toMatchObject({ arrived: 'uploaded_by_team', hidden: false });
    expect(of('Omar Haddad')).toMatchObject({ arrived: 'applied_directly', hidden: false });
  });

  it('leaves nobody out for skills with no approved guide to take a term from', async () => {
    const { leftOut } = await list(AYESHA, backend);
    expect(leftOut.no_related_skills).toEqual([]);
  });

  it.each([
    ['Hana Owner, hiring owner', HANA],
    ['Noor Panel, interviewer', NOOR],
  ])('refuses %s of that job, naming nobody', async (_who, userId) => {
    const refused = await list(userId).then(
      () => null,
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(ForbiddenError);
    expect(String(refused)).not.toMatch(/Qureshi|Ketbi|Schmidt/);
  });

  // The session is scoped to one workspace and asks for the other by id: only row-level security stands between them.
  // SAFETY: mutation check: disabled row level security on candidates.person -> this failed
  it("returns nobody of another workspace with the repository's workspace filter satisfied", async () => {
    expect(await as(AYESHA, other, (ctx) => candidates.listConsiderable(ctx))).toHaveLength(1);
    expect(await asAyesha((ctx) => candidates.listConsiderable({ ...ctx, workspaceId: other }))).toEqual([]);
  });
});
