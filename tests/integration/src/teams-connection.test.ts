import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createIntake, findApplication } from '@credalent/intake/composition';
import type { InterviewsContract, TeamsConnections } from '@credalent/interviews';
import { createInterviews, createTeamsConnections, interviewAuditPorts } from '@credalent/interviews/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import {
  ForbiddenError,
  type InWorkspace,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P1-198 on real PostgreSQL, as the non-owner aivera_app role (ADR-005): connect, schedule and disconnect, with
// Microsoft's token endpoint and Graph stubbed at `fetch`. Synthetic cast only (docs/00-product/personas.md).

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
  interviews = createInterviews(workspaces, jobs, approvedRubric, findApplication, () => NOW, {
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
      encryptionKey: Buffer.alloc(32, 7).toString('base64'),
    },
    subject: async ({ round, roundName, jobTitle }) => `Interview · ${roundName ?? `Round ${round}`} · ${jobTitle}`,
    minutes: 45,
    now: () => NOW,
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
