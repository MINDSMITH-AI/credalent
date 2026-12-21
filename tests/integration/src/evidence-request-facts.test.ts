import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { handleIn } from '@credalent/db/consumer';
import { questionSchema, type EvidenceContract, type EvidencePortal, type QuestionAnswer } from '@credalent/evidence';
import { createEvidence, createEvidencePortal, createRequestAnsweredHandler } from '@credalent/evidence/composition';
import type { IntakeContract, PracticalFactsInput } from '@credalent/intake';
import { createCandidateJobResolver, createIntake, recordCandidateFactsAsSystem } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces, workspaceActiveAsSystem } from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-163 layer (c), against real PostgreSQL as aivera_app: the request form's "Practical facts" block, the
// candidate's answers written to her application's practical facts as hers, and the held-applicant rule (scope 8): a
// request of only questions and facts may go to someone held, one asking about the work may not. Wired as apps/web
// wires them, with the job's rubric read stubbed. Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-00000000f1e1'; // Ayesha Perera, the workspace's creator: an admin
const HASSAN = '0190d4a2-0000-7000-8000-00000000f1e2'; // Hassan Barakat, the job's hiring owner
const NOW = new Date('2026-12-21T09:00:00.000Z');
const LLM = '0190d4a2-0000-7000-8000-0000000f0e01';
const competencies = [
  { id: LLM, name: 'LLM evaluation', evidenceExpected: 'An eval someone can run.', weightPercent: 100 },
];

let pg: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let portal: EvidencePortal;
let w1: string;
let job: string;
let karim: { applicationId: string; personId: string };

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${pg.getHost()}:${pg.getPort()}/${pg.getDatabase()}`;
const as = <T>(fn: (ctx: WorkspaceContext) => Promise<T>, userId = AYESHA) =>
  workspaces.withWorkspace({ userId }, w1, fn);
const rows = <T extends Record<string, unknown>>(query: SQL) => withWorkspace(app, w1, (tx) => tx.execute<T>(query));
const auditOf = async (subjectId: string) =>
  (
    await rows<{ action: string; actor_type: string; before: unknown; after: unknown }>(
      sql`select action, actor_type, before, after from audit.entry where subject_id = ${subjectId} order by seq`,
    )
  ).map((r) => ({ ...r }));
const hold = (held: boolean) =>
  admin.execute(sql`update intake.application set held = ${held} where id = ${karim.applicationId}`);
const closeOpen = async () => {
  const open = await as((ctx) => evidence.getOpenRequest(ctx, karim.personId, job));
  if (open) await as((ctx) => evidence.closeRequest(ctx, open.id));
};
const sendIt = (requestId: string) =>
  as((ctx) =>
    evidence.sendRequest(
      ctx,
      requestId,
      { message: 'Hi Karim.', reason: 'Synthetic: practical facts', followUp: false },
      async () => ({ messageId: crypto.randomUUID() }),
    ),
  );
const NO_FACTS: PracticalFactsInput = {
  salary: null,
  negotiable: null,
  noticeDays: null,
  rightToWork: null,
  location: null,
  canWorkFromJobLocation: null,
  shifts: [],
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
    async () => ({ id: '0190d4a2-0000-7000-8000-0000000f0a01', competencies }),
  );
  portal = createEvidencePortal({
    db: app,
    readPerson: async () => ({ displayName: 'Karim Nasser', unnamed: false, emails: [], phones: [] }),
    readJobTitle: async () => 'Senior Product Manager, Payments',
    readCompetencies: async () => competencies,
    cleanPortalFile: async () => false,
    workspaceActive: workspaceActiveAsSystem,
    deletePortalFiles: async () => 0,
    audit,
    now: () => NOW,
  });
  w1 = (
    await workspaces.createWorkspace({
      name: 'Meridian Talent',
      company: 'Meridian Talent',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: AYESHA,
    })
  ).id;
  job = (
    await as((ctx) =>
      jobs.createJob(ctx, {
        title: 'Senior Product Manager, Payments',
        jobType: 'ai_llm_engineering',
        hiringOwnerUserId: null,
        description: 'Senior Product Manager, Payments, synthetic demo job.',
        synthetic: true,
      }),
    )
  ).id;
  karim = await as((ctx) =>
    intake.receiveApplication(ctx, {
      jobId: job,
      person: {
        displayName: 'Karim Nasser',
        identifiers: [{ type: 'email', value: 'karim.nasser@example.com' }],
        synthetic: true,
      },
      source: 'linkedin',
    }),
  );
  await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
    values (${w1}, ${HASSAN}, 'hiring_owner', 'active')`);
  await as((ctx) => workspaces.grantJobAccess(ctx, { userId: HASSAN, jobId: job }));
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await pg?.stop();
});

