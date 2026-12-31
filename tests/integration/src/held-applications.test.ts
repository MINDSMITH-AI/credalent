import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { BudgetExceeded, createAiClient, fakeProvider } from '@credalent/ai';
import { createAssessment, createAssessmentHandlers } from '@credalent/assessment/composition';
import type { MockLanguageModelV4 } from 'ai/test';
import { UNNAMED_APPLICANT } from '@credalent/candidates';
import { createAudit } from '@credalent/audit/composition';
import {
  createCandidates,
  createContactRecorder,
  displayNamesInWorkspace,
  nameUnnamedPerson,
  readPersonAsSystem,
} from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db, type Envelope } from '@credalent/db';
import { createConsumer, limiter, type Delivery, type Handler } from '@credalent/db/consumer';
import { newEnvelope } from '@credalent/db/outbox';
import { createRelay } from '@credalent/db/relay';
import type { EvidenceContract } from '@credalent/evidence';
import {
  createApplicationReceivedHandler,
  createEvidence,
  createEvidenceMappingHandlers,
  createEvidenceRecords,
  createMatchEvidence,
  createFileReadHandlers,
  createReleasedReadsHandler,
  EVIDENCE_QUEUE,
  readEvidenceForJobAsSystem,
} from '@credalent/evidence/composition';
import {
  createCleanFileReader,
  createFiles,
  createStepsCleanFileReader,
  readFilePurposeAsSystem,
  type BlobStore,
} from '@credalent/files/composition';
import type { FilesContract } from '@credalent/files';
import { ApplicationReleasedV1, type IntakeContract, type ReceiveApplicationInput } from '@credalent/intake';
import {
  applicationRecords,
  createApplicationReads,
  createCandidateJobResolver,
  createIntake,
  readApplicationStageAsSystem,
  readApplicationSourceAsSystem,
  readPersonHeldAsSystem,
} from '@credalent/intake/composition';
import { RubricApprovedV1 } from '@credalent/jobs';
import { createJobs } from '@credalent/jobs/composition';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createAiTokenBudget, createWorkspaces } from '@credalent/workspaces/composition';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql, type SQL } from 'drizzle-orm';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { failUnmocked } from './unmocked.ts';

// AIV-P2-160 against real PostgreSQL (as aivera_app): an arrival's CV is read and nothing else until a person picks
// them, with no model call (AIV-P2-251). Document Intelligence is msw, the model a fake that counts its calls. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const recorded = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '..', 'fixtures', 'document-intelligence', 'maria-santos-hidden-text.json'),
    'utf8',
  ),
) as { analyzeResult: { content: string } };
// The recorded layout with a repository, a portfolio and a profile the CV links.
const layout = structuredClone(recorded);
layout.analyzeResult.content +=
  '\nNo experience with Cypress.\nmaria.santos@example.com | +971 50 000 0001\nhttps://github.com/fatima-credalent-example/cv-work\nhttps://fatima.credalent.example/case\nhttps://github.com/fatima-credalent-example\n';

const AYESHA = '0190d4a2-0000-7000-8000-00000000a1e1';
const NOW = new Date('2026-12-20T09:00:00.000Z');
const DI = 'https://docintel.credalent.example';
const STATEMENT = 'Built a document question-answering assistant for an insurance claims team';
const REPOSITORY = 'https://github.com/fatima-credalent-example/applied';
const PORTFOLIO = 'https://fatima.credalent.example/portfolio';
const competencies = [
  {
    id: '0190d4a2-0000-7000-8000-00000000c001',
    name: 'Test automation design',
    evidenceExpected: 'A test suite they built',
    weightPercent: 100,
    levelNeeded: 1,
    packKey: null,
    type: 'mandatory' as const,
  },
];

/** What the paid reader answers, what it was asked, and what happens once a parse has found its person held. */
let served = layout;
let analyzeCalls = 0;
let whileReading: (() => Promise<unknown>) | undefined;
const docintel = setupServer(
  http.post(`${DI}/documentintelligence/documentModels/prebuilt-layout:analyze`, async () => {
    analyzeCalls++;
    return new HttpResponse(null, {
      status: 202,
      headers: { 'operation-location': `${DI}/documentintelligence/analyzeResults/1` },
    });
  }),
  http.get(`${DI}/documentintelligence/analyzeResults/1`, () => HttpResponse.json(served)),
);

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let relayDb: Db;
let workspaces: WorkspacesContract;
let intake: IntakeContract;
let evidence: EvidenceContract;
let files: FilesContract;
let handlers: Handler<unknown>[];
/** As the worker registers them with evidence mapping off. */
let mappingOff: Handler<unknown>[];
let closeJob: (jobId: string) => Promise<void>;
let w1: string;
let w2: string;
let job: string;
let otherJob: string;
let approved = true;
const rubricId: string = randomUUID();
const approvedRubric = async () => (approved ? { id: rubricId, competencies } : null);
const mappingRequests = () =>
  count(sql`select count(*) as n from evidence.outbox where type = 'EvidenceMappingRequested.v1'`);
/** Model calls the mapping made, and how many more the daily budget allows. */
let mappingCalls = 0;
let budgetLeft = Infinity;
/** The model's CV parses, and whether today's budget has room for one. */
let parseCalls = 0;
/** The contact the model reads in a CV. */
let modelContact: { emails: string[]; phones: string[] } = { emails: [], phones: [] };
let parseBudgetSpent = false;
const parser = () =>
  fakeProvider({
    completion: JSON.stringify({
      contact: modelContact,
      workHistory: [],
      skills: [],
      statements: [{ text: STATEMENT, citations: [{ sourceId: 'S1', quote: STATEMENT }] }],
    }),
  });
