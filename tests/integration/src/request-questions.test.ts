import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { handleIn } from '@credalent/db/consumer';
import {
  questionSchema,
  type EvidenceContract,
  type EvidencePortal,
  type PortalAnswer,
  type QuestionAnswer,
  type RecordEvidenceInput,
  type RequestQuestion,
} from '@credalent/evidence';
import {
  createEvidence,
  createEvidencePortal,
  createRequestAnsweredHandler,
  personErasure,
  personFileIds,
} from '@credalent/evidence/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces, workspaceActiveAsSystem } from '@credalent/workspaces/composition';
import { sql, type SQL } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { seedJobRow } from './jobRow.ts';

// AIV-P2-163 layer (b), against real PostgreSQL as aivera_app: the recruiter's own questions, a work sample and item
// wording on an evidence request draft; the candidate answering them on the upload portal; and the answers never
// becoming evidence. The portal's file check is stubbed to a set of clean ids (the files module's own tests cover
// scanning); the job and rubric reads are stubbed. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-00000000a1e1'; // Ayesha Perera, the workspace's creator: an admin
const HASSAN = '0190d4a2-0000-7000-8000-00000000a1e2'; // Hassan Barakat, the job's hiring owner
const RAMI = '0190d4a2-0000-7000-8000-00000000a1e3'; // Rami Panel, an interviewer on the job
const SARA = '0190d4a2-0000-7000-8000-00000000c001';
const NOW = new Date('2026-12-20T09:00:00.000Z');
const JOB = '0190d4a2-0000-7000-8000-000000000b01';
const LLM = '0190d4a2-0000-7000-8000-0000000c0e01';
const COST = '0190d4a2-0000-7000-8000-0000000c0e02';
const OFF_GUIDE = '0190d4a2-0000-7000-8000-0000000c0e09';
const ITEM_FILE = '0190d4a2-0000-7000-8000-0000000f0001';
const QUESTION_FILE = '0190d4a2-0000-7000-8000-0000000f0002';
const DIALECTS = 'Which Gulf Arabic dialects have you evaluated?';
const JANUARY = 'Can you start in January?';
const TASK = 'Design an eval for a merchant assistant';
const ANSWER = 'Gulf and Levantine, on support transcripts.';
const WORDING = 'A link to the dashboard export behind the cost cut.';

