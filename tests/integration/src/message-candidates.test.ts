import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAssessment } from '@credalent/assessment/composition';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, uuidv7, withWorkspace, type Db } from '@credalent/db';
import { handleWith, plainSteps } from '@credalent/db/consumer';
import type { DecisionsContract } from '@credalent/decisions';
import { createDecisions } from '@credalent/decisions/composition';
import { createEvidence } from '@credalent/evidence/composition';
import type { IntakeContract } from '@credalent/intake';
import { createIntake, findApplication } from '@credalent/intake/composition';
import { createInterviews } from '@credalent/interviews/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { tomorrowMorning } from '@credalent/notifications';
import { createEmailHandler, emailsForCandidate } from '@credalent/notifications/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { recheckReads } from './recheckReads.ts';

// AIV-P2-073, AIV-P2-074: Message candidates against real PostgreSQL as the non-owner aivera_app role (ADR-004,
// ADR-005), through the web app's own send, preview and copy with the real modules behind them: decision emails go only
// to people with that recorded decision, a recruiter's message only to this job's applicants, never with a name or a
// score in the subject, once per person, each audited last; nothing is queued when a decision is recorded; a copied
// email queues nothing. Synthetic cast only (docs/00-product/personas.md).

// What apps/web's server code reads of the environment and the identity provider; the database and modules are real.
const web = vi.hoisted(() => ({ db: (): unknown => null, outbound: 'on' as 'on' | 'off' }));
vi.mock('../../../apps/web/src/server/env.ts', () => ({
  env: () => ({
    APP_ENV: 'local',
    OUTBOUND: web.outbound,
    AUTH_URL: 'https://credalent.example',
    NOTIFICATIONS_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  }),
}));
vi.mock('../../../apps/web/src/server/db.ts', () => ({ getDb: () => web.db(), getSideDb: () => web.db() }));
// The page refresh after recording, which needs a Next.js request.
vi.mock('../../../apps/web/node_modules/next/cache.js', () => ({ revalidatePath: () => undefined }));
vi.mock('../../../apps/web/src/server/auth.ts', () => ({
  // The web app's "Record decisions" runs as Ayesha, signed in, in her active workspace.
  getSessionUserId: async () => AYESHA,
  sessionProof: async () => null,
  getIdentity: () => ({
    getUser: async (id: string) =>
      id === AYESHA ? { id, displayName: 'Ayesha Perera', email: 'ayesha.perera@example.com' } : null,
  }),
}));

/** The web app's input to Message candidates (apps/web features/message-candidates/domain/message.ts). */
type MessageInput = {
  jobId: string;
  kind: 'advance' | 'not_advanced' | 'own';
  packId: string | null;
  applicationIds: string[];
  subject: string;
  text: string;
};
type One = MessageInput & { applicationId: string };
/** The web app's code under test, loaded by path in beforeAll: the app's own tsconfig checks those files. */
let sendIn: (
  ctx: WorkspaceContext,
  input: MessageInput & { sendId: string; when?: 'now' | 'tomorrow' },
) => Promise<number>;
let sendAllIn: (
  ctx: WorkspaceContext,
  input: {
    jobId: string;
    packId: string;
    sendId: string;
    when?: 'now';
    messages: (Omit<MessageInput, 'jobId' | 'packId'> & { kind: 'advance' | 'not_advanced' })[];
  },
) => Promise<number>;
let previewIn: (ctx: WorkspaceContext, input: One) => Promise<{ subject: string; text: string }>;
let copyIn: (ctx: WorkspaceContext, input: One) => Promise<{ subject: string; text: string }>;
let recordDecisions: (input: unknown) => Promise<unknown>;
const webFile = (path: string) => join(import.meta.dirname, '../../../apps/web/src/features', path);

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-00000000a7e5'; // admin of Meridian Talent
const HASSAN = '0190d4a2-0000-7000-8000-0000000a55a0'; // the job's hiring owner
const RAMI = '0190d4a2-0000-7000-8000-00000000fa21'; // interviewer, granted the job
const OMAR = '0190d4a2-0000-7000-8000-00000000a6e0'; // admin of another workspace
const NOW = new Date('2026-11-18T08:00:00.000Z');
const SUBJECT = 'An update on your application: Senior AI Engineer';
const now = () => NOW;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let decisions: DecisionsContract;
let intake: IntakeContract;
let w1: string;
let w2: string;
let jobId: string;
let otherJobId: string;
let packId: string;
/** Application ids on "Senior AI Engineer", by first name; Daniel applied to another job only. */
const apps: Record<string, string> = {};
const people: Record<string, string> = {};

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);