const interviews: string[] = [];
const stored = new Map<string, { data: Buffer; contentType: string }>();
const blobs: BlobStore = {
  uploadUrl: async (path) => `https://blob.credalent.example/${path}`,
  readUrl: async (path) => `https://blob.credalent.example/${path}`,
  read: async (path) => {
    const blob = stored.get(path);
    return blob ? { size: blob.data.length, contentType: blob.contentType, data: blob.data } : null;
  },
  write: async (path, data, contentType) => void stored.set(path, { data, contentType }),
  delete: async (path) => void stored.delete(path),
};

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId: AYESHA }, workspaceId, fn);
const rows = async (query: SQL) => [...(await admin.execute<Record<string, string>>(query))];
const count = async (query: SQL) => Number((await rows(query))[0]?.['n']);
const requested = (type: string, candidateId: string) =>
  count(
    sql`select count(*) as n from evidence.outbox where type = ${type} and payload->>'candidateId' = ${candidateId}`,
  );
const reads = async (candidateId: string) => ({
  repository: await requested('RepositoryReadRequested.v1', candidateId),
  link: await requested('LinkReadRequested.v1', candidateId),
  profile: await requested('GitHubProfileExpandRequested.v1', candidateId),
});
const NONE = { repository: 0, link: 0, profile: 0 };
const kept = (candidateId: string) =>
  count(sql`select count(*) as n from evidence.kept_read where candidate_id = ${candidateId}`);
const cvItems = (candidateId: string) =>
  count(
    sql`select count(*) as n from evidence.item i join evidence.source s on s.id = i.source_id
          where s.candidate_id = ${candidateId} and s.kind = 'cv'`,
  );
const cvStatus = async (candidateId: string) =>
  (await rows(sql`select status from evidence.cv_parse where candidate_id = ${candidateId}`)).map((r) => r['status']);
const mustHave = (id: string, skill: string) => ({ id, name: `Delivery ${id}`, evidenceExpected: '', skills: [skill] });
/** Her three must-haves, one for each answer the CV's text gives. */
const mentionsOf = async (candidateId: string, workspaceId = w1) =>
  (
    await as(workspaceId, (ctx) =>
      evidence.listCvMentionsForJobs(
        { ...ctx, workspaceId: w1 },
        new Map([
          [
            job,
            {
              candidateIds: [candidateId],
              mustHaves: [
                mustHave('c1', 'retrieval evaluation'),
                mustHave('c2', 'Playwright'),
                mustHave('c3', 'Cypress'),
              ],
            },
          ],
        ]),
      ),
    )
  )
    .get(job)
    ?.get(candidateId);
const results = (candidateId: string) =>
  count(sql`select count(*) as n from assessment.result where candidate_id = ${candidateId}`);
const releaseAudits = (candidateId: string) =>
  rows(
    sql`select actor_id, occurred_at from audit.entry where action = 'application.released' and after->>'candidateId' = ${candidateId}`,
  );
const held = async (applicationId: string) =>
  (await rows(sql`select held, stage from intake.application where id = ${applicationId}`))[0];

/** Relays every outbox and returns what was sent. One queue carries every handler here. */
async function relay(): Promise<Envelope[]> {
  const sent: Envelope[] = [];
  await createRelay({
    db: relayDb,
    schemas: ['intake', 'evidence', 'files'],
    queueFor: () => EVIDENCE_QUEUE,
    send: async (_queue, envelope) => void sent.push(envelope),
    // A duplicate merge stamps its event with the real clock, so the relay reads whichever is later.
    now: () => new Date(Math.max(Date.now(), NOW.getTime())),
  })();
  const handled = new Set(handlers.map((h) => h.event.type));
  return sent.filter((e) => handled.has(e.type));
}

async function consume(envelopes: Envelope[]) {
  const consumer = createConsumer({ slots: limiter(3), db: app, queue: EVIDENCE_QUEUE, handlers, now: () => NOW });
  const settled: string[] = [];
  for (const body of envelopes)
    await consumer.handle({
      body,
      deliveryCount: 1,
      complete: async () => void settled.push('complete'),
      abandon: async () => void settled.push('abandon'),
      deadLetter: async (reason) => void settled.push(`deadLetter: ${reason}`),
    } satisfies Delivery);
  expect(settled.filter((s) => s !== 'complete')).toEqual([]);
}

async function drain(): Promise<Envelope[]> {
  const all: Envelope[] = [];
  for (let sent = await relay(); sent.length; sent = await relay()) {
    all.push(...sent);
    await consume(sent);
  }
  return all;
}

async function cv(bytes: string = randomUUID()): Promise<string> {
  const data = Buffer.from(`%PDF-1.7 ${bytes} synthetic`);
  const ticket = await as(w1, (ctx) =>
    files.requestUpload(ctx, { purpose: 'cv', fileName: 'cv.pdf', contentType: 'application/pdf', size: data.length }),
  );
  stored.set(`uploads-quarantine/w/${w1}/${ticket.fileId}`, { data, contentType: 'application/pdf' });
  await as(w1, (ctx) => files.markCleanWithoutScan(ctx, ticket.fileId));
  return ticket.fileId;
}

const person = (name: string) => ({
  displayName: name,
  identifiers: [{ type: 'email' as const, value: `${name.toLowerCase().replaceAll(' ', '.')}@example.com` }],
  synthetic: true,
});

/** A team upload or sheet import: a confirmed batch. */
const arrive = async (
  name: string,
  extra: Partial<ReceiveApplicationInput> = {},
  source: ReceiveApplicationInput['source'] = 'recruiter',
  jobId = job,
) => {
  const { applications } = await as(w1, (ctx) =>
    intake.receiveBatch(ctx, {
      jobId,
      rightToProcessConfirmed: true,
      wordingKey: 'import.rightToProcess.v1',
      arrivals: [{ person: person(name), source, ...extra }],
    }),
  );
  const [first] = applications;
  if (!first) throw new Error('The batch added nobody.');
  return first;
};