// Sara's claim is on cost, and nothing is on file for LLM evaluation: as a must-have it is asked beside her claim
// (AIV-P1-564). The scenarios about questions, work samples and deletion keep it desirable, so her request holds the one
// item they answer; the form scenario below makes it mandatory and reads both.
let llmType: 'mandatory' | 'desirable' = 'desirable';
let pg: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let evidence: EvidenceContract;
let portal: EvidencePortal;
let w1: string;
let w2: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${pg.getHost()}:${pg.getPort()}/${pg.getDatabase()}`;
const as = <T>(workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>, userId = AYESHA) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const rows = <T extends Record<string, unknown>>(workspaceId: string, query: SQL) =>
  withWorkspace(app, workspaceId, (tx) => tx.execute<T>(query));
const auditOf = async (workspaceId: string, requestId: string) =>
  (
    await rows<{ action: string; before: unknown; after: unknown }>(
      workspaceId,
      sql`select action, before, after from audit.entry where subject_id = ${requestId} order by seq`,
    )
  ).map((r) => ({ ...r }));

const claim = (excerpt: string, competencyId: string): RecordEvidenceInput => ({
  candidateId: SARA,
  source: { kind: 'cv', label: 'CV', url: null, blobFileId: null, capturedAt: NOW, checkedAt: null, checkMethod: null },
  items: [
    {
      excerpt,
      excerptSpan: 'page 1',
      provenance: 'claim',
      strength: 'supporting',
      limit: 'Synthetic limit statement.',
      competencies: [{ jobId: JOB, competencyId, level: 3 }],
    },
  ],
  synthetic: true,
});

/** A question as the editor's form sends it. */
const question = (over: Record<string, unknown>): RequestQuestion =>
  questionSchema.parse({
    id: crypto.randomUUID(),
    type: 'short_text',
    label: DIALECTS,
    help: '',
    required: false,
    options: [],
    competencyId: '',
    task: '',
    minutes: '',
    aiPolicy: '',
    ...over,
  });

const formQuestions = () => [
  question({ label: DIALECTS, required: true }),
  question({ type: 'yes_no', label: JANUARY }),
  question({
    type: 'work_sample',
    label: TASK,
    competencyId: LLM,
    task: 'Write the first ten cases and how you would score them.',
    minutes: '30',
    aiPolicy: 'allowed_with_disclosure',
    required: true,
  }),
  question({ type: 'file', label: 'Your eval report, if you have one' }),
];

const answer = (questionId: string, over: Partial<QuestionAnswer>): QuestionAnswer => ({
  questionId,
  text: null,
  number: null,
  yes: null,
  choices: null,
  fileId: null,
  link: null,
  declined: false,
  aiUse: null,
  ...over,
});
const itemAnswer = (competencyId: string, over: Partial<PortalAnswer>): PortalAnswer => ({
  competencyId,
  link: null,
  fileId: null,
  interview: false,
  note: null,
  ...over,
});

/** Sara's open draft in `workspaceId`, with any earlier request closed. */
async function draft(workspaceId: string) {
  const open = await as(workspaceId, (ctx) => evidence.getOpenRequest(ctx, SARA, JOB));
  if (open) await as(workspaceId, (ctx) => evidence.closeRequest(ctx, open.id));
  return as(workspaceId, (ctx) => evidence.createDraftRequest(ctx, { candidateId: SARA, jobId: JOB }));
}

async function send(workspaceId: string, requestId: string) {
  const { portalToken } = await as(workspaceId, (ctx) =>
    evidence.sendRequest(
      ctx,
      requestId,
      { message: 'Hi Sara.', reason: 'Synthetic: questions', followUp: false },
      async () => ({
        messageId: crypto.randomUUID(),
      }),
    ),
  );
  return portalToken;
}

beforeAll(async () => {
  pg = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(pg.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  const audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  const competencies = [
    { id: LLM, name: 'LLM evaluation', evidenceExpected: 'An eval someone can run.', weightPercent: 60 },
    { id: COST, name: 'Cost and reliability', evidenceExpected: 'A measured cost cut.', weightPercent: 40 },
  ];
  evidence = createEvidence(
    workspaces,
    audit,
    () => NOW,
    async (_ctx, candidateId, jobId) => (candidateId === SARA && jobId === JOB ? { jobId: JOB, clientId: null } : null),
    undefined,
    undefined,
    async () => ({
      id: '0190d4a2-0000-7000-8000-0000000a0001',
      competencies: competencies.map((c) => (c.id === LLM ? { ...c, type: llmType } : c)),
    }),
  );
  const clean = new Set([ITEM_FILE, QUESTION_FILE]);
  portal = createEvidencePortal({
    db: app,
    readPerson: async () => ({ displayName: 'Sara Al Qahtani', unnamed: false, emails: [], phones: [] }),
    readJobTitle: async () => 'Senior AI Engineer',
    readCompetencies: async () => competencies,
    cleanPortalFile: async (_tx, _workspaceId, _requestId, fileId) => clean.has(fileId),
    workspaceActive: workspaceActiveAsSystem,
    deletePortalFiles: async () => 0,
    audit,
    now: () => NOW,
  });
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
  await seedJobRow(admin, w1, JOB);
  w2 = await create('Gulf Talent Partners');
  for (const w of [w1, w2])
    await as(w, (ctx) => evidence.recordEvidence(ctx, claim('I cut cost per request by 40%.', COST)));
  await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
    values (${w1}, ${HASSAN}, 'hiring_owner', 'active'), (${w1}, ${RAMI}, 'interviewer', 'active')`);
  await admin.execute(sql`insert into workspaces.job_grant (id, workspace_id, user_id, job_id, granted_by)
    values (gen_random_uuid(), ${w1}, ${HASSAN}, ${JOB}, ${AYESHA}), (gen_random_uuid(), ${w1}, ${RAMI}, ${JOB}, ${AYESHA})`);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await pg?.stop();
});