const message = (over: Partial<MessageInput> = {}): MessageInput => ({
  jobId,
  kind: 'advance',
  packId,
  applicationIds: [apps['Sara'], apps['Arjun'], apps['Huda']].map(String),
  subject: SUBJECT,
  text: 'Good news about your application for [Job]. The hiring team would like to meet you in [Round details].',
  ...over,
});
const send = (input: MessageInput, sendId = uuidv7(), userId = AYESHA, when: 'now' | 'tomorrow' = 'now') =>
  as(userId, w1, (ctx) => sendIn(ctx, { ...input, sendId, when }));

type Row = { template: string; candidate_id: string; job_id: string; caused_by: string };
const queued = () =>
  admin.execute<Row>(sql`select template, candidate_id, job_id, caused_by from notifications.message
    where template in ('decision-advance', 'decision-not-advanced', 'recruiter-message') order by created_at, id`);
const audits = (action: string) =>
  admin.execute<{ actor_id: string; subject_id: string; after: Record<string, string>; seq: string }>(
    sql`select actor_id, subject_id, after, seq from audit.entry where action = ${action} order by seq`,
  );
/** Everything a send could write: candidate emails, queued events and their audit entries. */
const written = async () =>
  (
    await admin.execute<Record<string, number>>(sql`select
      (select count(*)::int from notifications.message) as emails,
      (select count(*)::int from notifications.outbox) as events,
      (select count(*)::int from audit.entry where action like 'candidate.email%') as audits`)
  )[0];