const assessFully = (...applicationIds: string[]) =>
  as(w1, (ctx) => intake.moveFromInbox(ctx, { applicationIds, to: 'assessing' }));

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  relayDb = createDb(urlFor('aivera_relay'), { max: 1 });
  const audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  const jobs = createJobs(workspaces, audit, () => NOW);
  intake = createIntake(
    workspaces,
    createCandidates(workspaces, () => NOW),
    jobs,
    displayNamesInWorkspace,
    audit,
    () => NOW,
    {
      holdForBooking: async () => undefined,
      createInterview: async (_ctx, input) => {
        interviews.push(input.applicationId);
        return { interviewId: randomUUID() };
      },
    },
  );
  evidence = createEvidence(
    workspaces,
    audit,
    () => NOW,
    createCandidateJobResolver(jobs),
    undefined,
    undefined,
    approvedRubric,
  );
  files = createFiles({ db: app, workspaces, audit, blobs, malwareScanning: false, now: () => NOW });
  const tokenBudget = createAiTokenBudget(app);
  const scheduler = { schedule: async () => '1', cancel: async () => undefined };
  handlers = [
    createApplicationReceivedHandler({
      personHeld: readPersonHeldAsSystem,
      readArrival: readApplicationSourceAsSystem,
      readPerson: readPersonAsSystem,
      readFilePurpose: readFilePurposeAsSystem,
      now: () => NOW,
    }) as Handler<unknown>,
    ...createFileReadHandlers({
      personHeld: readPersonHeldAsSystem,
      documentIntelligence: { endpoint: DI, token: async () => 'synthetic-entra-token', wait: async () => undefined },
      ai: createAiClient({
        provider: {
          ...parser(),
          languageModel: (d) => {
            const model = parser().languageModel(d) as MockLanguageModelV4;
            const generate = model.doGenerate.bind(model);
            return Object.assign(model, {
              doGenerate: (options: Parameters<typeof generate>[0]) => {
                parseCalls++;
                return generate(options);
              },
            });
          },
        },
        budget: {
          spentToday: async (...args) => (parseBudgetSpent ? { spent: 1, limit: 1 } : tokenBudget.spentToday(...args)),
          add: tokenBudget.add.bind(tokenBudget),
        },
      }),
      readCleanFile: createCleanFileReader(blobs),
      fetchCleanFile: createStepsCleanFileReader(blobs),
      recordContact: createContactRecorder(),
      readPerson: async (...args) => {
        await whileReading?.();
        return readPersonAsSystem(...args);
      },
      namePerson: nameUnnamedPerson,
      audit,
      scheduler,
      now: () => NOW,
    }),
    createReleasedReadsHandler({ now: () => NOW }) as Handler<unknown>,
    ...createEvidenceMappingHandlers({
      jobOpen: async () => true,
      applicationOf: readApplicationStageAsSystem,
      ai: {
        generateStructured: (async () => {
          if (budgetLeft-- <= 0) throw new BudgetExceeded('evidence.mapToCompetency', w1);
          mappingCalls++;
          return { links: [], changes: [] };
        }) as never,
      } as never,
      approvedRubric,
      applications: createApplicationReads(),
      readPerson: readPersonAsSystem,
      scheduler,
      now: () => NOW,
    }),
    ...createAssessmentHandlers({
      jobOpen: async () => true,
      audit,
      approvedRubric,
      evidenceForJob: readEvidenceForJobAsSystem,
      applications: createApplicationReads(),
      identifiersOf: async () => undefined as never,
      now: () => NOW,
      // As the worker routes them: evidence scores through its mapping while mapping is on.
    }).filter((h) => h.event.type !== 'EvidenceRecorded.v1'),
  ];
  const create = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'QA',
        synthetic: true,
        creatorUserId: AYESHA,
      })
    ).id;
  w1 = await create('Demo hiring team');
  w2 = await create('Gulf Talent Partners');
  const addJob = (title: string) =>
    as(
      w1,
      async (ctx) =>
        (await jobs.createJob(ctx, { title, jobType: 'ai_llm_engineering', description: title, synthetic: true })).id,
    );
  mappingOff = [
    createReleasedReadsHandler({ now: () => NOW }) as Handler<unknown>,
    ...createAssessmentHandlers({
      jobOpen: async () => true,
      audit,
      approvedRubric,
      evidenceForJob: readEvidenceForJobAsSystem,
      applications: createApplicationReads(),
      identifiersOf: async () => undefined as never,
      released: ApplicationReleasedV1,
      now: () => NOW,
    }),
  ];
  closeJob = async (jobId) => void (await admin.execute(sql`update jobs.job set stage = 'closed' where id = ${jobId}`));
  job = await addJob('QA Automation Engineer');
  otherJob = await addJob('Senior AI Engineer');
  docintel.listen({ onUnhandledFrame: failUnmocked(DI) });
});

