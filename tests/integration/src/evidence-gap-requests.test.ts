import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { EvidenceContract } from '@credalent/evidence';
import { createEvidence } from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import { createCandidateJobResolver, createIntake } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-119 and AIV-P1-564 against real PostgreSQL as aivera_app: the drafts of one confirmed preview, asking by skill
// once, and who may. Wired as apps/web wires them, with the approved rubric read stubbed. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-00000000f2e1'; // Ayesha Perera, the workspace's creator: an admin
const HASSAN = '0190d4a2-0000-7000-8000-00000000f2e2'; // Hassan Barakat, the job's hiring owner
const NOW = new Date('2026-12-21T09:00:00.000Z');
const LLM = '0190d4a2-0000-7000-8000-0000000f2001';
const RETRIEVAL = '0190d4a2-0000-7000-8000-0000000f2002';
const RAG = 'platform:retrieval_reranking';
const rubric = {
  id: '0190d4a2-0000-7000-8000-0000000f2a01',
  competencies: [
    { id: LLM, name: 'LLM systems in production', evidenceExpected: 'A system they ran.', weightPercent: 60 },
    { id: RETRIEVAL, name: 'Retrieval and evaluation', evidenceExpected: 'An eval set.', weightPercent: 40 },
  ],
  skills: [
    {
      source: 'platform',
      skillKey: 'retrieval_reranking',
      name: 'Retrieval and reranking',
      competencies: ['Retrieval and evaluation'],
      levelNeeded: 4,
      levels: [null, null, null, 'A retrieval and reranking pipeline', null],
    },
  ],
};

let pg: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let w1: string;
let w2: string;
let job: string;
let priya: string;
let omar: string;
let maria: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${pg.getHost()}:${pg.getPort()}/${pg.getDatabase()}`;
const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>, userId = AYESHA) =>
  workspaces.withWorkspace({ userId }, w1, fn);
const count = async (table: 'request' | 'request_item', workspaceId = w1) =>
  (
    await withWorkspace(app, workspaceId, (tx) =>
      tx.execute(sql`select 1 from ${sql.identifier('evidence')}.${sql.identifier(table)}`),
    )
  ).length;
const target = (candidateId: string, competencyIds = [LLM, RETRIEVAL], skillIds = [RAG]) => ({
  candidateId,
  competencyIds,
  skillIds,
});
const itemsOf = async (candidateId: string) =>
  (await as((ctx) => evidence.getOpenRequest(ctx, candidateId, job)))?.items ?? [];
const send = (requestId: string) =>
  as((ctx) =>
    evidence.sendRequest(
      ctx,
      requestId,
      { message: 'Hi.', reason: 'Synthetic: missing evidence', followUp: false },
      async () => ({ messageId: crypto.randomUUID() }),
    ),
  );
const closeOpen = async (candidateId: string) => {
  const open = await as((ctx) => evidence.getOpenRequest(ctx, candidateId, job));
  if (open) await as((ctx) => evidence.closeRequest(ctx, open.id));
};

beforeAll(async () => {
  pg = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(pg.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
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
    undefined,
    async () => rubric,
  );
  const create = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'AI',
        synthetic: true,
        creatorUserId: AYESHA,
      })
    ).id;
  w1 = await create('Meridian Talent');
  w2 = await create('Gulf Talent Partners');
  job = (
    await as((ctx) =>
      jobs.createJob(ctx, {
        title: 'Senior AI Engineer',
        jobType: 'ai_llm_engineering',
        hiringOwnerUserId: null,
        description: 'Senior AI Engineer, synthetic demo job.',
        synthetic: true,
      }),
    )
  ).id;
  const apply = async (displayName: string, email: string) =>
    (
      await as((ctx) =>
        intake.receiveApplication(ctx, {
          jobId: job,
          person: { displayName, identifiers: [{ type: 'email', value: email }], synthetic: true },
          source: 'linkedin',
        }),
      )
    ).personId;
  priya = await apply('Priya Nair', 'priya.nair@example.com');
  omar = await apply('Omar Al Suwaidi', 'omar.al.suwaidi@example.com');
  maria = await apply('Maria Santos', 'maria.santos@example.com');
  await as((ctx) =>
    evidence.recordEvidence(ctx, {
      candidateId: priya,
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
          excerpt: 'ran an LLM service for two teams',
          excerptSpan: 'page 1',
          provenance: 'claim',
          strength: 'claim',
          limit: 'CV statement only; nothing to inspect yet.',
          competencies: [{ jobId: job, competencyId: LLM, level: 4 }],
        },
      ],
      synthetic: true,
    }),
  );
  await as((ctx) => evidence.createDraftRequest(ctx, { candidateId: omar, jobId: job }));
  await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
    values (${w1}, ${HASSAN}, 'hiring_owner', 'active')`);
  await as((ctx) => workspaces.grantJobAccess(ctx, { userId: HASSAN, jobId: job }));
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await pg?.stop();
});

