import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAiClient, fakeProvider, memoryTokenBudget, type AiClient, type TokenBudgetStore } from '@credalent/ai';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { RecordEvidenceInput } from '@credalent/evidence';
import { createEvidence } from '@credalent/evidence/composition';
import { ForbiddenError, type InWorkspace, type Role, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-157: an invitation drafted from a person's evidence, through the real AI client on a scripted model and real
// PostgreSQL as the non-owner aivera_app role: what is read, what leaves in the prompt, who may ask. What is chosen is
// modules/evidence invitationDraft.test.ts; the message is apps/web invite.test.ts. Synthetic cast only.
const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const AYESHA = '0190d4a2-0000-7000-8000-00000000f701'; // admin
const RECRUITER = '0190d4a2-0000-7000-8000-00000000f702';
const HANA = '0190d4a2-0000-7000-8000-00000000f703'; // hiring owner
const INA = '0190d4a2-0000-7000-8000-00000000f704'; // interviewer
const ALEX = '0190d4a2-0000-7000-8000-00000000f705'; // admin of another workspace
const HALA = '0190d4a2-0000-7000-8000-00000000f711';
const QA = '0190d4a2-0000-7000-8000-00000000f721';
const OTHER_JOB = '0190d4a2-0000-7000-8000-00000000f722';
const COMPETENCY = '0190d4a2-0000-7000-8000-00000000f731';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let meridian: string;
let demo: string;
let harnessId: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const steps =
  (userId: string, workspaceId = meridian): InWorkspace =>
  (work) =>
    workspaces.withWorkspace({ userId }, workspaceId, work);

/** Everything the model is sent, as one text. */
const prompts: string[] = [];
const model = (completion: object, budget: TokenBudgetStore = memoryTokenBudget()) => {
  const fake = fakeProvider({ completion: JSON.stringify(completion) });
  return createAiClient({
    budget,
    provider: {
      ...fake,
      languageModel: (deployment) => {
        const inner = fake.languageModel(deployment);
        if (typeof inner === 'string') throw new Error('expected a model');
        return new Proxy(inner, {
          get: (at, key, self) =>
            key === 'doGenerate'
              ? (options: { prompt: unknown }) => {
                  prompts.push(JSON.stringify(options.prompt));
                  return at.doGenerate(options as never);
                }
              : Reflect.get(at, key, self),
        });
      },
    },
  });
};
const evidenceWith = (ai: Pick<AiClient, 'generateStructured'>) =>
  createEvidence(workspaces, createAudit(app), undefined, undefined, {
    ai,
    readPerson: async () => ({
      displayName: 'Hala Saleh',
      unnamed: false,
      emails: ['hala.saleh@example.com'],
      phones: ['+971 50 555 0142'],
    }),
  });

const record = (excerpt: string, over: { kind?: 'cv' | 'document'; jobId?: string } = {}): RecordEvidenceInput => ({
  candidateId: HALA,
  source: {
    kind: over.kind ?? 'document',
    label: 'Test harness notes',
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
      provenance: over.kind === 'cv' ? 'claim' : 'submitted',
      strength: over.kind === 'cv' ? 'claim' : 'medium',
      limit: 'Internal: below the level the job needs.',
      competencies: [{ jobId: over.jobId ?? QA, competencyId: COMPETENCY, level: 3 }],
    },
  ],
  synthetic: true,
});
const answer = (phrase: string, quote = 'test harness') => ({
  works: [{ phrase, citations: [{ sourceId: 'S1', quote }] }],
});
const draft = (ai: Pick<AiClient, 'generateStructured'>, step = steps(AYESHA)) =>
  evidenceWith(ai).draftInvitation(step, { candidateId: HALA, jobId: QA });

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  workspaces = createWorkspaces(app, createAudit(app));
  const workspace = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  meridian = await workspace('Meridian Talent', AYESHA);
  demo = await workspace('Demo Hiring Co', ALEX);
  const members: [string, Role][] = [
    [RECRUITER, 'recruiter'],
    [HANA, 'hiring_owner'],
    [INA, 'interviewer'],
  ];
  for (const [userId, role] of members)
    await withWorkspace(app, meridian, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${meridian}, ${userId}, ${role}, 'active')`,
      ),
    );
  await steps(AYESHA)(async (ctx) => {
    const evidence = evidenceWith(model({}));
    const kept = await evidence.recordEvidence(
      ctx,
      record('The test harness Hala Saleh runs at checkout. Ask hala.saleh@example.com or +971 50 555 0142.'),
    );
    harnessId = kept.itemIds[0] ?? '';
    await evidence.recordEvidence(ctx, record('Led the payroll migration.', { kind: 'cv' }));
    await evidence.recordEvidence(ctx, record('Backup rota for another job.', { jobId: OTHER_JOB }));
  });
}, 180_000);

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Feature: Draft an invitation from cited work (AIV-P2-157)', () => {
  it('Scenario: A cited draft names the harness and cites its stored item', async () => {
    const { works, failed } = await draft(model(answer('the test harness')));
    expect(failed).toBe(false);
    expect(works.map((w) => [w.phrase, w.items.map((i) => i.id)])).toEqual([['the test harness', [harnessId]]]);
  });

  // SAFETY: mutation check: passed no identifiers to the call in draftWorks -> this test failed (her name was sent)
  it('sends no name, contact detail, claim, note, other job or score', async () => {
    prompts.length = 0;
    await draft(model(answer('the test harness')));
    const sent = prompts.join('\n');
    expect(sent).toContain('test harness');
    expect(sent).not.toMatch(/Hala|Saleh|example\.com|555|payroll|Backup rota|Internal:|below the level|notes/);
  });

  it.each([
    ['work not in her record, beside a real quote', answer('the payroll fraud model')],
    ['a quote her record does not hold', answer('the test harness', 'test harness for payroll')],
  ])('Scenario: An invented fact is rejected: %s', async (_, invented) => {
    expect(await draft(model(invented))).toEqual({ works: [], failed: true });
  });

  it('Scenario: budget used up: no draft, and the fixed message stands', async () => {
    const spent: TokenBudgetStore = memoryTokenBudget(0);
    expect(await draft(model(answer('the test harness'), spent))).toEqual({ works: [], failed: true });
  });

  // SAFETY: mutation check: removed the authorize call from draftInvitation -> this test failed
  it('drafts for a recruiter; refuses a hiring owner and an interviewer before anything is sent', async () => {
    expect((await draft(model(answer('the test harness')), steps(RECRUITER))).works).toHaveLength(1);
    prompts.length = 0;
    for (const userId of [HANA, INA])
      await expect(draft(model(answer('the test harness')), steps(userId))).rejects.toBeInstanceOf(ForbiddenError);
    expect(prompts).toEqual([]);
  });

  it("reads nothing of another workspace's person", async () => {
    prompts.length = 0;
    expect(await draft(model(answer('the test harness')), steps(ALEX, demo))).toEqual({ works: [], failed: false });
    expect(prompts).toEqual([]);
  });
});