afterAll(async () => {
  docintel.close();
  await app?.$client.end();
  await relayDb?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario Outline: Arrival reads the CV only', () => {
  // One person per route; a name's words are redacted from the CV, so none may be a word the statement uses.
  it.each([
    ['team upload', 'Fatima Al Hammadi'],
    ['sheet import', 'Sneha Kulkarni'],
    ['careers page', 'Priya Nair'],
  ])('%s: the CV is read; no repository, link or profile, no mapping and no result', async (route, name) => {
    const extra = { fileIds: [await cv()], links: [REPOSITORY, PORTFOLIO] };
    const calls = mappingCalls;
    const parses = parseCalls;
    const arrival =
      route === 'careers page'
        ? await as(w1, (ctx) =>
            intake.receiveCareersApplication(ctx, {
              jobId: job,
              applyKey: randomUUID(),
              applicantConsented: true,
              applicant: { displayName: name, email: 'priya.nair@example.com', synthetic: true },
              ...extra,
            }),
          )
        : await arrive(name, extra, route === 'sheet import' ? 'spreadsheet' : 'recruiter');
    await drain();
    const { personId, applicationId } = arrival;
    expect(await held(applicationId)).toMatchObject({ held: true });
    expect(parseCalls).toBe(parses);
    expect(await cvStatus(personId)).toEqual(['read']);
    expect(await cvItems(personId)).toBe(0);
    // Nothing recorded, so nothing for the search to embed.
    expect(await requested('EvidenceRecorded.v1', personId)).toBe(0);
    expect((await mentionsOf(personId))?.mustHaves.map((m) => m.mention)).toEqual([
      'mentioned',
      'not_mentioned',
      'cannot_tell',
    ]);
    expect(await reads(personId)).toEqual(NONE);
    // Two from the arrival, three from the CV.
    expect(await kept(personId)).toBe(5);
    // Nothing is pending but nothing: no read row exists for a kept one.
    expect(await as(w1, (ctx) => evidence.countPendingReads(ctx, job, [personId]))).toBe(0);
    expect(mappingCalls).toBe(calls);
    expect(await results(personId)).toBe(0);
  });
});

const recordOf = async (personId: string) => ({
  ...(await rows(sql`select display_name, emails, phones from candidates.person where id = ${personId}`))[0],
  notes: (await rows(sql`select reason from evidence.source_note where candidate_id = ${personId}`)).length,
});

describe('Scenario: What arrival must still give', () => {
  // SAFETY: mutation check: the arrival recorded the addresses in the CV -> this test failed
  it('no contact from the CV is recorded before the pick, whatever job or name it comes with; the model records it once', async () => {
    served = structuredClone(layout);
    const header = (name: string, email: string) =>
      layout.analyzeResult.content.replace('Maria Santos,', `${name}\n${email}\n+971 50 000 0002\nMaria Santos,`);
    try {
      served.analyzeResult.content = header('Lamia Haddad', 'lamia.cv@example.com');
      const lamia = await arrive('Lamia Haddad', { fileIds: [await cv()] });
      await drain();
      const typed = { emails: ['lamia.haddad@example.com'], phones: [] };
      expect(await recordOf(lamia.personId)).toMatchObject(typed);
      modelContact = { emails: ['lamia.cv@example.com'], phones: ['+971 50 000 0002'] };
      await assessFully(lamia.applicationId);
      await drain();
      expect(await recordOf(lamia.personId)).toMatchObject({
        emails: [...typed.emails, 'lamia.cv@example.com'],
        phones: ['+971500000002'],
      });

      // Named from an agency's header, then the same file for a second job.
      served.analyzeResult.content = header('Gulf Talent', 'info@gulftalent.example');
      const email = `unnamed.${randomUUID()}@example.com`;
      const unnamed = {
        person: {
          displayName: UNNAMED_APPLICANT,
          identifiers: [{ type: 'email' as const, value: email }],
          synthetic: true,
        },
      };
      const file = randomUUID();
      const { personId } = await arrive(UNNAMED_APPLICANT, { ...unnamed, fileIds: [await cv(file)] });
      await drain();
      const again = await arrive(UNNAMED_APPLICANT, { ...unnamed, fileIds: [await cv(file)] }, 'recruiter', otherJob);
      await drain();
      expect(again.personId).toBe(personId);
      expect(await cvStatus(personId)).toEqual(['read', 'read']);
      expect(await recordOf(personId)).toMatchObject({ display_name: 'Gulf Talent', emails: [email], phones: [] });
    } finally {
      served = layout;
      modelContact = { emails: [], phones: [] };
    }
  });

  it('name, notes and links are stored with no model call; the parse adds no second note', async () => {
    const parses = parseCalls;
    const { personId, applicationId } = await arrive(UNNAMED_APPLICANT, {
      person: {
        displayName: UNNAMED_APPLICANT,
        identifiers: [{ type: 'email', value: `unnamed.${randomUUID()}@example.com` }],
        synthetic: true,
      },
      fileIds: [await cv()],
    });
    await drain();
    const arrival = await recordOf(personId);
    expect(arrival).toMatchObject({
      display_name: 'Maria Santos',
      emails: [expect.stringMatching(/^unnamed\./)],
      phones: [],
    });
    expect(arrival.notes).toBeGreaterThan(0);
    expect(await kept(personId)).toBe(3);
    expect(parseCalls).toBe(parses);
    await assessFully(applicationId);
    await drain();
    expect(parseCalls).toBe(parses + 1);
    expect(await recordOf(personId)).toEqual(arrival);
  });

  // SAFETY: mutation check: dropped parseCv's end for a CV with no name -> this test failed (one model call)
  it('a CV with no name keeps the applicant unnamed and listed, and never reaches the model, picked or not', async () => {
    served = structuredClone(layout);
    served.analyzeResult.content = served.analyzeResult.content.replace('Maria Santos, ', 'x');
    const parses = parseCalls;
    try {
      const { personId, applicationId } = await arrive(UNNAMED_APPLICANT, {
        person: {
          displayName: UNNAMED_APPLICANT,
          identifiers: [{ type: 'email', value: `unnamed.${randomUUID()}@example.com` }],
          synthetic: true,
        },
        fileIds: [await cv()],
      });
      await drain();
      expect(await cvStatus(personId)).toEqual(['read']);
      expect(await recordOf(personId)).toMatchObject({ display_name: UNNAMED_APPLICANT });
      expect(await mentionsOf(personId)).toMatchObject({ fromCv: true });
      await assessFully(applicationId);
      await drain();
      expect(await cvStatus(personId)).toEqual(['needs_name']);
      expect(parseCalls).toBe(parses);

      // A person types the name, then "Re-assess": parsed and scored.
      await as(w1, (ctx) => nameUnnamedPerson(ctx.tx, w1, personId, 'Mona Farah'));
      await as(w1, (ctx) => evidence.reassess(ctx, personId, job));
      await drain();
      expect(await cvStatus(personId)).toEqual(['parsed']);
      expect(parseCalls).toBe(parses + 1);
      expect(await cvItems(personId)).toBe(1);
      expect(await results(personId)).toBeGreaterThan(0);
    } finally {
      served = layout;
    }
  });

  it('"Re-read CV and links" before they are picked: read again, still with no model call and no second note', async () => {
    const { personId } = await arrive('Lara Aziz', { fileIds: [await cv()] });
    await drain();
    const before = await recordOf(personId);
    const parses = parseCalls;
    // The synthetic file has no link table to read, so its links can be asked for again.
    expect(await as(w1, (ctx) => evidence.rereadCv(ctx, { candidateId: personId, jobId: job }))).not.toBeNull();
    await drain();
    expect(await cvStatus(personId)).toEqual(['read']);
    expect(await recordOf(personId)).toEqual(before);
    expect(parseCalls).toBe(parses);
  });

  // SAFETY: mutation check: disabled row level security on evidence.cv_parse -> this test failed (fromCv true)
  it("another workspace's session reads no CV text, the repository's workspace filter satisfied", async () => {
    const { personId } = await arrive('Hala Mansour', { fileIds: [await cv()] });
    await drain();
    expect(await mentionsOf(personId)).toMatchObject({ fromCv: true });
    expect(await mentionsOf(personId, w2)).toMatchObject({ fromCv: false });
  });
});

