import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createConsumer, type Handler } from '@credalent/db/consumer';
import { newEnvelope } from '@credalent/db/outbox';
import { createIntake, findApplication } from '@credalent/intake/composition';
import {
  InterviewError,
  TeamsTranscriptRequestedV1,
  type InterviewsContract,
  type TeamsConnections,
} from '@credalent/interviews';
import {
  createInterviews,
  createTeamsConnections,
  createTeamsTranscriptHandler,
  interviewAuditPorts,
} from '@credalent/interviews/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import {
  ForbiddenError,
  type InWorkspace,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { createWorkspaces, settingsAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P1-198 on real PostgreSQL, as the non-owner aivera_app role (ADR-005): connect, schedule and disconnect, with
// Microsoft's token endpoint and Graph stubbed at `fetch`; and the call's transcript, fetched by the worker (AIV-P2-100). Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-0000000a1e5a'; // connects her Teams; creator of both workspaces
const ZAID = '0190d4a2-0000-7000-8000-00000000a1d0'; // recruiter, not connected
const RAMI = '0190d4a2-0000-7000-8000-0000000011aa'; // interviewer on the job
const CLIENT = '0190d4a2-0000-7000-8000-00000000c1d0';
const TENANT = '0190d4a2-0000-7000-8000-0000000007e0';
const OBJECT = '0190d4a2-0000-7000-8000-00000000061d';
const NOW = new Date('2026-12-26T05:00:00.000Z');
const AT_1400 = new Date('2026-12-28T10:00:00.000Z'); // 28 Dec, 14:00 in Dubai
const JOIN = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let interviews: InterviewsContract;
let teams: TeamsConnections;
let w1: string;
let w2: string;
let newRound: (format?: 'video_call' | 'phone') => Promise<string>;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const steps =
  (userId: string, workspaceId = w1): InWorkspace =>
  (work) =>
    as(userId, workspaceId, work);

/** Microsoft, answering as set; `events` holds each calendar event it was asked for. */
const events: Record<string, unknown>[] = [];
let refresh: () => Response;
let event: () => Response;
let calls = 0;
/** The modules' clock: a transcript test moves it past the call. */
let clock = NOW;
const granted = () => ({ access_token: 'access-token-value', refresh_token: `refresh-token-value-${(calls += 1)}` });
const microsoft: typeof fetch = async (url, init) => {
  const { origin, pathname } = new URL(String(url));
  if (origin === 'https://login.microsoftonline.com') {
    if (new URLSearchParams(init?.body as URLSearchParams).get('grant_type') === 'refresh_token') return refresh();
    const claims = Buffer.from(JSON.stringify({ aud: CLIENT, tid: TENANT, oid: OBJECT })).toString('base64url');
    return Response.json({ ...granted(), id_token: `h.${claims}.s` });
  }
  if (pathname === '/v1.0/organization') return Response.json({ value: [{ displayName: 'Meridian Talent' }] });
  events.push(JSON.parse(String(init?.body)));
  return event();
};

const rows = (workspaceId = w1) =>
  withWorkspace(app, workspaceId, (tx) =>
    // No WHERE clause: row-level security alone decides.
    tx.execute<{ user_id: string; sealed_refresh_token: string }>(
      sql`select user_id, sealed_refresh_token from interviews.teams_connections order by user_id`,
    ),
  );
const unwired = async (): Promise<never> => {
  throw new Error('not wired');
};
const disconnects = async () =>
  (await admin.execute(sql`select 1 from audit.entry where action = 'teams.disconnected'`)).length;
const lastEntry = async () =>
  (
    await admin.execute<{ action: string; actor_id: string; note: string | null }>(sql`
      select action, actor_id, note from audit.entry where workspace_id = ${w1} order by seq desc limit 1`)
  )[0];

const connect = async (userId: string) => {
  const started = await as(userId, w1, (ctx) => teams.startTeamsConnect(ctx));
  if (!started) throw new Error('not started');
  const state = new URL(started.url).searchParams.get('state') ?? '';
  return teams.finishTeamsConnect(steps(userId), { state, verifier: started.verifier, code: 'code-value' });
};
/** As the Schedule dialog's action: the meeting first, then the time, with the link when there is one. */
const schedule = async (userId: string, interviewId: string, scheduledAt = AT_1400) => {
  const slot = { interviewId, scheduledAt, interviewerUserId: userId };
  const meeting = await teams.createTeamsMeeting(steps(userId), slot);
  const result = await as(userId, w1, (ctx) =>
    interviews.scheduleInterview(ctx, { ...slot, ...(meeting.joinUrl && { meetingUrl: meeting.joinUrl }) }),
  );
  return { meeting, result };
};
const stored = (interviewId: string) => as(AYESHA, w1, (ctx) => interviews.getInterview(ctx, interviewId));

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  const audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  const jobs = createJobs(workspaces, audit, () => NOW);
  const { approvedRubric } = createApprovedRubricReads();
  interviews = createInterviews(workspaces, jobs, approvedRubric, findApplication, () => clock, {
    latestAssessment: unwired,
    previewScoreChange: unwired,
    applyScoreChange: unwired,
    recordSummaryEvidence: unwired,
    ...interviewAuditPorts(audit),
  });
  teams = createTeamsConnections({
    workspaces,
    interviews,
    jobs,
    audit,
    settings: {
      clientId: CLIENT,
      clientSecret: 'client-secret-value',
      callback: 'https://app.credalent.example/api/teams/callback',
      consentCallback: 'https://app.credalent.example/api/teams/consent',
      encryptionKey: Buffer.alloc(32, 7).toString('base64'),
    },
    subject: async ({ round, roundName, jobTitle }) => `Interview · ${roundName ?? `Round ${round}`} · ${jobTitle}`,
    minutes: 45,
    now: () => clock,
  });
  const newWorkspace = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'AI',
        synthetic: true,
        creatorUserId: AYESHA,
      })
    ).id;
  w1 = await newWorkspace('Meridian Talent');
  w2 = await newWorkspace('Gulf Talent Partners');
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      values (${w1}, ${ZAID}, 'recruiter', 'active'), (${w1}, ${RAMI}, 'interviewer', 'active')`),
  );
  const { jobId, applicationId, competencyIds } = await as(AYESHA, w1, async (ctx) => {
    const job = await jobs.createJob(ctx, {
      title: 'Senior AI Engineer',
      jobType: 'ai_llm_engineering',
      description: 'Senior AI Engineer, synthetic.',
      synthetic: true,
    });
    const saved = await jobs.saveRubric(ctx, job.id, {
      successStatement: 'Ships reliable AI features.',
      competencies: [
        {
          name: 'Retrieval and evaluation',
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
    await workspaces.grantJobAccess(ctx, { userId: RAMI, jobId: job.id });
    const intake = createIntake(
      workspaces,
      createCandidates(workspaces, () => NOW),
      jobs,
      displayNamesInWorkspace,
      audit,
      () => NOW,
    );
    const application = await intake.receiveApplication(ctx, {
      jobId: job.id,
      person: {
        displayName: 'Daniel Novak',
        identifiers: [{ type: 'email', value: 'daniel.novak@example.com' }],
        synthetic: true,
      },
      source: 'careers_page',
    });
    const rubric = await approvedRubric(ctx.tx, w1, job.id);
    return {
      jobId: job.id,
      applicationId: application.applicationId,
      competencyIds: rubric?.competencies.map((c) => c.id) ?? [],
    };
  });
  newRound = (format = 'video_call') =>
    as(AYESHA, w1, async (ctx) => {
      await interviews.saveRoundPlan(ctx, jobId, [{ name: null, format, competencyIds: null }]);
      return (
        await interviews.createInterview(ctx, { applicationId, round: 1, interviewerUserId: AYESHA, competencyIds })
      ).interviewId;
    });
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  vi.stubGlobal('fetch', microsoft);
  events.length = 0;
  clock = NOW;
  refresh = () => Response.json(granted());
  event = () => Response.json({ id: 'e1', onlineMeeting: { joinUrl: JOIN } }, { status: 201 });
  // A clean slate per test: nobody connected, and no earlier booking to clash with.
  await admin.execute(sql`delete from interviews.teams_connections`);
  await admin.execute(sql`update interviews.interview set status = 'cancelled' where status = 'scheduled'`);
});

describe('Scenario: Connect Microsoft Teams', () => {
  // SAFETY: mutation check: stored the refresh token unsealed -> this test failed
  it('stores one row with the token sealed, audited last, and connecting again replaces it', async () => {
    expect(await connect(AYESHA)).toBe('connected');
    expect(await lastEntry()).toEqual({ action: 'teams.connected', actor_id: AYESHA, note: null });
    expect(await as(AYESHA, w1, (ctx) => teams.getTeamsConnection(ctx))).toEqual({ organisation: 'Meridian Talent' });
    expect(await connect(AYESHA)).toBe('connected');
    const found = await rows();
    expect(found).toHaveLength(1);
    expect(found[0]?.sealed_refresh_token).toMatch(/^v1\./);
    // The whole row, so no other column holds it either.
    const [row] = await admin.execute(sql`select to_jsonb(c)::text as row from interviews.teams_connections c`);
    expect(JSON.stringify(row)).not.toContain('token-value');
  });
});

describe('Scenario Outline: Who may connect and whose connection is used', () => {
  it('an interviewer is refused (403) and nothing is stored', async () => {
    const asks: ((ctx: WorkspaceContext) => Promise<unknown>)[] = [
      (ctx) => teams.startTeamsConnect(ctx),
      (ctx) => teams.getTeamsConnection(ctx),
      (ctx) => teams.disconnectTeams(ctx),
    ];
    for (const call of asks) await expect(as(RAMI, w1, call)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await rows()).toHaveLength(0);
  });

  // SAFETY: mutation check: dropped FORCE ROW LEVEL SECURITY on teams_connections -> this test failed (the owner read it)
  it('another workspace reads no connection, even with no filter in the query (row-level security)', async () => {
    await connect(AYESHA);
    expect(await rows(w1)).toHaveLength(1);
    expect(await rows(w2)).toHaveLength(0);
    expect(await as(AYESHA, w2, (ctx) => teams.getTeamsConnection(ctx))).toBeNull();
    // The table's owner is held to the policy too.
    const owner = createDb(urlFor('aivera_migrator'), { max: 1 });
    try {
      expect(await owner.execute(sql`select 1 from interviews.teams_connections`)).toHaveLength(0);
    } finally {
      await owner.$client.end();
    }
  });

  it("a recruiter who is not connected never uses another member's connection", async () => {
    await connect(AYESHA);
    expect(await as(ZAID, w1, (ctx) => teams.getTeamsConnection(ctx))).toBeNull();
    const { meeting, result } = await schedule(ZAID, await newRound());
    expect([meeting, result]).toEqual([{ problem: 'reconnect' }, { status: 'scheduled' }]);
    expect(events).toEqual([]);
  });
});

describe('Scenario: Scheduling creates the Teams meeting', () => {
  it("one event in the member's calendar with no candidate in it, and its join link on the interview, audited", async () => {
    await connect(AYESHA);
    const interviewId = await newRound();
    expect(await schedule(AYESHA, interviewId)).toEqual({
      meeting: { joinUrl: JOIN },
      result: { status: 'scheduled' },
    });
    expect(await stored(interviewId)).toMatchObject({ meetingUrl: JOIN, meetingTool: 'teams', scheduledAt: AT_1400 });
    expect(events).toEqual([
      expect.objectContaining({
        subject: 'Interview · Round 1 · Senior AI Engineer',
        attendees: [],
        body: { contentType: 'text', content: '' },
        transactionId: interviewId,
      }),
    ]);
    expect(JSON.stringify(events)).not.toMatch(/Daniel|Novak|example\.com|record/i);
    const [entry] = await admin.execute(sql`select after from audit.entry
      where action = 'interview.meeting_link_set' and subject_id = ${interviewId}`);
    expect(entry).toEqual({ after: { tool: 'teams' } });
    // Microsoft's next refresh token replaced the used one.
    expect((await rows())[0]?.sealed_refresh_token).toMatch(/^v1\./);
  });

  it('two saves at once ask with the same transaction id and store one link; a save after that asks for nothing', async () => {
    await connect(AYESHA);
    const interviewId = await newRound();
    const slot = { interviewId, scheduledAt: AT_1400, interviewerUserId: AYESHA };
    const both = await Promise.all([
      teams.createTeamsMeeting(steps(AYESHA), slot),
      teams.createTeamsMeeting(steps(AYESHA), slot),
    ]);
    expect(both).toEqual([{ joinUrl: JOIN }, { joinUrl: JOIN }]);
    expect(events.map((e) => e['transactionId'])).toEqual([interviewId, interviewId]);
    await as(AYESHA, w1, (ctx) => interviews.scheduleInterview(ctx, { ...slot, meetingUrl: JOIN }));
    await expect(schedule(AYESHA, interviewId)).rejects.toMatchObject({ code: 'not_schedulable' });
    expect(events).toHaveLength(2);
    expect((await stored(interviewId))?.meetingUrl).toBe(JOIN);
  });

  it('no event for a time that clashes and was not kept, nor for a phone round', async () => {
    await connect(AYESHA);
    await schedule(AYESHA, await newRound());
    events.length = 0;
    const half = new Date(AT_1400.getTime() + 30 * 60_000);
    const slot = { interviewId: await newRound(), scheduledAt: half, interviewerUserId: AYESHA };
    expect(await teams.createTeamsMeeting(steps(AYESHA), slot)).toEqual({});
    const phone = { ...slot, interviewId: await newRound('phone'), scheduledAt: new Date(half.getTime() + 86_400_000) };
    expect(await teams.createTeamsMeeting(steps(AYESHA), phone)).toEqual({});
    expect(events).toEqual([]);
  });
});

describe('Scenario Outline: Creating the meeting falls back to pasting a link', () => {
  it.each([
    ['Graph responds with an error', () => Response.json({ error: { code: 'x' } }, { status: 500 })],
    ['the event comes back with no join link', () => Response.json({ id: 'e1' }, { status: 201 })],
  ])('%s: scheduled without a link, and the connection stays', async (_situation, answer) => {
    await connect(AYESHA);
    event = answer;
    const interviewId = await newRound();
    expect(await schedule(AYESHA, interviewId)).toEqual({
      meeting: { problem: 'not_created' },
      result: { status: 'scheduled' },
    });
    expect((await stored(interviewId))?.meetingUrl).toBeNull();
    expect(await rows()).toHaveLength(1);
  });

  it('my Microsoft access was revoked: scheduled without a link, the connection deleted and audited', async () => {
    await connect(AYESHA);
    refresh = () => Response.json({ error: 'invalid_grant' }, { status: 400 });
    const interviewId = await newRound();
    const slot = { interviewId, scheduledAt: AT_1400, interviewerUserId: AYESHA };
    expect(await teams.createTeamsMeeting(steps(AYESHA), slot)).toEqual({ problem: 'reconnect' });
    expect(await rows()).toHaveLength(0);
    expect(await lastEntry()).toEqual({ action: 'teams.disconnected', actor_id: AYESHA, note: 'access ended' });
    expect(await as(AYESHA, w1, (ctx) => interviews.scheduleInterview(ctx, slot))).toEqual({ status: 'scheduled' });
    expect(events).toEqual([]);
  });
});

describe('Scenario: Disconnect removes the tokens', () => {
  it('the row goes, audited last, and the interview keeps its link', async () => {
    await connect(AYESHA);
    const interviewId = await newRound();
    await schedule(AYESHA, interviewId);
    await as(AYESHA, w1, (ctx) => teams.disconnectTeams(ctx));
    expect(await rows()).toHaveLength(0);
    expect(await lastEntry()).toEqual({ action: 'teams.disconnected', actor_id: AYESHA, note: null });
    expect((await stored(interviewId))?.meetingUrl).toBe(JOIN);
    // Nothing left to disconnect: nothing audited again.
    const before = await disconnects();
    await as(AYESHA, w1, (ctx) => teams.disconnectTeams(ctx));
    expect(await disconnects()).toBe(before);
  });

  it('a member removed from the workspace leaves no tokens behind', async () => {
    await connect(ZAID);
    await as(AYESHA, w1, (ctx) => teams.endTeamsConnection(ctx, ZAID, 'membership_ended'));
    expect(await rows()).toHaveLength(0);
    expect(await lastEntry()).toEqual({ action: 'teams.disconnected', actor_id: AYESHA, note: 'membership_ended' });
  });
});

describe('Scenario: No token or meeting value leaves the database', () => {
  it('no audit entry carries a token, a code, the state or the join link', async () => {
    const all = await admin.execute(
      sql`select to_jsonb(e)::text as entry from audit.entry e where workspace_id = ${w1}`,
    );
    expect(JSON.stringify(all)).not.toMatch(/token-value|code-value|meetup-join|client-secret/);
  });
});

// AIV-P2-100: the call's transcript, fetched by the worker's own consumer, with Graph stubbed at `fetch`.
const HELD = new Date('2026-12-28T10:42:00.000Z'); // 28 Dec, 14:42 in Dubai: the call has just ended
const RAMI_ACCOUNT = '0190d4a2-0000-7000-8000-00000000061e';
const VTT = [
  'WEBVTT',
  '00:00:01.000 --> 00:00:05.000\n<v Rami Panel>How did you evaluate retrieval?</v>',
  '00:00:06.000 --> 00:00:20.000\n<v Daniel>I built a labelled set of two hundred questions.</v>',
  '00:30:00.000 --> 00:30:10.000\n<v Daniel>And I shipped it to production in March.</v>',
].join('\n\n');
const graphOf = (
  over: Partial<Record<'token' | 'lookup' | 'list' | 'content', () => Response | Promise<Response>>> = {},
) => {
  const asked: string[] = [];
  const answers = {
    token: () => Response.json({ access_token: 'app-token-value' }),
    lookup: () =>
      Response.json({
        value: [
          {
            id: 'm1',
            participants: {
              organizer: { identity: { user: { id: OBJECT, displayName: 'Ayesha Perera' } } },
              attendees: [
                { identity: { user: { id: RAMI_ACCOUNT, displayName: 'Rami Panel' } } },
                { identity: { guest: { displayName: 'Daniel' } } },
              ],
            },
          },
        ],
      }),
    list: () => Response.json({ value: [{ id: 'graph-transcript-1', createdDateTime: '2026-12-28T10:00:00Z' }] }),
    content: () => new Response(VTT),
    ...over,
  };
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    if (url.includes('/token')) return answers.token();
    if (url.endsWith('/content')) return answers.content();
    if (url.endsWith('/transcripts')) return answers.list();
    return answers.lookup();
  });
  return asked;
};

const answered = (interviewId: string, transcription: boolean, at: Date) =>
  withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into interviews.candidate_consents
      (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
      values (gen_random_uuid(), ${w1}, ${interviewId}, ${transcription}, true, false, 'test', ${at.toISOString()})`),
  );
