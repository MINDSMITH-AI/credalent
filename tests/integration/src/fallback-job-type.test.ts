import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAiClient, fakeProvider, InvalidCitation } from '@credalent/ai';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { FALLBACK_JOB_TYPE, offeredJobTypes, roleLabel, type CatalogueVersion } from '@credalent/jobs';
import { createCatalogueReads, createCompetencyDrafting, createJobs } from '@credalent/jobs/composition';
import { type WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Feature: Draft a job outside the pilot job types (AIV-P1-691): migration 0053's fallback job type on real PostgreSQL,
// drafted through @credalent/ai with a recorded-style answer, approved by the hiring owner. Synthetic only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const AYESHA = '0190d4a2-0000-7000-8000-00000000a691'; // admin, who adds the job
const OWNER = '0190d4a2-0000-7000-8000-00000000b691'; // hiring owner
const NOW = new Date('2026-12-25T09:00:00.000Z');

const description =
  'Hotel Night Manager. You will run the hotel overnight. You handle guest complaints and safety incidents. ' +
  'You close the daily accounts and hand over to the morning team.';
const row = (name: string, weight: number, quote: string) => ({
  name,
  evidenceExpected: 'Handover or incident notes showing the work and its result',
  weight,
  level: 3,
  type: 'mandatory',
  citations: [{ sourceId: 'S1', quote }],
});
const answer = (quote: string) => ({
  competencies: [
    row('Overnight hotel operations', 60, 'You will run the hotel overnight.'),
    row('Incidents', 40, quote),
  ],
  refused: false,
  reason: null,
  leftOut: null,
  suggestions: [],
});
const drafting = (completion: unknown) =>
  createCompetencyDrafting(
    createAiClient({
      provider: fakeProvider({ completion: JSON.stringify(completion) }),
      budget: { spentToday: async () => ({ spent: 0, limit: 1_000_000 }), add: async () => undefined },
    }),
  );

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let catalogue: CatalogueVersion;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const draft = (completion: unknown) =>
  drafting(completion).draftCompetencies(
    '0190d4a2-0000-7000-8000-000000000691',
    { jobType: FALLBACK_JOB_TYPE, title: 'Hotel Night Manager', description },
    catalogue,
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  catalogue = await createCatalogueReads(app).getPublishedCatalogue();
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Feature: Draft a job outside the pilot job types', () => {
  it('the published catalogue offers the fallback, with one default and no family', () => {
    const fallback = offeredJobTypes(catalogue).find((t) => t.key === FALLBACK_JOB_TYPE);
    expect(fallback).toMatchObject({
      starterCompetencies: ['Delivering the work of the role'],
      defaults: [{ weightPercent: 100, levelNeeded: 3, type: 'mandatory' }],
      family: null,
    });
    expect(roleLabel(catalogue, FALLBACK_JOB_TYPE)).toBe('Other job');
  });

  it('Scenario: whatever is drafted cites the description, and the hiring owner approves the rubric', async () => {
    const audit = createAudit(app, () => NOW);
    const workspaces = createWorkspaces(app, audit);
    const jobs = createJobs(workspaces, audit, () => NOW);
    const { id } = await workspaces.createWorkspace({
      name: 'Meridian Talent',
      company: 'Meridian Talent',
      hiringFocus: '',
      synthetic: true,
      creatorUserId: AYESHA,
    });
    await withWorkspace(app, id, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${id}, ${OWNER}, 'hiring_owner', 'active')`,
      ),
    );
    const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
      workspaces.withWorkspace({ userId }, id, fn);

    const { competencies } = await drafting(
      answer('You handle guest complaints and safety incidents.'),
    ).draftCompetencies(id, { jobType: FALLBACK_JOB_TYPE, title: 'Hotel Night Manager', description }, catalogue);
    expect(competencies).toHaveLength(2);
    for (const c of competencies) {
      const [citation] = c.citations;
      expect(description.slice(citation?.start, citation?.end)).toBe(citation?.quote);
    }

    const job = await as(AYESHA, (ctx) =>
      jobs.createJob(ctx, {
        title: 'Hotel Night Manager',
        jobType: FALLBACK_JOB_TYPE,
        team: null,
        location: 'Dubai',
        hiringOwnerUserId: OWNER,
        description,
        synthetic: true,
      }),
    );
    await as(AYESHA, (ctx) => workspaces.grantJobAccess(ctx, { userId: OWNER, jobId: job.id }));
    const version = await as(AYESHA, (ctx) =>
      jobs.saveRubric(ctx, job.id, {
        successStatement: 'Runs a calm and safe night.',
        competencies: competencies.map(({ name, evidenceExpected, weightPercent, levelNeeded, type, origin }) => ({
          name,
          evidenceExpected,
          weightPercent,
          levelNeeded,
          type,
          origin,
        })),
      }),
    );
    await as(AYESHA, (ctx) => jobs.submitRubric(ctx, version.id));
    // The draft is nothing until it is approved, here by the job's hiring owner (ADR-014).
    expect((await as(AYESHA, (ctx) => jobs.listRubricVersions(ctx, job.id)))?.[0]?.status).toBe('awaiting_approval');
    await as(OWNER, (ctx) => jobs.approveRubric(ctx, version.id, 'Synthetic: approved.'));
    expect((await as(AYESHA, (ctx) => jobs.listRubricVersions(ctx, job.id)))?.[0]?.status).toBe('approved');
  });

  // AIV-P1-800: one quote the model cannot mend loses its item, not the draft; a draft that keeps none is refused.
  it('leaves out a competency citing a phrase the description does not say, and refuses a draft of nothing else', async () => {
    const invented = answer('Five years in a luxury hotel group.');
    expect((await draft(invented)).competencies.map((c) => c.name)).toEqual(['Overnight hotel operations']);
    await expect(draft({ ...invented, competencies: invented.competencies.slice(1) })).rejects.toBeInstanceOf(
      InvalidCitation,
    );
  });
});