const isMapping = (e: Envelope) => e.type === 'EvidenceMappingRequested.v1';

describe('Scenario: The model reads the CV of whoever is picked, however they are picked', () => {
  it('the mapping waits for the parse, so nobody is scored without their CV', async () => {
    const { personId, applicationId } = await arrive('Reem Nasser', { fileIds: [await cv()] });
    await drain();
    const [parses, calls, read] = [parseCalls, mappingCalls, analyzeCalls];
    await assessFully(applicationId);
    await consume(await relay());
    const next = await relay();
    expect(next.filter(isMapping)).toHaveLength(1);
    await consume(next.filter(isMapping));
    // What a mapping without the CV would have scored.
    await consume(await relay());
    expect([mappingCalls, await results(personId)]).toEqual([calls, 0]);
    const [status] = await as(w1, (ctx) => evidence.listCvStatuses(ctx, job, [personId]));
    expect(status).toMatchObject({ mappingFailed: null, cv: { status: 'pending' } });
    await consume(next.filter((e) => !isMapping(e)));
    await drain();
    expect(await cvStatus(personId)).toEqual(['parsed']);
    // One parse, from the kept text: the file is not paid for again.
    expect([parseCalls, mappingCalls, analyzeCalls]).toEqual([parses + 1, calls + 1, read]);
    expect(await results(personId)).toBe(1);
  });

  it('a parse that outlasts the wait is a failure with "Try again", never a score without the CV', async () => {
    const { personId, applicationId } = await arrive('Nour Hamdan', { fileIds: [await cv()] });
    await drain();
    const calls = mappingCalls;
    await assessFully(applicationId);
    await consume(await relay());
    const next = await relay();
    const late = new Date(NOW.getTime() - 31 * 60_000).toISOString();
    await consume(next.filter(isMapping).map((e) => ({ ...e, occurredAt: late })));
    await consume(await relay());
    const statusOf = async () => (await as(w1, (ctx) => evidence.listCvStatuses(ctx, job, [personId])))[0];
    expect(await statusOf()).toMatchObject({ mappingFailed: 'failed' });
    expect([mappingCalls, await results(personId)]).toEqual([calls, 0]);
    // The parse ends after all: assessed, with no one asking again.
    await consume(next.filter((e) => !isMapping(e)));
    await drain();
    expect(await statusOf()).toMatchObject({ mappingFailed: null });
    expect(await results(personId)).toBe(1);
  });

  // SAFETY: mutation check: dropped the match run's give-up on a CV -> this test failed (mapped without the CV)
  it('a match run whose parse outlasts the wait fails that person, never scores them without the CV', async () => {
    const { personId } = await arrive('Rana Khoury', { fileIds: [await cv()] });
    await drain();
    // Other evidence, so there would be something to score.
    await as(w1, (ctx) =>
      evidence.recordEvidence(ctx, {
        candidateId: personId,
        source: {
          kind: 'repository',
          label: 'work',
          url: 'https://code.credalent.example/rana',
          blobFileId: null,
          capturedAt: NOW,
          checkedAt: null,
          checkMethod: null,
        },
        items: [
          {
            excerpt: 'A synthetic work sample.',
            excerptSpan: null,
            provenance: 'submitted',
            strength: 'medium',
            limit: 'Synthetic.',
          },
        ],
        synthetic: true,
      }),
    );
    await drain();
    const calls = mappingCalls;
    const match = createMatchEvidence(() => NOW);
    await as(w1, async (ctx) => {
      await match.release(ctx.tx, w1, personId);
      await match.requestMapping(ctx.tx, w1, { candidateId: personId, jobId: otherJob, runId: randomUUID() });
    });
    const late = new Date(NOW.getTime() - 31 * 60_000).toISOString();
    const asked = (await relay()).filter(isMapping);
    expect(asked).toHaveLength(1);
    await consume(asked.map((e) => ({ ...e, occurredAt: late })));
    expect(mappingCalls).toBe(calls);
    expect(
      await rows(
        sql`select payload->>'reason' as reason from evidence.outbox
              where type = 'EvidenceMappingFailed.v1' and payload->>'candidateId' = ${personId}`,
      ),
    ).toEqual([{ reason: 'failed' }]);
  });

  it('picked while a CV with no name is being read: a name is needed, never "could not be read"', async () => {
    served = structuredClone(layout);
    served.analyzeResult.content = served.analyzeResult.content.replace('Maria Santos, ', 'x');
    try {
      const fileId = await cv();
      await drain();
      const { personId, applicationId } = await arrive(UNNAMED_APPLICANT, {
        person: {
          displayName: UNNAMED_APPLICANT,
          identifiers: [{ type: 'email', value: `unnamed.${randomUUID()}@example.com` }],
          synthetic: true,
        },
        fileIds: [fileId],
      });
      whileReading = async () => {
        whileReading = undefined;
        await assessFully(applicationId);
        await consume(await relay());
      };
      await drain();
      expect(await cvStatus(personId)).toEqual(['needs_name']);
    } finally {
      served = layout;
    }
  });

  // SAFETY: mutation check: dropped `picked` from `finish` -> this test failed (left `read`)
  it('picked while the CV is being read: parsed in that delivery, once', async () => {
    const fileId = await cv();
    // Its scan result first: that event reads a waiting CV too, and would be a second copy of this read.
    await drain();
    const { personId, applicationId } = await arrive('Karim Fawzi', { fileIds: [fileId] });
    const parses = parseCalls;
    whileReading = async () => {
      whileReading = undefined;
      await assessFully(applicationId);
      // The release is handled before the read ends, so nothing would ask for this CV again.
      await consume(await relay());
    };
    // The arrival, then the read: parsed there, before the release's mapping could ask for it.
    await consume(await relay());
    await consume(await relay());
    expect(await cvStatus(personId)).toEqual(['parsed']);
    await drain();
    expect(await cvStatus(personId)).toEqual(['parsed']);
    expect(parseCalls).toBe(parses + 1);
    expect(await cvItems(personId)).toBe(1);
  });

  it('a match run on another job parses them once while they stay held', async () => {
    const { personId, applicationId } = await arrive('Dana Khalil', { fileIds: [await cv()] });
    await drain();
    const parses = parseCalls;
    const match = createMatchEvidence(() => NOW);
    await as(w1, (ctx) => match.release(ctx.tx, w1, personId));
    await as(w1, (ctx) => match.release(ctx.tx, w1, personId));
    // Their mentions stay on the row until the parse has run.
    expect(await cvStatus(personId)).toEqual(['pending']);
    expect(await mentionsOf(personId)).toMatchObject({ fromCv: true });
    await drain();
    expect(await held(applicationId)).toMatchObject({ held: true });
    expect(await cvStatus(personId)).toEqual(['parsed']);
    expect(parseCalls).toBe(parses + 1);
    expect(await kept(personId)).toBe(0);
  });

  it('with the budget used up at the parse they are not assessed, have no score, and "Try again" parses and scores', async () => {
    const { personId, applicationId } = await arrive('Samir Odeh', { fileIds: [await cv()] });
    await drain();
    const parses = parseCalls;
    parseBudgetSpent = true;
    await assessFully(applicationId);
    await consume(await relay());
    // The CV's parse first, as the mapping otherwise waits a minute for it.
    const next = (await relay()).toSorted((a, b) => a.type.localeCompare(b.type));
    await consume(next);
    parseBudgetSpent = false;
    const [status] = await as(w1, (ctx) => evidence.listCvStatuses(ctx, job, [personId]));
    expect(status).toMatchObject({ mappingFailed: 'budget', cv: { status: 'waiting' } });
    expect([parseCalls, await results(personId)]).toEqual([parses, 0]);
    await as(w1, (ctx) => evidence.retryMapping(ctx, personId, job));
    await drain();
    expect([parseCalls, await results(personId)]).toEqual([parses + 1, 1]);
    expect(await cvStatus(personId)).toEqual(['parsed']);
  });
});