describe('Feature: Practical facts in the request form, and the held-applicant rule (AIV-P2-163 layer c)', () => {
  let requestId: string;
  let token: string;

  it('Scenario: A held person gets a form only when nothing in it scores', async () => {
    await hold(true);
    // Anything about the work waits for "Assess fully".
    for (const input of [{}, { competencyId: LLM }])
      await expect(
        as((ctx) => evidence.createDraftRequest(ctx, { candidateId: karim.personId, jobId: job, ...input })),
      ).rejects.toMatchObject({ code: 'not_assessed' });
    // Only questions and the practical facts: a draft with nothing about the work.
    const draft = await as((ctx) =>
      evidence.createDraftRequest(ctx, { candidateId: karim.personId, jobId: job, questionsOnly: true }),
    );
    expect(draft).toMatchObject({ status: 'draft', items: [], listedProfile: null });
    requestId = draft.id;
    // Asking nothing is not sent.
    await expect(sendIt(requestId)).rejects.toMatchObject({ code: 'nothing_to_request' });
    const startDate = questionSchema.parse({
      id: crypto.randomUUID(),
      type: 'yes_no',
      label: 'Can you start in January?',
      help: '',
      required: false,
      options: [],
      competencyId: '',
      task: '',
      minutes: '',
      aiPolicy: '',
    });
    await as((ctx) => evidence.saveRequestQuestions(ctx, requestId, [startDate]));
    await as((ctx) => evidence.saveRequestFacts(ctx, requestId, ['rightToWork', 'notice', 'notice']));
    ({ portalToken: token } = await sendIt(requestId));
    expect((await as((ctx) => evidence.getRequest(ctx, requestId)))?.status).toBe('sent');
    // Audited with the parts' names only, the created entry saying it asks nothing about the work.
    const entries = await auditOf(requestId);
    expect(entries.map((e) => [e.action, e.after])).toEqual([
      ['evidence_request.created', { candidateId: karim.personId, jobId: job, items: 0, questionsOnly: true }],
      ['evidence_request.edited', expect.objectContaining({ questions: 1 })],
      ['evidence_request.edited', { status: 'draft', facts: 'notice,rightToWork' }],
      ['evidence_request.sent', expect.objectContaining({ status: 'sent', channel: 'email' })],
    ]);
  });

  it('Scenario: the candidate answers the block: her answers become her practical facts, and nothing is assessed', async () => {
    const view = await portal.openPortal(token);
    expect(view).toMatchObject({ items: [], facts: ['notice', 'rightToWork'] });
    const [q] = view?.questions ?? [];
    const answers: QuestionAnswer[] = [
      {
        questionId: q?.id ?? '',
        text: null,
        number: null,
        yes: true,
        choices: null,
        fileId: null,
        link: null,
        declined: false,
        aiUse: null,
      },
    ];
    const outbox = await admin.execute(sql`select 1 from intake.outbox`);
    // As the app's portal writes them: the parts asked only, as hers, in the send's transaction.
    const result = await portal.saveAnswers(
      token,
      [],
      true,
      async (scope) => {
        await recordCandidateFactsAsSystem(
          scope.tx,
          scope.workspaceId,
          { personId: scope.request.candidateId, jobId: scope.request.jobId },
          { ...NO_FACTS, noticeDays: 30, rightToWork: 'yes' },
          audit,
          () => NOW,
        );
      },
      answers,
    );
    expect(result).toBe('sent');
    const stored = await as((ctx) => intake.getPracticalFacts(ctx, karim.applicationId));
    expect(stored).toMatchObject({ noticeDays: 30, rightToWork: 'yes', salary: null });
    expect(stored?.sources).toEqual({
      noticeDays: { source: 'candidate', by: karim.personId, at: NOW.toISOString() },
      rightToWork: { source: 'candidate', by: karim.personId, at: NOW.toISOString() },
    });
    const factsAudit = await auditOf(karim.applicationId);
    expect(factsAudit.map((e) => [e.action, e.actor_type, e.after])).toEqual([
      ['application.facts.updated', 'candidate', { jobId: job, source: 'candidate', fields: 'noticeDays,rightToWork' }],
    ]);
    expect(JSON.stringify(factsAudit)).not.toMatch(/\b30\b|"yes"/);
    // Its answered event maps nothing: a request with nothing about the work is never evidence and assesses no one.
    await withWorkspace(app, w1, (tx) =>
      handleIn(
        createRequestAnsweredHandler({ now: () => NOW }),
        tx,
        { requestId, candidateId: karim.personId, jobId: job },
        {
          workspaceId: w1,
        } as Envelope,
      ),
    );
    expect(
      await rows(
        sql`select 1 from evidence.outbox where type = 'EvidenceMappingRequested.v1' and payload->>'candidateId' = ${karim.personId}`,
      ),
    ).toHaveLength(0);
    expect(await admin.execute(sql`select 1 from intake.outbox`)).toHaveLength(outbox.length);
    // A later correction by the recruiter is the recruiter's.
    await as((ctx) =>
      intake.setPracticalFacts(ctx, karim.applicationId, { ...NO_FACTS, noticeDays: 45, rightToWork: 'yes' }),
    );
    const corrected = await as((ctx) => intake.getPracticalFacts(ctx, karim.applicationId));
    expect(corrected?.sources.noticeDays?.source).toBe('recruiter');
    expect(corrected?.sources.rightToWork?.source).toBe('candidate');
  });

  // SAFETY: mutation check: dropped `if (held && asksAboutWork(request))` in assertAsks -> this test failed (sent)
  it('a request asking about the work is refused at the send for someone held, and nothing is sent or audited', async () => {
    await closeOpen();
    await hold(false);
    const draft = await as((ctx) => evidence.createDraftRequest(ctx, { candidateId: karim.personId, jobId: job }));
    // Nothing on file: it asks for work on the rubric's competency.
    expect(draft.items).toEqual([expect.objectContaining({ competencyId: LLM, itemId: null })]);
    await hold(true);
    const before = (await auditOf(draft.id)).length;
    await expect(sendIt(draft.id)).rejects.toMatchObject({ code: 'not_assessed' });
    // Nor is a link made for it to send any way (AIV-P2-163 layer d2).
    await expect(as((ctx) => evidence.prepareLink(ctx, draft.id))).rejects.toMatchObject({ code: 'not_assessed' });
    expect((await as((ctx) => evidence.getRequest(ctx, draft.id)))?.status).toBe('draft');
    expect(await auditOf(draft.id)).toHaveLength(before);
    // Adding a competency ask to it is refused too.
    await expect(
      as((ctx) => evidence.createDraftRequest(ctx, { candidateId: karim.personId, jobId: job, competencyId: LLM })),
    ).rejects.toMatchObject({ code: 'not_assessed' });
  });

  // SAFETY: mutation check: removed the authorize of saveRequestFacts -> this test failed (Hassan's block saved)
  it("only the job's admins and recruiters set the block: a hiring owner is refused, and nothing is stored or audited", async () => {
    const open = await as((ctx) => evidence.getOpenRequest(ctx, karim.personId, job));
    const id = open?.id ?? '';
    const before = await auditOf(id);
    await expect(as((ctx) => evidence.saveRequestFacts(ctx, id, ['salary']), HASSAN)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(await auditOf(id)).toEqual(before);
    expect((await as((ctx) => evidence.getRequest(ctx, id)))?.factsAsked).toEqual([]);
  });

  // SAFETY: mutation check: dropped `if (!onJob) throw new EvidenceError('not_found')` in questionsOnlyDraft -> this test failed (a draft for an unknown id)
  it('a questions-only draft is only for someone on the job: an id not on it drafts and audits nothing', async () => {
    const stranger = '0190d4a2-0000-7000-8000-00000000ffff';
    await expect(
      as((ctx) => evidence.createDraftRequest(ctx, { candidateId: stranger, jobId: job, questionsOnly: true })),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(await rows(sql`select 1 from evidence.request where candidate_id = ${stranger}`)).toHaveLength(0);
    expect(await rows(sql`select 1 from audit.entry where after->>'candidateId' = ${stranger}`)).toHaveLength(0);
  });

  it('a part off the list is refused by the module and by the database', async () => {
    const open = await as((ctx) => evidence.getOpenRequest(ctx, karim.personId, job));
    await expect(as((ctx) => evidence.saveRequestFacts(ctx, open?.id ?? '', ['nationality']))).rejects.toMatchObject({
      code: 'fact_asks',
    });
    await expect(
      rows(sql`update evidence.request set facts_asked = array['nationality'] where id = ${open?.id ?? ''}`),
    ).rejects.toThrow();
  });

  // SAFETY: mutation check: restored `if (candidateOn?.held) throw not_assessed` in prepareLink -> this test failed (not_assessed); dropped assertAsks there -> it failed (a link for a request asking nothing)
  it("a held person's questions-only request goes by a copied link too, and a link is never made for one asking nothing", async () => {
    await closeOpen();
    await hold(true);
    const draft = await as((ctx) =>
      evidence.createDraftRequest(ctx, { candidateId: karim.personId, jobId: job, questionsOnly: true }),
    );
    await expect(as((ctx) => evidence.prepareLink(ctx, draft.id))).rejects.toMatchObject({
      code: 'nothing_to_request',
    });
    await as((ctx) => evidence.saveRequestFacts(ctx, draft.id, ['notice']));
    const { portalToken } = await as((ctx) => evidence.prepareLink(ctx, draft.id));
    await as((ctx) =>
      evidence.sendRequests(ctx, [
        {
          requestId: draft.id,
          message: 'Hi Karim.',
          reason: 'Synthetic: practical facts',
          followUp: false,
          channel: 'link',
          portalToken,
        },
      ]),
    );
    expect(await as((ctx) => evidence.getRequest(ctx, draft.id))).toMatchObject({
      status: 'sent',
      sentChannel: 'link',
    });
    expect(await portal.openPortal(portalToken)).toMatchObject({ items: [], facts: ['notice'] });
  });
});