/** Rami's video round with a Teams link, held at 14:00, and the candidate's answer about a transcript. */
const heldRound = async (agreed: boolean | null = true) => {
  clock = NOW;
  const interviewId = await newRound();
  await as(AYESHA, w1, (ctx) =>
    interviews.scheduleInterview(ctx, {
      interviewId,
      scheduledAt: AT_1400,
      interviewerUserId: RAMI,
      meetingUrl: JOIN,
    }),
  );
  if (agreed !== null) await answered(interviewId, agreed, NOW);
  clock = HELD;
  return interviewId;
};
const ask = (interviewId: string) => as(RAMI, w1, (ctx) => teams.requestTeamsTranscript(ctx, interviewId));
const shown = (interviewId: string, userId = RAMI) =>
  as(userId, w1, (ctx) => teams.getTeamsTranscript(ctx, interviewId));
/** The worker's consumer on one request, as Service Bus delivers it. */
const deliver = async (interviewId: string, deliveryCount = 1, settings = true) => {
  const settled: string[] = [];
  const consumer = createConsumer({
    db: app,
    queue: 'assessment',
    now: () => clock,
    handlers: [
      createTeamsTranscriptHandler({
        settings: settings ? { clientId: CLIENT, clientSecret: 'client-secret-value' } : undefined,
        teamsTenant: async (tx, workspaceId) =>
          (await settingsAsSystem(tx, workspaceId)).teamsTranscripts?.tenantId ?? null,
        now: () => clock,
      }) as Handler<unknown>,
    ],
  });
  await consumer.handle({
    body: newEnvelope(TeamsTranscriptRequestedV1, { workspaceId: w1, payload: { interviewId }, occurredAt: clock }),
    deliveryCount,
    complete: async () => void settled.push('complete'),
    abandon: async () => void settled.push('abandon'),
    deadLetter: async () => void settled.push('dead letter'),
  });
  return settled;
};
const lines = (interviewId: string) =>
  withWorkspace(app, w1, (tx) =>
    tx.execute<{ source: string; role: string; speaker: number | null; text: string }>(sql`
      select t.source, l.role, l.speaker, l.text from interviews.transcripts t
      join interviews.transcript_lines l on l.transcript_id = t.id
      where t.interview_id = ${interviewId} order by l.sequence`),
  );