describe('Scenario: Picking starts the work once', () => {
  it('the kept links are read, she is mapped and scored, audited once; a redelivery adds nothing', async () => {
    const { personId, applicationId } = await arrive('Sara Al Qahtani', { fileIds: [await cv()], links: [PORTFOLIO] });
    await drain();
    const parses = await requested('CvParseRequested.v1', personId);
    const calls = mappingCalls;
    const modelParses = parseCalls;
    expect((await assessFully(applicationId)).moved).toEqual([applicationId]);
    const sent = await drain();
    const release = sent.filter((e) => e.type === ApplicationReleasedV1.type);
    expect(release).toHaveLength(1);
    // The arrival's portfolio, the CV's repository, case study and profile.
    const read = await reads(personId);
    expect(read).toEqual({ repository: 1, link: 2, profile: 1 });
    expect(await kept(personId)).toBe(0);
    expect(mappingCalls).toBe(calls + 1);
    expect(await results(personId)).toBe(1);
    expect(await requested('CvParseRequested.v1', personId)).toBe(parses + 1);
    expect(parseCalls).toBe(modelParses + 1);
    expect(await cvItems(personId)).toBe(1);
    const audits = await releaseAudits(personId);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ actor_id: AYESHA });
    expect(audits[0]?.['occurred_at']).toBeTruthy();

    await consume(release);
    await as(w1, (ctx) => intake.release(ctx, [{ candidateId: personId, jobId: job }]));
    await assessFully(applicationId);
    await drain();
    expect(await reads(personId)).toEqual(read);
    expect(mappingCalls).toBe(calls + 1);
    expect(parseCalls).toBe(modelParses + 1);
    expect(await cvItems(personId)).toBe(1);
    expect(await releaseAudits(personId)).toHaveLength(1);
  });
});

describe('Scenario: A guide approved after CVs arrive', () => {
  it('40 held people: approving the guide starts no read, mapping or score', async () => {
    approved = false;
    const people: string[] = [];
    for (let i = 0; i < 40; i++)
      people.push((await arrive(`Held Person ${i}`, { links: [PORTFOLIO] }, 'recruiter', otherJob)).personId);
    await drain();
    approved = true;
    const calls = mappingCalls;
    const before = await mappingRequests();
    await consume([
      newEnvelope(RubricApprovedV1, {
        workspaceId: w1,
        payload: { jobId: otherJob, rubricVersionId: rubricId, supersededVersionId: null },
        occurredAt: NOW,
      }),
    ]);
    await drain();
    expect(await mappingRequests()).toBe(before);
    expect(mappingCalls).toBe(calls);
    for (const personId of people) {
      expect(await reads(personId)).toEqual(NONE);
      expect(await results(personId)).toBe(0);
    }
  });
});