const refuses = async (attempt: () => Promise<unknown>, error: string) => {
  const before = await written();
  await expect(attempt()).rejects.toMatchObject({ error });
  expect(await written()).toEqual(before);
};

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  web.db = () => app;
  ({ sendIn, sendAllIn, previewIn, copyIn } = await import(webFile('message-candidates/services/send.ts')));
  ({ recordDecisions } = await import(webFile('decision-pack/services/recordDecisions.ts')));
  const audit = createAudit(app, now);
  workspaces = createWorkspaces(app, audit);
  const jobs = createJobs(workspaces, audit, now);
  intake = createIntake(workspaces, createCandidates(workspaces, now), jobs, displayNamesInWorkspace, audit, now);
  const evidence = createEvidence(workspaces, audit, now);
  const assessment = createAssessment(workspaces, audit, jobs, now);
  decisions = createDecisions(workspaces, jobs, assessment, audit, now);
  const newWorkspace = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  w1 = await newWorkspace('Meridian Talent', AYESHA);
  w2 = await newWorkspace('Gulf Talent Partners', OMAR);
  await as(AYESHA, w1, async (ctx) => {
    await ctx.tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${HASSAN}, 'hiring_owner', 'active'), (${w1}, ${RAMI}, 'interviewer', 'active')`);
    const newJob = (title: string) =>
      jobs.createJob(ctx, {
        title,
        jobType: 'ai_llm_engineering',
        description: `${title}, synthetic.`,
        synthetic: true,
        hiringOwnerUserId: HASSAN,
      });
    ({ id: jobId } = await newJob('Senior AI Engineer'));
    ({ id: otherJobId } = await newJob('QA Automation Lead'));
    await workspaces.grantJobAccess(ctx, { userId: RAMI, jobId });
    const saved = await jobs.saveRubric(ctx, jobId, {
      successStatement: 'Ships reliable AI features.',
      competencies: [
        {
          name: 'LLM systems in production',
          evidenceExpected: 'A repository',
          weightPercent: 100,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        },
      ],
    });
    const sent = await jobs.submitRubric(ctx, saved.id);
    await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
    const rubric = await createApprovedRubricReads().approvedRubric(ctx.tx, w1, jobId);
    if (!rubric) throw new Error('No approved rubric');
    const cast = ['Sara Al Qahtani', 'Arjun Menon', 'Huda Al Mansoori', 'Maria Santos', 'Priya Nair'];
    for (const name of cast) {
      const first = name.split(' ')[0] ?? name;
      const { personId } = await intake.receiveApplication(ctx, {
        jobId,
        person: {
          displayName: name,
          identifiers: [{ type: 'email', value: `${first.toLowerCase()}@example.com` }],
          synthetic: true,
        },
        source: 'careers_page',
      });
      people[first] = personId;
      await assessment.assessCandidate(ctx, {
        candidateId: personId,
        jobId,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, personId, jobId),
      });
    }
    // Daniel Novak applied to another job only.
    const daniel = await intake.receiveApplication(ctx, {
      jobId: otherJobId,
      person: {
        displayName: 'Daniel Novak',
        identifiers: [{ type: 'email', value: 'daniel@example.com' }],
        synthetic: true,
      },
      source: 'careers_page',
    });
    people['Daniel'] = daniel.personId;
    for (const a of [
      ...(await intake.listApplicationsForJob(ctx, jobId)),
      ...(await intake.listApplicationsForJob(ctx, otherJobId)),
    ])
      apps[a.displayName?.split(' ')[0] ?? ''] = a.applicationId;
    // Sara's Round 1, held before the decisions: "Advance" names Round 2 (AIV-P1-287).
    const interviews = createInterviews(
      workspaces,
      jobs,
      createApprovedRubricReads().approvedRubric,
      findApplication,
      now,
    );
    const { interviewId } = await interviews.createInterview(ctx, {
      applicationId: String(apps['Sara']),
      round: 1,
      interviewerUserId: AYESHA,
      competencyIds: [rubric.competencies[0]?.id ?? ''],
    });
    await ctx.tx.execute(sql`update interviews.interview set status = 'completed' where id = ${interviewId}`);
    ({ packId } = await decisions.createPack(ctx, {
      reason: 'Shortlist for the hiring decision',
      jobId,
      name: 'Round 2 shortlist: Senior AI Engineer',
      members: cast.map((name) => ({ candidateId: String(people[name.split(' ')[0] ?? '']) })),
    }));
  });
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: The pack points to the drafts, nothing is sent', () => {
  // SAFETY: mutation check: queued a decision email per decision in the web app's recordDecisions -> this test failed
  it('recording the decisions in the web app queues no email to any candidate', async () => {
    const before = await written();
    const recorded = await recordDecisions({
      packId,
      decisions: [
        { candidateId: people['Sara'], decision: 'advance', reason: 'Strong evaluation work' },
        { candidateId: people['Arjun'], decision: 'advance', reason: 'Clear production record' },
        { candidateId: people['Huda'], decision: 'advance', reason: 'Arabic NLP depth' },
        { candidateId: people['Maria'], decision: 'do_not_advance', reason: 'No production evidence' },
        { candidateId: people['Priya'], decision: 'hold', reason: 'Waiting for the cost evidence' },
      ],
    });
    expect(recorded).toMatchObject({ ok: true });
    expect((await written())?.emails).toBe(before?.emails);
    expect(await queued()).toEqual([]);
  });
});

describe('Scenario Outline: Only people with that recorded decision', () => {
  // SAFETY: mutation check: dropped the recorded-decision check in recipientsOf -> Priya and Sara rows failed
  it.each([
    ['Daniel', 'no recorded decision (and no application on this job)'],
    ['Priya', 'the recorded decision "Hold"'],
    ['Sara', '"Advance to Round 2"'],
  ])('%s, with %s, is refused "Decision: not taken forward" and nothing is queued', async (name) => {
    await refuses(
      () =>
        send(
          message({
            kind: 'not_advanced',
            applicationIds: [String(apps['Maria']), String(apps[name])],
            text: 'Thank you for applying for [Job].',
          }),
        ),
      'recipients',
    );
  });
});

// AIV-P1-785 (F136): a hired person's stored decision is an advance, and they are never told of a next round.
describe('Scenario: Hire after two rounds: no prepared email says she is through', () => {
  // SAFETY: mutation check: dropped the isHired condition in recipientsOf -> this test failed (Huda's email was queued)
  it('refuses the advance email for someone hired, and queues nothing', async () => {
    await as(AYESHA, w1, (ctx) =>
      decisions.recordHire(ctx, { packId, candidateId: String(people['Huda']), reason: 'Offer accepted.' }),
    );
    await refuses(() => send(message({ applicationIds: [String(apps['Huda'])] })), 'recipients');
    // AIV-P1-786: the pack list counts the hire for My desk's pipeline, with no candidate id.
    const listed = await as(AYESHA, w1, (ctx) => decisions.listWorkspacePacks(ctx));
    expect(listed.find((p) => p.id === packId)).toMatchObject({ hired: 1 });
    expect(listed.filter((p) => p.hired)).toHaveLength(1);
    await admin.execute(sql`delete from decisions.hire`);
  });
});

describe('Scenario: Someone not on this job', () => {
  // SAFETY: mutation check: dropped the recipient-on-job check in recipientsOf -> this test failed
  it('refuses the whole own message when one person has no application on the job', async () => {
    await refuses(
      () =>
        send(
          message({
            kind: 'own',
            packId: null,
            applicationIds: [String(apps['Sara']), String(apps['Daniel'])],
            subject: 'Interview dates have moved: Senior AI Engineer',
            text: 'Dear [First name], the dates moved.',
          }),
        ),
      'recipients',
    );
  });
});

describe('Scenario: The decision and the next step only', () => {
  // SAFETY: mutation check: dropped the subject check in recipientsOf -> this test failed
  it.each(['Sara, you scored 75', 'News for [First name]'])(
    'refuses the subject "%s" and queues nothing',
    async (subject) => {
      await refuses(() => send(message({ subject })), 'subject');
    },
  );

  it('the preview is the person’s own email: the decision and the next step, filled for them, writing nothing', async () => {
    const before = await written();
    const preview = await as(AYESHA, w1, (ctx) =>
      previewIn(ctx, { ...message(), applicationId: String(apps['Sara']) }),
    );
    expect(preview.subject).toBe(SUBJECT);
    expect(preview.text).toContain('Dear Sara,');
    expect(preview.text).toContain('Good news about your application for Senior AI Engineer.');
    // The round "Advance" names, as the pack does: Round 1 was held before the decisions.
    expect(preview.text).toContain('YOU ARE THROUGH TO ROUND 2');
    expect(preview.text).toContain('would like to meet you in Round 2.');
    expect(preview.text).not.toMatch(/Arjun|Huda|Maria|score|Strong evaluation work/);
    expect(await written()).toEqual(before);
  });
});

describe('Scenario Outline: Only a recruiter or admin on the job sends', () => {
  // SAFETY: mutation check: removed authorize in recipientsOf -> "Hassan Barakat, the job’s hiring owner" failed (the
  // interviewer is also refused by the decisions module's pack.view, so that row alone could not catch it)
  it.each([
    ['Rami Panel, an interviewer on the job', RAMI],
    ['Hassan Barakat, the job’s hiring owner', HASSAN],
  ])('%s gets 403 and nothing is queued', async (_, userId) => {
    const before = await written();
    await expect(send(message(), uuidv7(), userId)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await written()).toEqual(before);
  });
});

describe('Scenario: Review and send the advance emails', () => {
  it('queues one email per person with only their details and their ids on the row, each audited', async () => {
    const sent = await send(message());
    expect(sent).toBe(3);
    const rows = await queued();
    expect(rows.map((r) => [r.template, r.candidate_id, r.job_id, r.caused_by])).toEqual(
      ['Sara', 'Arjun', 'Huda'].map((n) => ['decision-advance', people[n], jobId, packId]),
    );
    const entries = await audits('candidate.emailed');
    expect(entries.map((e) => [e.actor_id, e.subject_id, e.after['template'], e.after['jobId']])).toEqual(
      ['Sara', 'Arjun', 'Huda'].map((n) => [AYESHA, people[n], 'decision-advance', jobId]),
    );
    // That the audit writes come after every queued email: services/send.test.ts (apps/web), mutation-checked.
    expect(JSON.stringify(entries)).not.toMatch(/example\.com|Sara|Good news/);
  });

  it('each candidate’s timeline lists their email, and RLS hides it from another workspace with the filter removed', async () => {
    const mine = await as(AYESHA, w1, (ctx) => emailsForCandidate(ctx, String(people['Sara'])));
    expect(mine.map((e) => [e.template, e.jobId, e.status])).toEqual([['decision-advance', jobId, 'queued']]);
    // Another workspace's context, asking for w1's rows by w1's id: the tenant policy alone must hide them.
    const leaked = await withWorkspace(app, w2, (tx) =>
      tx.execute(sql`select id from notifications.message where candidate_id = ${people['Sara']}`),
    );
    expect([...leaked]).toEqual([]);
  });
});

describe('Scenario: Sending twice sends once', () => {
  it('two Sends of the same decision emails at once queue one per person', async () => {
    const results = await Promise.allSettled([
      send(message({ kind: 'not_advanced', applicationIds: [String(apps['Maria'])], text: 'Thank you.' })),
      send(message({ kind: 'not_advanced', applicationIds: [String(apps['Maria'])], text: 'Thank you.' })),
    ]);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    const maria = (await queued()).filter((r) => r.candidate_id === people['Maria']);
    expect(maria).toHaveLength(1);
    expect((await audits('candidate.emailed')).filter((e) => e.subject_id === people['Maria'])).toHaveLength(1);
    // And a later Send, from the page opened again, queues nothing more.
    expect(
      await send(message({ kind: 'not_advanced', applicationIds: [String(apps['Maria'])], text: 'Thank you.' })),
    ).toBe(0);
  });

  it('a recruiter’s own message repeated with its send id queues nothing more; greeting each by first name', async () => {
    const own = message({
      kind: 'own',
      packId: null,
      subject: 'Interview dates have moved: Senior AI Engineer',
      text: 'Round 2 interviews have moved to the week of 1 December.',
    });
    const sendId = uuidv7();
    expect(await send(own, sendId)).toBe(3);
    expect(await send(own, sendId)).toBe(0);
    const preview = await as(AYESHA, w1, (ctx) => previewIn(ctx, { ...own, applicationId: String(apps['Huda']) }));
    expect(preview.text).toContain('Dear Huda,');
    expect(preview.text).toContain('INTERVIEW DATES HAVE MOVED');
  });
});

const own = (names: string[]) =>
  message({
    kind: 'own',
    packId: null,
    applicationIds: names.map((n) => String(apps[n])),
    subject: 'A short update on Senior AI Engineer',
    text: 'A short update.',
  });

describe('Overlapping and crafted sends', () => {
  it('two overlapping own messages: the one the key refuses, run again, queues only the people left', async () => {
    const sendId = uuidv7();
    // The race forced: the first send has queued Sara and Arjun but not committed while the second, past its check of
    // who already has the message, waits on Arjun's row; the first commits and the key refuses the second.
    let second: Promise<unknown> = Promise.resolve();
    await as(AYESHA, w1, async (ctx) => {
      await sendIn(ctx, { ...own(['Sara', 'Arjun']), sendId });
      second = send(own(['Arjun', 'Huda']), sendId);
      second.catch(() => undefined);
      await expect
        .poll(
          async () =>
            (
              await admin.execute<{ n: number }>(
                sql`select count(*)::int as n from pg_stat_activity where wait_event_type = 'Lock' and query like 'insert into "notifications"."message"%'`,
              )
            )[0]?.n,
          { timeout: 10_000 },
        )
        .toBe(1);
    });
    await expect(second).rejects.toMatchObject({ constraint: 'message_candidate_message_key' });
    // As the "Send" action does after that refusal (services/message.test.ts): the send runs once more.
    expect(await send(own(['Arjun', 'Huda']), sendId)).toBe(1);
    const rows = (await queued()).filter((r) => r.caused_by === sendId);
    expect(rows.map((r) => r.candidate_id).toSorted()).toEqual(
      ['Sara', 'Arjun', 'Huda'].map((n) => people[n]).toSorted(),
    );
  });

  it('an own message whose send id is the pack’s id uses up no decision email, and takes none', async () => {
    // Sara, Arjun and Huda already have the pack's decision email; this is a different template under the same cause.
    expect(await send(own(['Sara', 'Arjun', 'Huda']), packId)).toBe(3);
    expect(
      await send(message({ kind: 'not_advanced', applicationIds: [String(apps['Maria'])], text: 'Thank you.' })),
    ).toBe(0);
    const byPack = (await queued()).filter((r) => r.caused_by === packId);
    expect(byPack.filter((r) => r.template === 'decision-advance')).toHaveLength(3);
    expect(byPack.filter((r) => r.template === 'recruiter-message')).toHaveLength(3);
  });
});

const group = (kind: 'advance' | 'not_advanced', names: string[]) => ({
  kind,
  applicationIds: names.map((n) => String(apps[n])),
  subject: SUBJECT,
  text: kind === 'advance' ? 'Good news about [Job].' : 'Thank you for applying for [Job].',
});

const sendAll = (messages: ReturnType<typeof group>[], pack: string, userId = AYESHA) =>
  as(userId, w1, (ctx) => sendAllIn(ctx, { jobId, packId: pack, sendId: uuidv7(), messages }));

// AIV-P1-515: "Send all N" is the single send per group in one transaction (the server's `confirmed` check is
// services/message.test.ts). Written against the same fixtures as the sends above, not run where Docker is absent.
// The main pack's three advance people and Maria were already emailed by the scenarios above (a decision email is keyed
// by its pack), so these run on a fresh decided pack: nobody on it has had an email.
describe('Scenario: Send all N', () => {
  let fresh: string;
  const emailed = async () => ({
    rows: (await queued()).filter((r) => r.caused_by === fresh),
    audits: (await audits('candidate.emailed')).length,
  });

  beforeAll(async () => {
    fresh = await as(AYESHA, w1, async (ctx) => {
      const created = await decisions.createPack(ctx, {
        reason: 'Send all: a pack nobody has been emailed for',
        jobId,
        name: 'Round 2 shortlist, send all',
        members: ['Sara', 'Arjun', 'Maria'].map((n) => ({ candidateId: String(people[n]) })),
      });
      await decisions.recordDecisions(ctx, {
        packId: created.packId,
        decisions: [
          { candidateId: String(people['Sara']), decision: 'advance', note: 'Strong evaluation work' },
          { candidateId: String(people['Arjun']), decision: 'advance', note: 'Clear production record' },
          { candidateId: String(people['Maria']), decision: 'do_not_advance', note: 'No production evidence' },
        ],
      });
      return created.packId;
    });
  });

  it('a group naming someone with another decision refuses the whole send, an earlier valid group included', async () => {
    // The advance group is valid and first: it is queued before the second group is checked, then rolled back.
    await refuses(() => sendAll([group('advance', ['Sara']), group('not_advanced', ['Arjun'])], fresh), 'recipients');
    expect((await emailed()).rows).toEqual([]);
  });

  it('a hiring owner is refused and nothing is queued or audited', async () => {
    const before = await written();
    await expect(
      sendAll([group('advance', ['Sara', 'Arjun']), group('not_advanced', ['Maria'])], fresh, HASSAN),
    ).rejects.toThrow();
    expect(await written()).toEqual(before);
    expect((await emailed()).rows).toEqual([]);
  });

  it('queues each group once, one candidate.emailed audit entry per email, and a repeat queues nothing more', async () => {
    const audited = (await emailed()).audits;
    expect(await sendAll([group('advance', ['Sara', 'Arjun']), group('not_advanced', ['Maria'])], fresh)).toBe(3);
    const after = await emailed();
    expect(after.rows.map((r) => [r.template, r.candidate_id]).toSorted()).toEqual(
      [
        ['decision-advance', people['Sara']],
        ['decision-advance', people['Arjun']],
        ['decision-not-advanced', people['Maria']],
      ].toSorted(),
    );
    expect(after.audits).toBe(audited + 3);
    expect(await sendAll([group('advance', ['Sara', 'Arjun']), group('not_advanced', ['Maria'])], fresh)).toBe(0);
    expect(await emailed()).toEqual(after);
  });
});

describe('Scenario: Email is off in the pilot', () => {
  it('"Copy email" gives the person’s subject and text, queues nothing, and is audited as copied', async () => {
    web.outbound = 'off';
    try {
      const before = await written();
      const copied = await as(AYESHA, w1, (ctx) => copyIn(ctx, { ...message(), applicationId: String(apps['Arjun']) }));
      expect(copied.subject).toBe(SUBJECT);
      expect(copied.text).toContain('Dear Arjun,');
      expect(copied.text).toContain('Ask us to delete your data: https://credalent.example/l/delete/');
      const after = await written();
      expect([after?.emails, after?.events]).toEqual([before?.emails, before?.events]);
      const entries = await audits('candidate.email_copied');
      expect(entries.map((e) => [e.actor_id, e.subject_id, e.after['template']])).toEqual([
        [AYESHA, people['Arjun'], 'decision-advance'],
      ]);
      // Sending is refused where email is off.
      await refuses(() => send(message()), 'emailOff');
    } finally {
      web.outbound = 'on';
    }
  });
});

// AIV-P2-075: a decision email scheduled for tomorrow at 09:00 goes only if its decision is still the recorded one.
describe('Scenario: Eligibility is checked again at send time', () => {
  // SAFETY: mutation check: removed the stillDue check from sendQueued's claim step -> this test failed (Priya was sent)
  it('a scheduled advance email whose person is put on hold before 09:00 is not sent', async () => {
    const pack = (name: string, decision: 'advance' | 'hold', note: string) =>
      as(AYESHA, w1, async (ctx) => {
        const created = await decisions.createPack(ctx, {
          reason: 'A second look after new evidence',
          jobId,
          name,
          members: [{ candidateId: String(people['Priya']) }],
        });
        await decisions.recordDecisions(ctx, {
          packId: created.packId,
          decisions: [{ candidateId: String(people['Priya']), decision, note }],
        });
        return created.packId;
      });
    const advanced = await pack('Round 2, second look', 'advance', 'The cost evidence arrived');
    const before = new Date();
    expect(
      await send(message({ packId: advanced, applicationIds: [String(apps['Priya'])] }), uuidv7(), AYESHA, 'tomorrow'),
    ).toBe(1);
    const [row] = await admin.execute<{ id: string; status: string; send_after: string }>(
      sql`select id, status, send_after from notifications.message where caused_by = ${advanced}`,
    );
    expect(row?.status).toBe('queued');
    expect(new Date(String(row?.send_after))).toEqual(tomorrowMorning(before, 'Asia/Dubai'));

    // Before 09:00 a later pack puts her on hold. Both packs are decided at the test's fixed clock, so the later one's
    // decision is moved an hour on, as it would be recorded.
    const held = await pack('Round 2, on hold', 'hold', 'Waiting for the reference');
    await admin.execute(
      sql`update decisions.decision set decided_at = decided_at + interval '1 hour' where pack_id = ${held}`,
    );

    const acs = vi.fn();
    const handler = createEmailHandler({
      encryptionKey: Buffer.alloc(32, 7).toString('base64'),
      recheck: recheckReads,
      acs: {
        endpoint: 'https://acs.credalent.example',
        senderAddress: 'DoNotReply@credalent.example',
        token: async () => 'test-token',
        fetch: acs,
      },
    });
    const messageId = String(row?.id);
    await handleWith(
      handler,
      plainSteps(app, w1),
      { messageId },
      {
        id: uuidv7(),
        type: 'EmailQueued.v1',
        workspaceId: w1,
        occurredAt: NOW.toISOString(),
        payload: { messageId },
        correlationId: null,
      },
    );
    expect(acs).not.toHaveBeenCalled();
    const [after] = await admin.execute<{ status: string }>(
      sql`select status from notifications.message where id = ${messageId}`,
    );
    expect(after?.status).toBe('cancelled');
  });

  // AIV-P1-517: an email held for tomorrow 09:00 does not go once its job is closed.
  // SAFETY: mutation check: dropped `jobStage` from stillDue -> this test failed (the email was sent)
  it('a scheduled email whose job is closed before 09:00 is not sent, and reads cancelled', async () => {
    // Your own message: no decision to re-check, so only the job's close can stop it.
    const sendId = uuidv7();
    expect(
      await send(
        message({
          kind: 'own',
          packId: null,
          applicationIds: [String(apps['Priya'])],
          subject: 'Interview dates have moved: Senior AI Engineer',
          text: 'Dear [First name], the dates moved.',
        }),
        sendId,
        AYESHA,
        'tomorrow',
      ),
    ).toBe(1);
    const [row] = await admin.execute<{ id: string }>(
      sql`select id from notifications.message where caused_by = ${sendId}`,
    );
    const [job] = await admin.execute<{ stage: string }>(sql`select stage from jobs.job where id = ${jobId}`);
    await admin.execute(sql`update jobs.job set stage = 'closed', stage_before_close = stage where id = ${jobId}`);
    const acs = vi.fn();
    try {
      const handler = createEmailHandler({
        encryptionKey: Buffer.alloc(32, 7).toString('base64'),
        recheck: recheckReads,
        acs: {
          endpoint: 'https://acs.credalent.example',
          senderAddress: 'DoNotReply@credalent.example',
          token: async () => 'test-token',
          fetch: acs,
        },
      });
      const messageId = String(row?.id);
      await handleWith(
        handler,
        plainSteps(app, w1),
        { messageId },
        {
          id: uuidv7(),
          type: 'EmailQueued.v1',
          workspaceId: w1,
          occurredAt: NOW.toISOString(),
          payload: { messageId },
          correlationId: null,
        },
      );
    } finally {
      await admin.execute(
        sql`update jobs.job set stage = ${job?.stage ?? ''}, stage_before_close = null where id = ${jobId}`,
      );
    }
    expect(acs).not.toHaveBeenCalled();
    const [after] = await admin.execute<{ status: string }>(
      sql`select status from notifications.message where id = ${String(row?.id)}`,
    );
    expect(after?.status).toBe('cancelled');
  });
});