describe('Feature: One evidence request form: the recruiter questions and the work sample (AIV-P2-163 layer b)', () => {
  it.each(['request_question', 'request_question_answer'])(
    '%s is owned by aivera_migrator with row-level security enabled and forced',
    async (table) => {
      const [row] = await admin.execute<{ owner: string; rls: boolean; forced: boolean }>(sql`
        select t.tableowner as owner, c.relrowsecurity as rls, c.relforcerowsecurity as forced
        from pg_tables t join pg_class c on c.oid = ${`evidence.${table}`}::regclass
        where t.schemaname = 'evidence' and t.tablename = ${table}`);
      expect(row).toEqual({ owner: 'aivera_migrator', rls: true, forced: true });
    },
  );

  // SAFETY: mutation check: dropped the audit write of saveRequestQuestions -> this test failed (no questionIds entry)
  // SAFETY: mutation check: dropped the audit write of saveRequestItemWording -> this test failed (no items entry)
  it('Scenario: The recruiter builds the form and nothing is sent until she confirms', async () => {
    llmType = 'mandatory';
    onTestFinished(() => void (llmType = 'desirable'));
    const request = await draft(w1);
    const questions = formQuestions();
    await as(w1, (ctx) => evidence.saveRequestQuestions(ctx, request.id, questions));
    await as(w1, (ctx) => evidence.saveRequestItemWording(ctx, request.id, COST, `  ${WORDING} `));
    expect(await as(w1, (ctx) => evidence.listRequestQuestions(ctx, request.id))).toEqual(questions);
    // The preview shows every item as Sara will see it: the reworded ask in the workspace's words, the work sample timed.
    const view = await as(w1, async (ctx) =>
      portal.previewOf(ctx.tx, (await evidence.getRequest(ctx, request.id)) ?? request),
    );
    expect(view.items).toEqual([
      expect.objectContaining({ competencyId: COST, claim: WORDING, ask: true }),
      expect.objectContaining({ competencyId: LLM, claim: 'An eval someone can run.', ask: true }),
    ]);
    expect(view.questions.map((q) => [q.label, q.minutes, q.competencyName])).toEqual([
      [DIALECTS, null, null],
      [JANUARY, null, null],
      [TASK, 30, 'LLM evaluation'],
      ['Your eval report, if you have one', null, null],
    ]);
    // A Draft, and nothing queued.
    expect((await as(w1, (ctx) => evidence.getRequest(ctx, request.id)))?.status).toBe('draft');
    expect(await rows(w1, sql`select 1 from evidence.outbox where payload->>'requestId' = ${request.id}`)).toHaveLength(
      0,
    );
    // Audited with ids and counts only: never a question's text or the wording.
    const entries = await auditOf(w1, request.id);
    expect(entries.slice(-2)).toEqual([
      {
        action: 'evidence_request.edited',
        before: { questions: 0 },
        after: { status: 'draft', questions: 4, questionIds: questions.map((q) => q.id).join(',') },
      },
      { action: 'evidence_request.edited', before: null, after: { status: 'draft', items: COST } },
    ]);
    expect(JSON.stringify(entries)).not.toMatch(/Gulf|January|merchant|dashboard/);
  });

  it('a question changed or moved on the draft keeps its id, and the list keeps its order', async () => {
    const request = await draft(w1);
    const [a, b] = formQuestions();
    await as(w1, (ctx) => evidence.saveRequestQuestions(ctx, request.id, [a, b]));
    await as(w1, (ctx) => evidence.saveRequestQuestions(ctx, request.id, [b, { ...a, label: 'Which dialects?' }]));
    expect((await as(w1, (ctx) => evidence.listRequestQuestions(ctx, request.id))).map((q) => [q.id, q.label])).toEqual(
      [
        [b?.id, JANUARY],
        [a?.id, 'Which dialects?'],
      ],
    );
  });

  // SAFETY: mutation check: removed the `not_on_rubric` throw from saveRequestQuestions -> the outside-the-guide case failed
  it.each([
    ['a 16th question', () => Array.from({ length: 16 }, () => question({})), 'questions'],
    [
      'a single-choice question with one option',
      () => [{ ...question({}), type: 'single_choice', options: ['Yes'] }],
      'questions',
    ],
    [
      'a work sample of 60 minutes',
      () => [
        {
          ...question({
            type: 'work_sample',
            label: TASK,
            competencyId: LLM,
            task: 'T',
            minutes: '30',
            aiPolicy: 'not_allowed',
          }),
          minutes: 60,
        },
      ],
      'questions',
    ],
    [
      'a work sample for a competency outside the guide',
      () => [
        question({
          type: 'work_sample',
          label: TASK,
          competencyId: OFF_GUIDE,
          task: 'T',
          minutes: '30',
          aiPolicy: 'not_allowed',
        }),
      ],
      'not_on_rubric',
    ],
  ])('Scenario Outline: %s is refused on the server and nothing is stored or audited', async (_, input, code) => {
    const request = await draft(w1);
    const before = (await auditOf(w1, request.id)).length;
    await expect(as(w1, (ctx) => evidence.saveRequestQuestions(ctx, request.id, input()))).rejects.toMatchObject({
      code,
    });
    expect(await as(w1, (ctx) => evidence.listRequestQuestions(ctx, request.id))).toEqual([]);
    expect(await auditOf(w1, request.id)).toHaveLength(before);
  });

  it('a sent request takes no new question or wording', async () => {
    const request = await draft(w1);
    await send(w1, request.id);
    await expect(
      as(w1, (ctx) => evidence.saveRequestQuestions(ctx, request.id, formQuestions())),
    ).rejects.toMatchObject({
      code: 'request_status',
    });
    await expect(
      as(w1, (ctx) => evidence.saveRequestItemWording(ctx, request.id, COST, WORDING)),
    ).rejects.toMatchObject({
      code: 'request_status',
    });
  });

  // SAFETY: mutation check: removed `await p.authorize(ctx, 'candidate.create')` from saveRequestQuestions -> this test failed (the interviewer added a question)
  it.each([
    ['Hassan Barakat, the job’s hiring owner', HASSAN],
    ['Rami Panel, an interviewer on the job', RAMI],
  ])(
    "Scenario Outline: Only the job's admins and recruiters: %s adding a question or rewording an item is refused, nothing stored or audited",
    async (_, userId) => {
      const request = await draft(w1);
      const before = (await auditOf(w1, request.id)).length;
      await expect(
        as(w1, (ctx) => evidence.saveRequestQuestions(ctx, request.id, formQuestions()), userId),
      ).rejects.toThrow('Forbidden');
      await expect(
        as(w1, (ctx) => evidence.saveRequestItemWording(ctx, request.id, COST, WORDING), userId),
      ).rejects.toThrow('Forbidden');
      expect(await as(w1, (ctx) => evidence.listRequestQuestions(ctx, request.id))).toEqual([]);
      expect((await as(w1, (ctx) => evidence.getRequest(ctx, request.id)))?.items[0]?.wording).toBeUndefined();
      expect(await auditOf(w1, request.id)).toHaveLength(before);
    },
  );

  describe('Sara answers through her link', () => {
    let requestId: string;
    let token: string;
    let questions: RequestQuestion[];

    beforeAll(async () => {
      const request = await draft(w1);
      requestId = request.id;
      questions = formQuestions();
      await as(w1, (ctx) => evidence.saveRequestQuestions(ctx, requestId, questions));
      token = await send(w1, requestId);
    });

    const [dialects, january, work, report] = [0, 1, 2, 3];
    const given = () => [
      answer(questions[dialects]?.id ?? '', { text: ANSWER }),
      answer(questions[january]?.id ?? '', { yes: true }),
      answer(questions[work]?.id ?? '', { declined: true }),
      answer(questions[report]?.id ?? '', { fileId: QUESTION_FILE }),
    ];
    const cost = [itemAnswer(COST, { fileId: ITEM_FILE })];

    it('she sees the questions after the items, with no account', async () => {
      const view = await portal.openPortal(token);
      expect(view?.questions.map((q) => q.label)).toEqual([
        DIALECTS,
        JANUARY,
        TASK,
        'Your eval report, if you have one',
      ]);
      expect(view?.questionAnswers).toEqual([]);
    });

    it('a required question left empty keeps the form from being sent, and nothing is saved', async () => {
      const without = given().filter((a) => a.questionId !== questions[dialects]?.id);
      expect(await portal.saveAnswers(token, cost, true, undefined, without)).toBe('incomplete');
      expect((await portal.openPortal(token))?.questionAnswers).toEqual([]);
    });

    it.each([
      ['an answer to a question not on her request', () => [answer(crypto.randomUUID(), { text: 'x' })]],
      [
        'a file that is not a clean upload of her link',
        () => [answer(questions[report]?.id ?? '', { fileId: crypto.randomUUID() })],
      ],
      ['"I cannot do this" on a text question', () => [answer(questions[dialects]?.id ?? '', { declined: true })]],
    ])('%s is refused as invalid', async (_, answers) => {
      expect(await portal.saveAnswers(token, cost, false, undefined, answers())).toBe('invalid');
    });

    it('she saves, then sends: the answers are kept and the request is answered', async () => {
      expect(await portal.saveAnswers(token, cost, false, undefined, given())).toBe('saved');
      expect((await portal.openPortal(token))?.questionAnswers).toHaveLength(4);
      expect(await portal.saveAnswers(token, cost, true, undefined, given())).toBe('sent');
      expect((await as(w1, (ctx) => evidence.getRequest(ctx, requestId)))?.status).toBe('answered');
    });

    // SAFETY: mutation check: made ingestAnswered also read each question answer's file as a submission -> this test failed (the question file became a source)
    it('Scenario: Questions, work samples and facts never score: the item file is read, no question answer becomes a source', async () => {
      const [envelope] = await rows<{ payload: { requestId: string; candidateId: string; jobId: string } }>(
        w1,
        sql`select payload from evidence.outbox where type = 'EvidenceRequestAnswered.v1' and payload->>'requestId' = ${requestId}`,
      );
      await withWorkspace(app, w1, (tx) =>
        handleIn(
          createRequestAnsweredHandler({ now: () => NOW }),
          tx,
          envelope?.payload ?? { requestId, candidateId: SARA, jobId: JOB },
          {
            workspaceId: w1,
          } as Envelope,
        ),
      );
      const sources = await rows<{ blob_file_id: string | null; kind: string }>(
        w1,
        sql`select s.blob_file_id, s.kind from evidence.source s
          join evidence.portal_submission p on p.workspace_id = s.workspace_id and p.source_id = s.id
          where p.request_id = ${requestId}`,
      );
      expect(sources.map((s) => s.blob_file_id)).toEqual([ITEM_FILE]);
      // No source, read or item anywhere holds the question's file or an answer's words.
      expect(await rows(w1, sql`select 1 from evidence.source where blob_file_id = ${QUESTION_FILE}`)).toHaveLength(0);
      expect(
        await rows(
          w1,
          sql`select 1 from evidence.document_read d join evidence.source s on s.id = d.source_id and s.workspace_id = d.workspace_id where s.blob_file_id = ${QUESTION_FILE}`,
        ),
      ).toHaveLength(0);
      expect(await rows(w1, sql`select 1 from evidence.item where excerpt = ${ANSWER}`)).toHaveLength(0);
    });

    // SAFETY: mutation check: returned the answers unstripped from getQuestionAnswers -> this test failed (the hiring owner got the file id)
    it('"You told us": the admin gets the way to the file; a hiring owner granted the job reads the text answers, never the file', async () => {
      const mine = await as(w1, (ctx) => evidence.getQuestionAnswers(ctx, SARA, JOB));
      expect(mine?.answered).toBe(true);
      expect(mine?.rows.map((r) => r.answer?.fileId ?? r.answer?.text ?? r.answer?.yes ?? r.answer?.declined)).toEqual([
        ANSWER,
        true,
        true,
        QUESTION_FILE,
      ]);
      const owner = await as(w1, (ctx) => evidence.getQuestionAnswers(ctx, SARA, JOB), HASSAN);
      expect(owner?.rows[dialects]?.answer?.text).toBe(ANSWER);
      expect(owner?.rows.every((r) => r.answer?.fileId === null && r.answer.link === null)).toBe(true);
    });

    // SAFETY: mutation check: returned the answers unstripped to an interviewer (`!opens && ctx.role !== 'interviewer'`
    // in getQuestionAnswers) -> this test failed (Rami Panel got the file id and the link)
    it('Scenario: An interviewer granted the job reads the text answers, never a file or link (AIV-P2-229)', async () => {
      // A link answer, as a link question stores one.
      const LINK = 'https://work.credalent.example/sara/eval-report';
      await admin.execute(sql`update evidence.request_question_answer set link = ${LINK}
        where request_id = ${requestId} and question_id = ${questions[report]?.id ?? ''}`);
      const mine = await as(w1, (ctx) => evidence.getQuestionAnswers(ctx, SARA, JOB));
      expect(mine?.rows[report]?.answer).toMatchObject({ fileId: QUESTION_FILE, link: LINK });

      const rami = await as(w1, (ctx) => evidence.getQuestionAnswers(ctx, SARA, JOB), RAMI);
      expect(rami?.rows.map((r) => r.answer?.text ?? r.answer?.yes ?? r.answer?.declined)).toEqual([
        ANSWER,
        true,
        true,
        false,
      ]);
      expect(rami?.rows.every((r) => r.answer?.fileId === null && r.answer.link === null)).toBe(true);
      // No file or link is anywhere in what the server returns to him.
      expect(JSON.stringify(rami)).not.toContain(QUESTION_FILE);
      expect(JSON.stringify(rami)).not.toContain(LINK);

      // Noor Panel, an interviewer not granted the job, gets none of her answers.
      const NOOR = '0190d4a2-0000-7000-8000-00000000a1e5';
      await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${w1}, ${NOOR}, 'interviewer', 'active')`);
      await expect(as(w1, (ctx) => evidence.getQuestionAnswers(ctx, SARA, JOB), NOOR)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
    });

    it('Scenario: Delete what I sent covers the question answers, audited with counts only', async () => {
      expect(await portal.deleteSubmission(token)).toBe('deleted');
      expect(
        await rows(w1, sql`select 1 from evidence.request_question_answer where request_id = ${requestId}`),
      ).toHaveLength(0);
      const [deleted] = (await auditOf(w1, requestId)).filter(
        (e) => e.action === 'evidence_request.submission_deleted',
      );
      expect(deleted?.after).toMatchObject({ questionAnswers: 4 });
      expect(JSON.stringify(await auditOf(w1, requestId))).not.toMatch(/Gulf|Levantine|January|merchant/);
    });
  });

  // SAFETY: mutation check: dropped request_question_tenant_isolation and request_question_answer_tenant_isolation (USING (true)) -> this test failed (W1 saw W2's rows)
  it('Scenario: Two-layer tenancy holds: with the repository filter removed, row-level security returns no row of another workspace', async () => {
    for (const w of [w1, w2]) {
      const request = await draft(w);
      const questions = formQuestions();
      await as(w, (ctx) => evidence.saveRequestQuestions(ctx, request.id, questions));
      const token = await send(w, request.id);
      await portal.saveAnswers(token, [itemAnswer(COST, { interview: true })], false, undefined, [
        answer(questions[0]?.id ?? '', { text: `${w} answer` }),
      ]);
    }
    for (const [mine, other] of [
      [w1, w2],
      [w2, w1],
    ] as const) {
      const questions = await rows<{ workspace_id: string }>(
        mine,
        sql`select workspace_id from evidence.request_question`,
      );
      const answers = await rows<{ workspace_id: string; text: string }>(
        mine,
        sql`select workspace_id, text from evidence.request_question_answer`,
      );
      expect(questions.length).toBeGreaterThan(0);
      expect(answers.length).toBeGreaterThan(0);
      expect([...questions, ...answers].every((r) => r.workspace_id === mine)).toBe(true);
      expect(answers.some((r) => r.text === `${other} answer`)).toBe(false);
    }
    // A row naming another workspace cannot be written either.
    await expect(
      rows(
        w1,
        sql`insert into evidence.request_question (workspace_id, request_id, id, position, type, label, required)
          select ${w2}, request_id, gen_random_uuid(), 9, 'short_text', 'x', false from evidence.request_question limit 1`,
      ),
    ).rejects.toThrow();
  });

  it('the database refuses what the schema refuses: a work sample of 60 minutes, and an answer that declines and gives text', async () => {
    const request = await draft(w1);
    await expect(
      rows(
        w1,
        sql`insert into evidence.request_question (workspace_id, request_id, id, position, type, label, required, competency_id, task, minutes, ai_policy)
          values (${w1}, ${request.id}, gen_random_uuid(), 0, 'work_sample', 'T', false, ${LLM}, 'Task', 60, 'not_allowed')`,
      ),
    ).rejects.toThrow();
    const [q] = formQuestions();
    await as(w1, (ctx) => evidence.saveRequestQuestions(ctx, request.id, [q]));
    await expect(
      rows(
        w1,
        sql`insert into evidence.request_question_answer (workspace_id, request_id, question_id, text, declined, updated_at)
          values (${w1}, ${request.id}, ${q?.id ?? ''}, 'x', true, now())`,
      ),
    ).rejects.toThrow();
  });
  // SAFETY: mutation check: dropped the question answers' query from personFileIds -> this test failed (the question file not listed)
  it("erasure lists the files she gave for the recruiter's questions, so they are deleted, and deletes the answers", async () => {
    const request = await draft(w2);
    const file = question({ type: 'file', label: 'Your eval report, if you have one' });
    await as(w2, (ctx) => evidence.saveRequestQuestions(ctx, request.id, [file]));
    const token = await send(w2, request.id);
    const asked = (await portal.openPortal(token))?.questions[0]?.id ?? '';
    expect(
      await portal.saveAnswers(
        token,
        (await portal.openPortal(token))?.items.map((i) => itemAnswer(i.competencyId, { interview: true })) ?? [],
        true,
        undefined,
        [answer(asked, { fileId: QUESTION_FILE })],
      ),
    ).toBe('sent');
    // The files participant deletes what this lists, before evidence's own rows go.
    expect(await withWorkspace(app, w2, (tx) => personFileIds(tx, w2, SARA))).toContain(QUESTION_FILE);
    await withWorkspace(app, w2, (tx) => personErasure.erase(tx, w2, SARA));
    expect(await rows(w2, sql`select 1 from evidence.request_question_answer`)).toHaveLength(0);
    expect(await withWorkspace(app, w2, (tx) => personFileIds(tx, w2, SARA))).toEqual([]);
  });
});