describe('Scenario: People already assessed are unchanged', () => {
  it('an application from before the change is not held, keeps its result and is re-assessed on new evidence', async () => {
    const { personId, applicationId } = await as(w1, (ctx) =>
      intake.receiveApplication(ctx, { jobId: job, person: person('Omar Al Suwaidi'), source: 'recruiter' }),
    );
    expect(await held(applicationId)).toMatchObject({ held: false });
    // A row written without the column (every row that existed at the migration) reads as not held.
    expect(
      await rows(
        sql`select column_default from information_schema.columns
            where table_schema = 'intake' and table_name = 'application' and column_name = 'held'`,
      ),
    ).toEqual([{ column_default: 'false' }]);
    const assessment = createAssessment(
      workspaces,
      createAudit(app),
      createJobs(workspaces, createAudit(app), () => NOW),
      () => NOW,
    );
    await as(w1, (ctx) =>
      assessment.assessCandidate(ctx, {
        candidateId: personId,
        jobId: job,
        rubric: { versionId: rubricId, competencies },
        evidence: [],
      }),
    );
    const calls = mappingCalls;
    const resultIds = () => rows(sql`select id from assessment.result where candidate_id = ${personId} order by id`);
    const earlier = await resultIds();
    expect(earlier).toHaveLength(1);
    await as(w1, (ctx) =>
      evidence.recordEvidence(ctx, {
        candidateId: personId,
        source: {
          kind: 'repository',
          label: 'work',
          url: 'https://code.credalent.example/omar',
          blobFileId: null,
          capturedAt: NOW,
          checkedAt: null,
          checkMethod: null,
        },
        items: [
          {
            excerpt: 'A synthetic work sample.',
            excerptSpan: null,
            provenance: 'submitted',
            strength: 'medium',
            limit: 'Synthetic.',
            competencies: [{ jobId: job, competencyId: competencies[0]?.id ?? '', level: 3 }],
          },
        ],
        synthetic: true,
      }),
    );
    await drain();
    expect(mappingCalls).toBe(calls + 1);
    const after = await resultIds();
    expect(after.length).toBeGreaterThan(1);
    expect(after).toContainEqual(earlier[0]);
  });
});

describe('Scenario: People already assessed are unchanged by a duplicate merge', () => {
  it('merging an assessed record into a held one of the same job leaves the person released', async () => {
    const survivor = await arrive('Hana Saleh');
    const assessed = await as(w1, (ctx) =>
      intake.receiveApplication(ctx, { jobId: job, person: person('Hana S Duplicate'), source: 'recruiter' }),
    );
    await drain();
    await as(w1, (ctx) => applicationRecords.move(ctx.tx, w1, assessed.personId, survivor.personId));
    expect(await held(survivor.applicationId)).toMatchObject({ held: false });
  });
});

describe('Scenario: A held survivor with a portfolio link, merged with an assessed record', () => {
  it('a duplicate merge queues the kept link once; a removed record releases nobody; an undo holds again', async () => {
    const move = (from: string, to: string) =>
      as(w1, async (ctx) => {
        await createEvidenceRecords().move(ctx.tx, w1, from, to, randomUUID());
        return (await applicationRecords.move(ctx.tx, w1, from, to)).moved;
      });
    const unassessed = async (name: string) =>
      as(w1, (ctx) => intake.receiveApplication(ctx, { jobId: job, person: person(name), source: 'recruiter' }));

    const kept1 = await arrive('Lina Haddad', { links: [PORTFOLIO] });
    const removed = await unassessed('Lina H Removed');
    await as(w1, (ctx) => intake.moveFromInbox(ctx, { applicationIds: [removed.applicationId], to: 'in_pool' }));
    await admin.execute(sql`update intake.application set stage = 'withdrawn' where id = ${removed.applicationId}`);
    await drain();
    await move(removed.personId, kept1.personId);
    await drain();
    expect(await held(kept1.applicationId)).toMatchObject({ held: true });
    expect(await reads(kept1.personId)).toEqual(NONE);

    const assessed = await unassessed('Lina H Assessed');
    const moved = await move(assessed.personId, kept1.personId);
    await drain();
    expect(await held(kept1.applicationId)).toMatchObject({ held: false });
    expect(await reads(kept1.personId)).toEqual({ repository: 0, link: 1, profile: 0 });
    expect(await kept(kept1.personId)).toBe(0);

    await as(w1, (ctx) => applicationRecords.restore(ctx.tx, w1, assessed.personId, kept1.personId, moved));
    expect(await held(kept1.applicationId)).toMatchObject({ held: true });
  });
});

describe('Scenario: Release with evidence mapping off', () => {
  it('queues the kept link and scores, with no mapping call', async () => {
    const { personId, applicationId } = await arrive('Nadia Karim', { links: [PORTFOLIO] });
    await drain();
    const calls = mappingCalls;
    await assessFully(applicationId);
    const all = handlers;
    handlers = mappingOff;
    try {
      await drain();
    } finally {
      handlers = all;
    }
    expect(await reads(personId)).toEqual({ repository: 0, link: 1, profile: 0 });
    expect(await results(personId)).toBe(1);
    expect(mappingCalls).toBe(calls);
  });
});