/** When each request for this interview may be sent to the worker. */
const requests = async (interviewId: string) =>
  (
    await withWorkspace(app, w1, (tx) =>
      tx.execute<{ at: string }>(sql`select next_attempt_at as at from interviews.outbox
        where type = 'TeamsTranscriptRequested.v1' and payload ->> 'interviewId' = ${interviewId}
        order by next_attempt_at`),
    )
  ).map(({ at }) => new Date(at).toISOString());
const allow = (userId = AYESHA) => as(userId, w1, (ctx) => workspaces.allowTeamsTranscripts(ctx, TENANT));
const forbid = () => admin.execute(sql`delete from workspaces.settings`);
const connected = (userId: string, objectId: string) =>
  withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into interviews.teams_connections
      (workspace_id, user_id, tenant_id, object_id, sealed_refresh_token, connected_at)
      values (${w1}, ${userId}, ${TENANT}, ${objectId}, 'v1.synthetic', ${NOW.toISOString()})`),
  );

const empty = () => Response.json({ value: [] });
const gone = () => Response.json({ error_codes: [700016] }, { status: 400 });
const unknown = () => Response.json({}, { status: 404 });
const fetchesSeen = (workspaceId: string) =>
  withWorkspace(app, workspaceId, (tx) => tx.execute(sql`select 1 from interviews.teams_fetches`));

/** Another candidate's round on the same Teams link, `minutes` after this one's time. */
const elsewhere = (interviewId: string, minutes: number) =>
  withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into interviews.interview (id, workspace_id, application_id, job_id, candidate_id, round,
      interviewer_user_id, scheduled_at, status, rubric_version_id, competency_ids, meeting_url, created_by, created_at)
      select gen_random_uuid(), workspace_id, gen_random_uuid(), job_id, gen_random_uuid(), 1, interviewer_user_id,
      scheduled_at + ${`${minutes} minutes`}::interval, 'scheduled', rubric_version_id, competency_ids, meeting_url,
      created_by, created_at from interviews.interview where id = ${interviewId}`),
  );