describe('Feature: Draft evidence requests for every unmet mandatory competency on a job', () => {
  it('Scenario: Hiring owners cannot draft, and nothing is stored', async () => {
    const before = await count('request');
    await expect(as((ctx) => evidence.createDraftRequests(ctx, job, [target(maria)]), HASSAN)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(await count('request')).toBe(before);
  });

  it('refuses a competency off the approved rubric and someone not on the job, storing nothing', async () => {
    const before = await count('request');
    const stranger = crypto.randomUUID();
    await expect(
      as((ctx) => evidence.createDraftRequests(ctx, job, [target(maria), target(stranger)])),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      as((ctx) => evidence.createDraftRequests(ctx, job, [target(maria, [crypto.randomUUID()], [])])),
    ).rejects.toMatchObject({ code: 'not_on_rubric' });
    expect(await count('request')).toBe(before);
  });

  it('Scenario: One confirm drafts a request each, skips who has one, and sends nothing', async () => {
    const result = await as((ctx) =>
      evidence.createDraftRequests(ctx, job, [target(priya), target(omar), target(maria)]),
    );
    expect(result).toEqual({ drafted: [priya, maria], skipped: [{ candidateId: omar, reason: 'open_request' }] });
    // Priya's claim is quoted for its competency; the one with nothing behind it has its line too, with the skill.
    expect((await itemsOf(priya)).map((i) => [i.competencyId, i.claim, i.skills?.map((s) => s.id)])).toEqual([
      [LLM, 'ran an LLM service for two teams', undefined],
      [RETRIEVAL, 'An eval set.', [RAG]],
    ]);
    // A competency with no evidence at all has a line.
    expect((await itemsOf(maria)).map((i) => i.competencyId)).toEqual([LLM, RETRIEVAL]);
    const open = await as((ctx) => evidence.getOpenRequest(ctx, maria, job));
    expect(open).toMatchObject({ status: 'draft', sentAt: null });
    const [entry] = await audit.listFor(w1, { type: 'evidence_request', id: open?.id ?? '' });
    expect(entry).toMatchObject({
      action: 'evidence_request.created',
      after: { candidateId: maria, jobId: job, items: 2, asks: 2, skills: 1 },
    });
    // A draft has asked nothing yet.
    expect(await as((ctx) => evidence.listSkillAsks(ctx, job, [maria]))).toEqual([]);
  });

  it('Scenario: No repeat asks: a skill sent once is listed with its date and never drafted again', async () => {
    const open = await as((ctx) => evidence.getOpenRequest(ctx, maria, job));
    await send(open?.id ?? '');
    expect(await as((ctx) => evidence.listSkillAsks(ctx, job, [maria]), HASSAN)).toEqual([
      { candidateId: maria, skillId: RAG, state: 'requested', at: NOW, assessed: false },
    ]);
    await closeOpen(maria);
    expect(await as((ctx) => evidence.createDraftRequests(ctx, job, [target(maria, [], [RAG])]))).toEqual({
      drafted: [],
      skipped: [{ candidateId: maria, reason: 'nothing_to_request' }],
    });
    await expect(
      as((ctx) => evidence.createDraftRequest(ctx, { candidateId: maria, jobId: job, skillId: RAG })),
    ).rejects.toMatchObject({ code: 'skill_asked' });
    await as((ctx) => evidence.createDraftRequests(ctx, job, [target(maria)]));
    expect((await itemsOf(maria)).flatMap((i) => i.skills ?? [])).toEqual([]);
  });

  it('asks for one skill alone, and adds it to a draft already open', async () => {
    await closeOpen(maria);
    await closeOpen(priya);
    const draft = await as((ctx) => evidence.createDraftRequest(ctx, { candidateId: priya, jobId: job, skillId: RAG }));
    expect(draft.items).toEqual([
      expect.objectContaining({ competencyId: RETRIEVAL, claim: '', skills: [expect.objectContaining({ id: RAG })] }),
    ]);
    const omarDraft = await as((ctx) =>
      evidence.createDraftRequest(ctx, { candidateId: omar, jobId: job, skillId: RAG }),
    );
    expect(omarDraft.items.flatMap((i) => i.skills?.map((s) => s.id) ?? [])).toEqual([RAG]);
    expect((await itemsOf(omar)).flatMap((i) => i.skills?.map((s) => s.id) ?? [])).toEqual([RAG]);
  });

  // The audit's finding (AIV-P1-564): an open claim used to hide every uncovered must-have.
  it('Scenario: One request asks about every unmet must-have, claim or no claim', async () => {
    await closeOpen(priya);
    const draft = await as((ctx) => evidence.createDraftRequest(ctx, { candidateId: priya, jobId: job }));
    expect(draft.items.map((i) => [i.competencyId, i.itemId === null])).toEqual([
      [LLM, false],
      [RETRIEVAL, true],
    ]);
  });

  it('Scenario: A hiring owner granted another job reads nothing of the asks', async () => {
    const other = await as((ctx) =>
      jobs.createJob(ctx, {
        title: 'Data Engineer',
        jobType: 'ai_llm_engineering',
        hiringOwnerUserId: null,
        description: 'Data Engineer, synthetic demo job.',
        synthetic: true,
      }),
    );
    const { personId } = await as((ctx) =>
      intake.receiveApplication(ctx, {
        jobId: other.id,
        person: {
          displayName: 'Daniel Novak',
          identifiers: [{ type: 'email', value: 'daniel.novak@example.com' }],
          synthetic: true,
        },
        source: 'linkedin',
      }),
    );
    await expect(as((ctx) => evidence.listSkillAsks(ctx, other.id, [personId]), HASSAN)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it.each([
    ['submitted', 'Huda Al Mansoori', false],
    ['declined', 'Daniel Novak', true],
  ] as const)('Scenario: an answered ask reads %s, from what was stored', async (state, name, interview) => {
    const { personId } = await as((ctx) =>
      intake.receiveApplication(ctx, {
        jobId: job,
        person: {
          displayName: name,
          identifiers: [{ type: 'email', value: `${state}@example.com` }],
          synthetic: true,
        },
        source: 'linkedin',
      }),
    );
    const draft = await as((ctx) =>
      evidence.createDraftRequest(ctx, { candidateId: personId, jobId: job, skillId: RAG }),
    );
    await send(draft.id);
    const answered = new Date('2026-12-22T09:00:00.000Z').toISOString();
    await withWorkspace(app, w1, async (tx) => {
      await tx.execute(sql`insert into evidence.request_answer
        (workspace_id, request_id, competency_id, note, interview, updated_at)
        values (${w1}, ${draft.id}, ${RETRIEVAL}, ${interview ? null : 'I built it.'}, ${interview}, ${answered})`);
      // Saved, not sent yet: still only requested.
    });
    expect(await as((ctx) => evidence.listSkillAsks(ctx, job, [personId]))).toMatchObject([{ state: 'requested' }]);
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update evidence.request set status = 'answered' where id = ${draft.id}`),
    );
    expect(await as((ctx) => evidence.listSkillAsks(ctx, job, [personId]))).toEqual([
      { candidateId: personId, skillId: RAG, state, at: new Date(answered), assessed: false },
    ]);
  });

  it('Scenario: Another workspace sees none of it, even with the repository filter removed', async () => {
    expect(await count('request_item')).toBeGreaterThan(0);
    expect(await count('request_item', w2)).toBe(0);
    expect(await count('request', w2)).toBe(0);
  });
});