describe('Scenario: "Assess fully" from the ranking moves and releases in one command', () => {
  // SAFETY: mutation check: dropped the move in intake's assessFully -> this test failed (the stage stayed `new`)
  it('moves the Inbox one, releases both, queues each once; a second confirm does nothing', async () => {
    const fresh = await arrive('Omar Haddad', { links: [PORTFOLIO] });
    const saved = await arrive('Huda Saleh', { fileIds: [await cv()] });
    await drain();
    await as(w1, (ctx) => intake.moveFromInbox(ctx, { applicationIds: [saved.applicationId], to: 'in_pool' }));
    const targets = [fresh, saved].map(({ personId }) => ({ candidateId: personId, jobId: job }));

    expect(await as(w1, (ctx) => intake.assessFully(ctx, targets))).toEqual({ released: 2 });
    expect(await held(fresh.applicationId)).toEqual({ held: false, stage: 'assessing' });
    expect(await held(saved.applicationId)).toEqual({ held: false, stage: 'in_pool' });
    await drain();
    for (const { personId } of [fresh, saved]) {
      expect(await releaseAudits(personId)).toHaveLength(1);
      expect(await results(personId)).toBe(1);
    }
    // One for the release; one more once the model has parsed the CV, which the first waited for.
    expect(await requested('EvidenceMappingRequested.v1', fresh.personId)).toBe(1);
    expect(await requested('EvidenceMappingRequested.v1', saved.personId)).toBe(2);
    expect(await reads(fresh.personId)).toEqual({ ...NONE, link: 1 });

    expect(await as(w1, (ctx) => intake.assessFully(ctx, targets))).toEqual({ released: 0 });
    await drain();
    expect(await releaseAudits(fresh.personId)).toHaveLength(1);
  });
});

describe('Scenario: A closed job starts nothing', () => {
  it('releasing someone held on a closed job is refused, and nothing is queued or audited', async () => {
    const { personId, applicationId } = await arrive('Yusuf Demir', { links: [PORTFOLIO] }, 'recruiter', otherJob);
    await drain();
    await closeJob(otherJob);
    await expect(
      as(w1, (ctx) => intake.release(ctx, [{ candidateId: personId, jobId: otherJob }])),
    ).rejects.toMatchObject({ name: 'JobClosedError' });
    await expect(assessFully(applicationId)).rejects.toMatchObject({ name: 'JobClosedError' });
    expect(await held(applicationId)).toEqual({ held: true, stage: 'new' });
    expect(await releaseAudits(personId)).toEqual([]);
    expect(await reads(personId)).toEqual(NONE);
  });
});

describe('Scenario: Interview and evidence request wait for the assessment', () => {
  it('choosing Mark Reyes or asking him for evidence is refused with nothing created or changed', async () => {
    const { personId, applicationId } = await arrive('Mark Reyes');
    await drain();
    await expect(
      as(w1, (ctx) =>
        intake.chooseForInterview(ctx, { jobId: job, applicationIds: [applicationId], reason: 'Round 1' }),
      ),
    ).rejects.toMatchObject({ code: 'not_assessed' });
    await expect(
      as(w1, (ctx) => evidence.createDraftRequest(ctx, { candidateId: personId, jobId: job })),
    ).rejects.toMatchObject({ code: 'not_assessed' });
    expect(interviews).not.toContain(applicationId);
    expect(await held(applicationId)).toEqual({ held: true, stage: 'new' });
    expect(await count(sql`select count(*) as n from evidence.request where candidate_id = ${personId}`)).toBe(0);
  });
});

describe('Scenario: The budget runs out', () => {
  it('3 of 5 released people are scored; 2 are not assessed, can be retried and have no score', async () => {
    const five: Awaited<ReturnType<typeof arrive>>[] = [];
    for (let i = 0; i < 5; i++) five.push(await arrive(`Budget Person ${i}`, { fileIds: [await cv()] }));
    await drain();
    budgetLeft = 3;
    await assessFully(...five.map((a) => a.applicationId));
    await drain();
    budgetLeft = Infinity;
    const statuses = await as(w1, (ctx) =>
      evidence.listCvStatuses(
        ctx,
        job,
        five.map((a) => a.personId),
      ),
    );
    const scored = [];
    for (const { personId } of five) scored.push(await results(personId));
    expect(scored.filter((n) => n === 1)).toHaveLength(3);
    const left = statuses.filter((s) => s.mappingFailed === 'budget').map((s) => s.candidateId);
    expect(left).toHaveLength(2);
    for (const candidateId of left) {
      expect(await results(candidateId)).toBe(0);
      await as(w1, (ctx) => evidence.retryMapping(ctx, candidateId, job));
    }
    await drain();
    for (const candidateId of left) expect(await results(candidateId)).toBe(1);
  });
});

describe('Scenario: Refused roles and other workspaces', () => {
  it('a hiring owner or interviewer cannot release; another workspace releases nothing', async () => {
    const { personId, applicationId } = await arrive('Anna Schmidt', { links: [PORTFOLIO] });
    await drain();
    for (const role of ['hiring_owner', 'interviewer'] as const)
      await expect(
        as(w1, (ctx) => intake.release({ ...ctx, role }, [{ candidateId: personId, jobId: job }])),
      ).rejects.toMatchObject({ name: 'ForbiddenError' });
    expect(await as(w2, (ctx) => intake.release(ctx, [{ candidateId: personId, jobId: job }]))).toEqual({
      released: 0,
    });
    // SAFETY: mutation check: disabled row level security on intake.application -> this test failed
    expect([
      ...(await withWorkspace(app, w2, (tx) =>
        tx.execute(sql`update intake.application set held = false returning id`),
      )),
    ]).toEqual([]);
    expect([...(await withWorkspace(app, w2, (tx) => tx.execute(sql`select 1 from evidence.kept_read`)))]).toEqual([]);
    expect(await held(applicationId)).toMatchObject({ held: true });
    expect(await releaseAudits(personId)).toEqual([]);
    expect(await kept(personId)).toBe(1);
  });
});