const listOf = (...began: string[]) => ({
  list: () => Response.json({ value: began.map((at, i) => ({ id: `t${i}`, createdDateTime: at })) }),
});

describe('Fetch the Teams transcript after the call', () => {
  beforeEach(async () => {
    // The other candidates' rounds of a test before (`elsewhere`) have no application behind them.
    await admin.execute(sql`delete from interviews.interview
      where application_id not in (select id from intake.application)`);
    await allow();
    await connected(AYESHA, OBJECT);
    await connected(RAMI, RAMI_ACCOUNT);
  });

  it('Scenario: Allow Teams transcripts once: the tenant is kept on the workspace, audited last; only an admin may', async () => {
    await forbid();
    await expect(allow(ZAID)).rejects.toBeInstanceOf(ForbiddenError);
    const started = await as(AYESHA, w1, (ctx) => teams.startTranscriptConsent(ctx));
    const state = new URL(started?.url ?? '').searchParams.get('state') ?? '';
    const back = { state, verifier: started?.verifier ?? '', tenantId: TENANT };
    expect(await as(AYESHA, w1, (ctx) => teams.finishTranscriptConsent(ctx, back))).toBe('allowed');
    expect(await lastEntry()).toEqual({
      action: 'workspace.teams_transcripts_allowed',
      actor_id: AYESHA,
      note: null,
    });
    const tenantOf = (workspaceId: string) =>
      withWorkspace(app, workspaceId, async (tx) => (await settingsAsSystem(tx, w1)).teamsTranscripts?.tenantId);
    // The second reads the first workspace's row from another's scope: row-level security hides it.
    expect([await tenantOf(w1), await tenantOf(w2)]).toEqual([TENANT, undefined]);
  });

  it('Scenario: The transcript arrives after the call: by role, with its line count, changing no draft', async () => {
    const interviewId = await heldRound();
    graphOf();
    await ask(interviewId);
    expect(await shown(interviewId)).toEqual({ status: 'waiting', lines: 0, speakers: [] });
    expect(await deliver(interviewId)).toEqual(['complete']);
    expect(await shown(interviewId)).toEqual({ status: 'received', lines: 3, speakers: [] });
    expect((await lines(interviewId)).map((l) => [l.source, l.role, l.speaker])).toEqual([
      ['teams', 'interviewer', null],
      ['teams', 'candidate', null],
      ['teams', 'candidate', null],
    ]);
    const written = await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`select 1 from interviews.scorecard_drafts where interview_id = ${interviewId}
        union all select 1 from interviews.meeting_summaries where interview_id = ${interviewId}`),
    );
    expect(written).toHaveLength(0);
    // A recruiter who is not its interviewer reads nothing of it.
    expect(await shown(interviewId, ZAID)).toBeNull();
  });

  it('it follows fifteen minutes after "End interview and review", once, and not without consent', async () => {
    const interviewId = await heldRound();
    for (let i = 0; i < 2; i++) await as(RAMI, w1, (ctx) => teams.followTeamsTranscript(ctx, interviewId));
    expect(await requests(interviewId)).toEqual(['2026-12-28T10:57:00.000Z']);
  });

  it('nothing follows an interview whose candidate declined', async () => {
    const interviewId = await heldRound(false);
    await as(RAMI, w1, (ctx) => teams.followTeamsTranscript(ctx, interviewId));
    expect(await requests(interviewId)).toEqual([]);
  });

  it('Scenario: Fetching twice stores one transcript', async () => {
    const interviewId = await heldRound();
    graphOf();
    await deliver(interviewId);
    // As when two jobs ran side by side: the second finds no status yet, and the transcript's own id stops it.
    await admin.execute(sql`delete from interviews.teams_fetches where interview_id = ${interviewId}`);
    await deliver(interviewId);
    expect(await lines(interviewId)).toHaveLength(3);
  });

  // SAFETY: mutation check: dropped the consent check before Graph (left to the one before storing) -> both failed, and
  // "a candidate who took their agreement back before the call"
  it.each([
    ['chose "No, notes only"', false],
    ['never answered', null],
  ])('Scenario: No consent, no Graph call: the candidate %s', async (_what, agreed) => {
    const interviewId = await heldRound(agreed);
    const asked = graphOf();
    await expect(ask(interviewId)).rejects.toEqual(new InterviewError('no_transcription_consent'));
    await deliver(interviewId);
    expect(asked).toEqual([]);
    expect((await shown(interviewId))?.status).toBe('no_consent');
    expect(await lines(interviewId)).toHaveLength(0);
  });

  it('consent taken back during the call keeps only what was said before it', async () => {
    const interviewId = await heldRound();
    await answered(interviewId, false, new Date('2026-12-28T10:10:00.000Z'));
    graphOf();
    await deliver(interviewId);
    expect((await lines(interviewId)).map((l) => l.text)).toEqual([
      'How did you evaluate retrieval?',
      'I built a labelled set of two hundred questions.',
    ]);
  });

  describe('Scenario Outline: Failures say what to do, and nothing is stored', () => {
    it.each([
      ['Teams has no transcript for the meeting', { list: empty }, 'no_transcript'],
      ["the admin removed Credalent's access", { token: gone }, 'access_removed'],
      ["the pasted meeting is not on its organiser's calendar", { lookup: empty }, 'not_shared'],
      ['the meeting was held with a personal Teams account', { lookup: unknown }, 'not_shared'],
    ])('%s', async (_situation, over, status) => {
      const interviewId = await heldRound();
      graphOf(over);
      await deliver(interviewId);
      expect((await shown(interviewId))?.status).toBe(status);
      expect(await lines(interviewId)).toHaveLength(0);
    });

    it('Teams transcripts are not allowed: Graph is not asked', async () => {
      const interviewId = await heldRound();
      await forbid();
      const asked = graphOf();
      await deliver(interviewId);
      expect([(await shown(interviewId))?.status, asked]).toEqual(['not_allowed', []]);
    });

    it('the meeting took place 70 days ago and has expired', async () => {
      const interviewId = await heldRound();
      clock = new Date(HELD.getTime() + 70 * 86_400_000);
      graphOf({ lookup: empty });
      await deliver(interviewId);
      expect((await shown(interviewId))?.status).toBe('expired');
    });

    // SAFETY: mutation check: looked up every connection, whatever its tenant -> this test failed (a transcript was read)
    it("nobody connected in the allowed organisation: no one else's account is asked about", async () => {
      const interviewId = await heldRound();
      await admin.execute(sql`update interviews.teams_connections set tenant_id = ${CLIENT}`);
      const asked = graphOf();
      await deliver(interviewId);
      expect([(await shown(interviewId))?.status, asked]).toEqual(['not_shared', []]);
    });
  });

  // SAFETY: mutation check: took the newest transcript whenever it began -> this test and the next failed (another call's was read)
  it("a link used again: only the transcript that began around this interview is its candidate's", async () => {
    const interviewId = await heldRound();
    await elsewhere(interviewId, 240);
    clock = new Date('2026-12-28T16:00:00.000Z');
    const asked = graphOf(listOf('2026-12-28T10:02:00Z', '2026-12-28T14:00:00Z', '2026-12-27T10:00:00Z'));
    await deliver(interviewId);
    expect((await shown(interviewId))?.status).toBe('received');
    expect(asked.at(-1)).toContain('/transcripts/t0/content');
  });

  it("transcription was off in this call: another call's transcript on the link is not taken for it", async () => {
    const other = await heldRound();
    clock = new Date('2026-12-28T16:00:00.000Z');
    graphOf(listOf('2026-12-28T14:00:00Z'));
    await deliver(other);
    expect((await shown(other))?.status).toBe('no_transcript');
  });

  // SAFETY: mutation check: dropped the check for another candidate on the link -> this test failed (a transcript was stored)
  it("two candidates back to back on one link: nobody's words are fetched, as they could be the other's", async () => {
    const interviewId = await heldRound();
    await elsewhere(interviewId, 60);
    const asked = graphOf();
    await deliver(interviewId);
    expect([(await shown(interviewId))?.status, asked]).toEqual(['not_shared', []]);
  });

  it('a candidate who agrees as the call begins is taken at their word', async () => {
    const late = await heldRound(null);
    await answered(late, true, new Date('2026-12-28T10:01:00.000Z'));
    graphOf(listOf('2026-12-28T10:03:00Z'));
    await ask(late);
    await deliver(late);
    expect((await shown(late))?.status).toBe('received');
  });

  it('a candidate who took their agreement back before the call is not asked about', async () => {
    const withdrawn = await heldRound();
    await answered(withdrawn, false, new Date(NOW.getTime() + 3_600_000));
    const asked = graphOf();
    await deliver(withdrawn);
    expect([(await shown(withdrawn))?.status, asked]).toEqual(['no_consent', []]);
  });

  it('a meeting Credalent made lists nobody but its organiser, so the interviewer says who the candidate is', async () => {
    const interviewId = await heldRound();
    const organizer = { identity: { user: { id: OBJECT, displayName: 'Ayesha Perera' } } };
    graphOf({ lookup: () => Response.json({ value: [{ id: 'm1', participants: { organizer, attendees: [] } }] }) });
    await deliver(interviewId);
    expect(await shown(interviewId)).toMatchObject({
      status: 'received',
      lines: 3,
      speakers: [{ speaker: 1 }, { speaker: 2 }],
    });
  });

  it('a file uploaded after the fetch leaves the Teams transcript what it is', async () => {
    const interviewId = await heldRound();
    graphOf();
    await deliver(interviewId);
    clock = new Date(clock.getTime() + 60_000);
    await as(RAMI, w1, (ctx) =>
      interviews.storeTranscript(ctx, interviewId, [{ role: 'candidate', startMs: 0, endMs: 1, text: 'Uploaded.' }]),
    );
    expect(await shown(interviewId)).toMatchObject({ status: 'received', lines: 3 });
  });

  it('a scorecard closed while Graph answers takes no transcript', async () => {
    const interviewId = await heldRound();
    graphOf({
      content: async () => {
        await admin.execute(sql`update interviews.interview set status = 'cancelled' where id = ${interviewId}`);
        return new Response(VTT);
      },
    });
    await deliver(interviewId);
    expect(await lines(interviewId)).toHaveLength(0);
  });

  it('a call longer than a kept transcript is said to be, and never cut short', async () => {
    const interviewId = await heldRound();
    const cue = '\n\n00:00:01.000 --> 00:00:02.000\n<v Daniel>Yes.</v>';
    graphOf({ content: () => new Response(`WEBVTT${cue.repeat(2001)}`) });
    await deliver(interviewId);
    expect((await shown(interviewId))?.status).toBe('too_long');
    expect(await lines(interviewId)).toHaveLength(0);
  });

  it('429: the request is sent again after Retry-After, and the page still waits, for half an hour at most', async () => {
    const interviewId = await heldRound();
    graphOf({ list: () => Response.json({}, { status: 429, headers: { 'retry-after': '120' } }) });
    await ask(interviewId);
    expect(await deliver(interviewId)).toEqual(['complete']);
    expect(await requests(interviewId)).toEqual(['2026-12-28T10:42:00.000Z', '2026-12-28T10:44:00.000Z']);
    expect((await shown(interviewId))?.status).toBe('waiting');
    clock = new Date(clock.getTime() + 31 * 60_000);
    await deliver(interviewId);
    expect(await requests(interviewId)).toHaveLength(2);
    expect((await shown(interviewId))?.status).toBe('failed');
  });

  it('a fault at Microsoft says so on the last delivery, and a worker with no settings asks nobody', async () => {
    const interviewId = await heldRound();
    graphOf({ list: () => Response.json({}, { status: 503 }) });
    expect(await deliver(interviewId, 10)).toEqual(['complete']);
    expect((await shown(interviewId))?.status).toBe('failed');
    await admin.execute(sql`delete from interviews.teams_fetches`);
    const asked = graphOf();
    await deliver(interviewId, 1, false);
    expect([(await shown(interviewId))?.status, asked]).toEqual(['failed', []]);
  });

  it('roles that cannot be told are left to the interviewer, by speaker number and never a name', async () => {
    const interviewId = await heldRound();
    graphOf({ lookup: () => Response.json({ value: [{ id: 'm1', participants: null }] }) });
    await deliver(interviewId);
    expect((await shown(interviewId))?.speakers).toEqual([
      { speaker: 1, says: 'How did you evaluate retrieval?' },
      { speaker: 2, says: 'I built a labelled set of two hundred questions.' },
    ]);
    expect(JSON.stringify(await lines(interviewId))).not.toMatch(/Rami|Daniel/);
    const name = (speaker: number) => as(RAMI, w1, (ctx) => teams.nameTranscriptCandidate(ctx, interviewId, speaker));
    await expect(name(9)).rejects.toEqual(new InterviewError('transcript_not_found'));
    await name(2);
    expect((await lines(interviewId)).map((l) => [l.role, l.speaker])).toEqual([
      ['interviewer', null],
      ['candidate', null],
      ['candidate', null],
    ]);
  });

  it('Scenario Outline: Who may fetch: an interviewer with no grant on the job is refused (403), and nothing changes', async () => {
    const interviewId = await heldRound();
    const jobId = (await stored(interviewId))?.jobId ?? '';
    // Noor Panel's case: an interviewer whose job is not granted, or no longer.
    await as(AYESHA, w1, async (ctx) => {
      for (const grant of await workspaces.listJobGrants(ctx))
        if (grant.userId === RAMI) await workspaces.revokeJobAccess(ctx, grant.id);
    });
    try {
      await expect(ask(interviewId)).rejects.toBeInstanceOf(ForbiddenError);
      // Nor a recruiter who is not its interviewer.
      await expect(as(ZAID, w1, (ctx) => teams.requestTeamsTranscript(ctx, interviewId))).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      expect(await requests(interviewId)).toEqual([]);
    } finally {
      await as(AYESHA, w1, (ctx) => workspaces.grantJobAccess(ctx, { userId: RAMI, jobId }));
    }
  });

  // SAFETY: mutation check: row-level security off on teams_fetches -> this test failed (the second workspace saw them)
  it('another workspace sees no fetch, even with no filter in the query (row-level security)', async () => {
    await ask(await heldRound());
    expect((await fetchesSeen(w1)).length).toBeGreaterThan(0);
    expect(await fetchesSeen(w2)).toHaveLength(0);
  });
});
