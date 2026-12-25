import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createIntake, findApplication } from '@credalent/intake/composition';
import {
  CONSENT_VERSION,
  GUIDELINES_VERSION,
  type InterviewJoin,
  type InterviewsContract,
} from '@credalent/interviews';
import { createInterviewJoin, createInterviews } from '@credalent/interviews/composition';
import type { JobsContract } from '@credalent/jobs';
import { createApprovedRubricReads, createJobs, readJobAsSystem } from '@credalent/jobs/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces, workspaceActiveAsSystem, timeZoneAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// AIV-P1-199 against real PostgreSQL, connected as the non-owner aivera_app role: the candidate's interview page link,
// the guidelines tick and what closes the link. Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-0000000a1e5a'; // recruiter and admin, creator of both workspaces
const LINA = '0190d4a2-0000-7000-8000-0000000011aa'; // interviewer granted Senior AI Engineer
const HANA = '0190d4a2-0000-7000-8000-0000000b0a4a'; // hiring owner granted Senior AI Engineer
const OMAR = '0190d4a2-0000-7000-8000-0000000b0a4b'; // interviewer with no grant
const NOW = new Date('2026-12-08T09:55:00.000Z'); // Tue 8 Dec, 13:55 in Dubai
const TWO_HOURS = 2 * 3_600_000;
const AT = new Date('2026-12-08T10:00:00.000Z'); // 14:00 in Dubai
const LATER = new Date('2026-12-09T06:00:00.000Z'); // 10:00 in Dubai
const MEETING = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let interviews: InterviewsContract;
let pages: InterviewJoin;
let w1: string;
let w2: string;
let jobId: string;
let competencyId: string;
let at = NOW;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const unwired = async (): Promise<never> => {
  throw new Error('not wired in this test');
};
const clock = () => at;
const sha256 = (token: string) => createHash('sha256').update(token).digest('hex');

const newIntake = () =>
  createIntake(workspaces, createCandidates(workspaces, clock), jobs, displayNamesInWorkspace, createAudit(app), clock);

/** A new application of `name` with a Round 1 booked at `scheduledAt`, Lina its interviewer, and the Teams link if `meeting`. */
const newInterview = async (name: string, scheduledAt = AT, meeting = true) => {
  const { applicationId } = await as(AYESHA, w1, (ctx) =>
    newIntake().receiveApplication(ctx, {
      jobId,
      person: {
        displayName: name,
        identifiers: [{ type: 'email', value: `${crypto.randomUUID()}@example.com` }],
        synthetic: true,
      },
      source: 'careers_page',
    }),
  );
  const { interviewId } = await as(AYESHA, w1, (ctx) =>
    interviews.createInterview(ctx, {
      applicationId,
      round: 1,
      interviewerUserId: LINA,
      scheduledAt,
      competencyIds: [competencyId],
    }),
  );
  if (meeting) await as(AYESHA, w1, (ctx) => interviews.setMeetingLink(ctx, interviewId, MEETING));
  return interviewId;
};

const issue = async (interviewId: string) =>
  (await as(AYESHA, w1, (ctx) => interviews.issueCandidateLink(ctx, interviewId))).token;

/** Everything a page view or a refused tick could have written, bar the link rows themselves. */
const writes = async () =>
  (
    await admin.execute(sql`select (select count(*) from audit.entry) as audit,
      (select count(*) from interviews.outbox) as events, (select count(*) from notifications.message) as emails,
      (select string_agg(i::text, '|' order by i.id) from interviews.interview i) as interviews,
      (select string_agg(a.stage, '|' order by a.id) from intake.application a) as stages,
      (select count(*) from assessment.result) as assessments`)
  )[0];

const link = async (token: string) =>
  (
    await admin.execute<{
      interview_id: string;
      expires_at: string;
      revoked_at: string | null;
      guidelines_read_at: string | null;
      guidelines_version: string | null;
    }>(sql`select interview_id, expires_at, revoked_at, guidelines_read_at, guidelines_version
      from interviews.candidate_links where token_hash = ${sha256(token)}`)
  )[0];

const lastEntry = async () =>
  (
    await admin.execute(
      sql`select action, actor_type, actor_id, subject_id, after from audit.entry
        where workspace_id = ${w1} order by seq desc limit 1`,
    )
  )[0];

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
  jobs = createJobs(workspaces, audit, clock);
  interviews = createInterviews(workspaces, jobs, createApprovedRubricReads().approvedRubric, findApplication, clock, {
    latestAssessment: unwired,
    previewScoreChange: unwired,
    applyScoreChange: unwired,
    recordSummaryEvidence: unwired,
    auditMeetingLink: async () => {},
    auditPanel: async () => {},
    auditRescheduled: async () => {},
  });
  pages = createInterviewJoin({
    db: app,
    readJob: readJobAsSystem,
    workspaceActive: workspaceActiveAsSystem,
    timeZone: timeZoneAsSystem,
    audit,
    now: clock,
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
  w1 = await newWorkspace('Demo Hiring Co');
  w2 = await newWorkspace('Gulf Talent Partners');
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
      (${w1}, ${LINA}, 'interviewer', 'active'), (${w1}, ${HANA}, 'hiring_owner', 'active'),
      (${w1}, ${OMAR}, 'interviewer', 'active')`),
  );
  jobId = await as(
    AYESHA,
    w1,
    async (ctx) =>
      (
        await jobs.createJob(ctx, {
          title: 'Senior AI Engineer',
          jobType: 'ai_llm_engineering',
          description: 'Senior AI Engineer, synthetic.',
          synthetic: true,
        })
      ).id,
  );
  await as(AYESHA, w1, async (ctx) => {
    const saved = await jobs.saveRubric(ctx, jobId, {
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
    await workspaces.grantJobAccess(ctx, { userId: LINA, jobId });
    await workspaces.grantJobAccess(ctx, { userId: HANA, jobId });
  });
  const rubric = await withWorkspace(app, w1, (tx) => createApprovedRubricReads().approvedRubric(tx, w1, jobId));
  competencyId = rubric?.competencies[0]?.id ?? '';
});

beforeEach(async () => {
  at = NOW;
  // Nobody's earlier interviews or links in the way.
  await admin.execute(sql`update interviews.interview set status = 'cancelled' where status <> 'cancelled'`);
  await admin.execute(sql`delete from interviews.candidate_links`);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: The invitation carries the interview page link', () => {
  it('issues a link opening now and closing 2 hours after the scheduled time, storing only the hash', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const token = await issue(interviewId);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const row = await link(token);
    expect(row).toMatchObject({ interview_id: interviewId, revoked_at: null, guidelines_read_at: null });
    const [closes] = await admin.execute(
      sql`select expires_at = ${new Date(AT.getTime() + TWO_HOURS).toISOString()}::timestamptz as ok
        from interviews.candidate_links where token_hash = ${sha256(token)}`,
    );
    expect(closes).toEqual({ ok: true });
    // The raw token is in no column of any table.
    const found = await admin.execute(
      sql`select count(*) as n from interviews.candidate_links l where l::text like ${`%${token}%`}`,
    );
    expect(found[0]).toEqual({ n: '0' });
    expect(await pages.openJoin(token)).toMatchObject({ jobTitle: 'Senior AI Engineer', round: 1, scheduledAt: AT });
  });

  it('a new invitation revokes the earlier link, which then answers the closed link', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const first = await issue(interviewId);
    const second = await issue(interviewId);
    expect(await pages.openJoin(first)).toBeNull();
    expect(await pages.openJoin(second)).not.toBeNull();
    expect((await link(first))?.revoked_at).not.toBeNull();
  });

  it('is refused for an interview with no time yet, or a time that has passed, and for an interviewer', async () => {
    const past = await newInterview('Huda Al Mansoori', new Date(NOW.getTime() + 1000));
    at = new Date(NOW.getTime() + 60_000);
    await expect(issue(past)).rejects.toMatchObject({ code: 'not_schedulable' });
    at = NOW;
    const booked = await newInterview('Daniel Novak');
    await expect(as(LINA, w1, (ctx) => interviews.issueCandidateLink(ctx, booked))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(as(AYESHA, w2, (ctx) => interviews.issueCandidateLink(ctx, booked))).rejects.toMatchObject({
      code: 'interview_not_found',
    });
    expect(await admin.execute(sql`select 1 from interviews.candidate_links`)).toHaveLength(0);
  });
});

describe('Scenario: The candidate opens the call from his page without signing in', () => {
  // SAFETY: mutation check: pageOf sent the meeting link before the tick -> this test and 'a new link asks again' failed
  it('shows the job, round and time, holds no meeting link until the tick, and writes nothing when opened', async () => {
    const token = await issue(await newInterview('Daniel Novak'));
    const before = await writes();
    const page = await pages.openJoin(token);
    expect(page).toEqual({
      jobTitle: 'Senior AI Engineer',
      round: 1,
      roundName: null,
      scheduledAt: AT,
      timeZone: 'Asia/Dubai',
      guidelinesVersion: null,
      meetingTool: 'teams',
      meetingUrl: null,
      consent: null,
      started: false,
    });
    // The page names nobody, and the response holds nothing of the link.
    expect(JSON.stringify(page)).not.toMatch(/Daniel|Novak|microsoft/);
    expect(await writes()).toEqual(before);
  });

  it('the guidelines come before the call: the tick stores the time and wording only, audited last, then the link is sent', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const token = await issue(interviewId);
    const before = await writes();
    const ticked = await pages.confirmGuidelines(token, GUIDELINES_VERSION);
    expect(ticked).toMatchObject({ guidelinesVersion: 'interview-guidelines@1', meetingUrl: MEETING });
    expect(await link(token)).toMatchObject({
      guidelines_version: 'interview-guidelines@1',
      guidelines_read_at: expect.anything(),
    });
    // The last write is the audit entry, by the candidate through the signed link: no name, no link, no token.
    const entry = await lastEntry();
    expect(entry).toMatchObject({
      action: 'interview.guidelines_read',
      actor_type: 'candidate',
      subject_id: interviewId,
      after: { wording: 'interview-guidelines', revision: '1', via: 'signed link' },
    });
    expect(JSON.stringify(entry)).not.toContain(token);
    // Nothing else changed: no interview, stage, event or email, so no score, rank or stage either.
    // Stage and assessment rows are in `writes()`, so they are compared directly; the audit entry is the one addition.
    const after = await writes();
    expect(Number(after?.['audit'])).toBe(Number(before?.['audit']) + 1);
    expect(after).toEqual({ ...before, audit: after?.['audit'] });
    // Once ticked, a reload keeps it; a repeated tick stores and audits nothing more.
    expect(await pages.openJoin(token)).toMatchObject({
      guidelinesVersion: 'interview-guidelines@1',
      meetingUrl: MEETING,
    });
    const audited = (await writes())?.['audit'];
    await pages.confirmGuidelines(token, GUIDELINES_VERSION);
    expect((await writes())?.['audit']).toBe(audited);
  });

  it('a new link asks again', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const first = await issue(interviewId);
    await pages.confirmGuidelines(first, GUIDELINES_VERSION);
    const second = await issue(interviewId);
    expect(await pages.openJoin(second)).toMatchObject({ guidelinesVersion: null, meetingUrl: null });
  });

  it('with no meeting link the page says so: no tool and no link, even after the tick', async () => {
    const token = await issue(await newInterview('Daniel Novak', AT, false));
    await pages.confirmGuidelines(token, GUIDELINES_VERSION);
    expect(await pages.openJoin(token)).toMatchObject({ meetingTool: null, meetingUrl: null });
  });

  it('refuses a wording version that is not the current one, storing nothing', async () => {
    const token = await issue(await newInterview('Daniel Novak'));
    expect(await pages.confirmGuidelines(token, 'interview-guidelines@0')).toBeNull();
    expect((await link(token))?.guidelines_read_at).toBeNull();
  });
});

/** A link in the named closed state. */
const closedFor = async (state: string) => {
  const interviewId = await newInterview('Daniel Novak');
  const token = await issue(interviewId);
  if (state === 'unknown') return 'a'.repeat(43);
  if (state === 'expired') at = new Date(AT.getTime() + TWO_HOURS);
  // The move goes through the contract, which closes the link in its own transaction.
  if (state === 'rescheduled')
    await as(AYESHA, w1, (ctx) => interviews.rescheduleInterview(ctx, { interviewId, from: AT, scheduledAt: LATER }));
  if (state === 'cancelled')
    await admin.execute(sql`update interviews.interview set status = 'cancelled' where id = ${interviewId}`);
  if (state === 'scorecard submitted')
    await admin.execute(sql`update interviews.interview set status = 'completed' where id = ${interviewId}`);
  return token;
};

describe('Scenario Outline: A link that is no longer open reveals nothing', () => {
  // SAFETY: mutation check: openLink accepted an expired link -> the 'expired' case failed
  it.each(['unknown', 'expired', 'rescheduled', 'cancelled', 'scorecard submitted'])(
    'a %s link opens nothing and stores nothing, and a tick on it stores nothing',
    async (state) => {
      const token = await closedFor(state);
      const before = await writes();
      expect(await pages.openJoin(token)).toBeNull();
      expect(await pages.confirmGuidelines(token, GUIDELINES_VERSION)).toBeNull();
      expect(await writes()).toEqual(before);
      if (state !== 'unknown') expect((await link(token))?.guidelines_read_at).toBeNull();
    },
  );

  it('a rescheduled interview revokes its link, and the new invitation opens a new one at the new time', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const old = await issue(interviewId);
    await as(AYESHA, w1, (ctx) => interviews.rescheduleInterview(ctx, { interviewId, from: AT, scheduledAt: LATER }));
    expect((await link(old))?.revoked_at).not.toBeNull();
    const fresh = await issue(interviewId);
    expect(await pages.openJoin(fresh)).toMatchObject({ scheduledAt: LATER });
    expect(await pages.openJoin(old)).toBeNull();
  });

  // SAFETY: mutation check: withdrawInterviewer closed the link of the interview it cancelled (closeLinks in place of moveLinks) -> this test failed
  it('withdrawing one of two panellists keeps the candidate page: it moves to the remaining interview, with its own meeting link', async () => {
    const MEETING_2 = 'https://meet.google.com/abc-defg-hij';
    const first = await newInterview('Daniel Novak');
    const token = await issue(first);
    const { interviewId: second } = await as(AYESHA, w1, (ctx) =>
      interviews.addInterviewer(ctx, first, { interviewerUserId: AYESHA, reason: 'Second panellist' }),
    );
    await as(AYESHA, w1, (ctx) => interviews.setMeetingLink(ctx, second, MEETING_2));
    await as(AYESHA, w1, (ctx) => interviews.withdrawInterviewer(ctx, first, 'Travelling that day'));
    expect((await link(token))?.interview_id).toBe(second);
    expect((await link(token))?.revoked_at).toBeNull();
    expect(await pages.openJoin(token)).toMatchObject({
      round: 1,
      scheduledAt: AT,
      meetingTool: 'meet',
      meetingUrl: null,
    });
    expect(await pages.confirmGuidelines(token, GUIDELINES_VERSION)).toMatchObject({ meetingUrl: MEETING_2 });
  });

  it('a link of a suspended workspace opens nothing', async () => {
    const token = await issue(await newInterview('Daniel Novak'));
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${w1}`);
    try {
      expect(await pages.openJoin(token)).toBeNull();
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${w1}`);
    }
  });
});

/** What the public role reads with the lookup's setting at `hash`. */
const publicRead = (hash: string, columns = 'workspace_id') =>
  app.transaction(async (tx) => {
    await tx.execute(sql`set local role aivera_public`);
    await tx.execute(sql`select set_config('app.candidate_link_token_hash', ${hash}, true)`);
    return tx.execute(sql.raw(`select ${columns} from interviews.candidate_links`));
  });

describe('Scenario: The token lookup is tenant-safe', () => {
  // SAFETY: mutation check: dropped FORCE ROW LEVEL SECURITY on candidate_links (migration 0020) -> this test failed
  it('has row-level security forced, with the policy on app.workspace_id', async () => {
    const [table] = await admin.execute<{ force: boolean; enabled: boolean }>(
      sql`select relforcerowsecurity as force, relrowsecurity as enabled from pg_class
        where oid = 'interviews.candidate_links'::regclass`,
    );
    expect(table).toEqual({ force: true, enabled: true });
  });

  it("with the repository filter removed, row-level security alone hides another workspace's link", async () => {
    await issue(await newInterview('Daniel Novak'));
    const seen = (workspaceId: string) =>
      withWorkspace(app, workspaceId, (tx) => tx.execute(sql`select 1 from interviews.candidate_links`));
    expect(await seen(w1)).toHaveLength(1);
    expect(await seen(w2)).toHaveLength(0);
    const changed = await withWorkspace(app, w2, (tx) =>
      tx.execute(sql`update interviews.candidate_links set revoked_at = now() returning 1`),
    );
    expect(changed).toHaveLength(0);
    // And with no workspace set at all, nothing is readable.
    expect(await app.execute(sql`select 1 from interviews.candidate_links`)).toHaveLength(0);
  });

  it('the public role finds one link by its hash and can list none or read anything else of it', async () => {
    const token = await issue(await newInterview('Daniel Novak'));
    expect([...(await publicRead(sha256(token)))]).toEqual([{ workspace_id: w1 }]);
    expect([...(await publicRead(''))]).toEqual([]);
    // Column grants: the role reads the hash and workspace of the row and nothing else (no interview id, no tick).
    await expect(publicRead(sha256(token), 'interview_id')).rejects.toThrow(/42501|permission denied/);
    await expect(publicRead(sha256(token), 'guidelines_read_at')).rejects.toThrow(/42501|permission denied/);
  });
});

// AIV-P1-200: the candidate's answers about a transcript, live tasks and extra time, written from the same page link.
const YES = { transcription: true, challenges: true, extraTime: true };
const NO = { transcription: false, challenges: false, extraTime: false };
const CALL_LINES = [
  { role: 'interviewer', startMs: 60_000, endMs: 65_000, text: 'Did you build the evaluation set?' },
  { role: 'candidate', startMs: 66_000, endMs: 72_000, text: 'I built a 200-question set with two reviewers.' },
  { role: 'candidate', startMs: 25 * 60_000, endMs: 25 * 60_000 + 5000, text: 'Later, after I stopped it.' },
] as const;
const answers = (interviewId: string) =>
  admin.execute<{ transcription: boolean; challenges: boolean; extra_time: boolean; wording_version: string }>(
    sql`select transcription, challenges, extra_time, wording_version from interviews.candidate_consents
      where interview_id = ${interviewId} order by answered_at`,
  );
const upload = (interviewId: string, userId = AYESHA, workspaceId = w1) =>
  as(userId, workspaceId, (ctx) => interviews.storeTranscript(ctx, interviewId, CALL_LINES));
const storedLines = async (interviewId: string) =>
  (
    await admin.execute<{ n: number }>(sql`select count(*)::int as n from interviews.transcript_lines l
      join interviews.transcripts t on t.id = l.transcript_id where t.interview_id = ${interviewId}`)
  )[0]?.n;

describe('Scenario: Agree to both and ask for extra time (AIV-P1-200)', () => {
  it('stores one row with the wording and the time, audits it last by the candidate, and lets a transcript through', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const token = await issue(interviewId);
    const before = await writes();
    const saved = await pages.recordConsent(token, CONSENT_VERSION, YES);
    expect(saved).toMatchObject({
      page: { consent: { ...YES, wordingVersion: 'interview-consent@1' }, started: false },
      taken: true,
    });
    expect([...(await answers(interviewId))]).toEqual([
      { transcription: true, challenges: true, extra_time: true, wording_version: 'interview-consent@1' },
    ]);
    const entry = await lastEntry();
    expect(entry).toMatchObject({
      action: 'interview.consent_recorded',
      actor_type: 'candidate',
      subject_id: interviewId,
      // The answers stay in the row: the audit copy is append-only, and an extra-time request can stand in for health information.
      after: { wording: 'interview-consent', revision: '1', via: 'signed link' },
    });
    expect(JSON.stringify(entry)).not.toContain(token);
    // Nothing else changed: no interview, event or email, so no stage, score or rank either.
    expect({ ...(await writes()), audit: before?.['audit'] }).toEqual(before);
    // The recruiter and the interviewer read it, and the transcript gate lets a transcript through.
    const seen = { ...YES, wordingVersion: 'interview-consent@1', withdrawnAt: null };
    expect(await as(AYESHA, w1, (ctx) => interviews.getConsent(ctx, interviewId))).toMatchObject(seen);
    expect(await as(LINA, w1, (ctx) => interviews.getConsent(ctx, interviewId))).toMatchObject(seen);
    await upload(interviewId);
    expect(await storedLines(interviewId)).toBe(3);
  });

  it('a repeat of the same answer stores and audits nothing more, a changed one is a new row in force', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const token = await issue(interviewId);
    await pages.recordConsent(token, CONSENT_VERSION, YES);
    const audited = (await writes())?.['audit'];
    await pages.recordConsent(token, CONSENT_VERSION, YES);
    expect((await writes())?.['audit']).toBe(audited);
    expect(await answers(interviewId)).toHaveLength(1);
    at = new Date(NOW.getTime() + 1000);
    await pages.recordConsent(token, CONSENT_VERSION, { ...YES, challenges: false });
    expect(await answers(interviewId)).toHaveLength(2);
    expect(await as(AYESHA, w1, (ctx) => interviews.getConsent(ctx, interviewId))).toMatchObject({
      transcription: true,
      challenges: false,
    });
  });
});

describe('Scenario: No consent means notes only (AIV-P1-200)', () => {
  // SAFETY: mutation check: removed the `!window.agreed` refusal from `storeTranscript` -> the "No, notes only" and "never answered" cases stored lines
  it.each([
    ['"No, notes only"', NO],
    ['no answer at all', null],
  ])('%s: a transcript is refused, getConsent is %o and the call is still joinable', async (_what, given) => {
    const interviewId = await newInterview('Daniel Novak');
    const token = await issue(interviewId);
    if (given) await pages.recordConsent(token, CONSENT_VERSION, given);
    await expect(upload(interviewId)).rejects.toMatchObject({ code: 'no_transcription_consent' });
    expect(await storedLines(interviewId)).toBe(0);
    const consent = await as(AYESHA, w1, (ctx) => interviews.getConsent(ctx, interviewId));
    expect(consent?.transcription ?? false).toBe(false);
    if (!given) expect(consent).toBeNull();
    // Joining never depends on the answer.
    expect(await pages.confirmGuidelines(token, GUIDELINES_VERSION)).toMatchObject({ meetingUrl: MEETING });
  });
});

describe('Scenario: Withdrawing during the call is honoured from that moment (AIV-P1-200)', () => {
  it('after the start only "stop transcription" is taken, and only lines before it are kept', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const token = await issue(interviewId);
    await pages.recordConsent(token, CONSENT_VERSION, YES);
    at = new Date(AT.getTime() + 2 * 60_000);
    // A change of mind to "no tasks" after the start is not taken.
    expect(await pages.recordConsent(token, CONSENT_VERSION, { ...YES, challenges: false })).toMatchObject({
      page: { started: true, consent: YES },
      taken: false,
    });
    expect(await answers(interviewId)).toHaveLength(1);
    at = new Date(AT.getTime() + 20 * 60_000);
    expect(await pages.recordConsent(token, CONSENT_VERSION, { ...YES, transcription: false })).toMatchObject({
      page: { consent: { transcription: false, challenges: true, extraTime: true } },
      taken: true,
    });
    expect(await answers(interviewId)).toHaveLength(2);
    expect(await as(AYESHA, w1, (ctx) => interviews.getConsent(ctx, interviewId))).toMatchObject({
      transcription: false,
      withdrawnAt: new Date(AT.getTime() + 20 * 60_000),
    });
    await upload(interviewId);
    expect(await storedLines(interviewId)).toBe(2);
  });
});

describe('Scenario: The wording shown is the wording recorded, and answers stay private (AIV-P1-200)', () => {
  it('keeps the wording version of each answer, whatever the page says now', async () => {
    const interviewId = await newInterview('Daniel Novak');
    await pages.recordConsent(await issue(interviewId), CONSENT_VERSION, YES);
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`insert into interviews.candidate_consents
        (id, workspace_id, interview_id, transcription, challenges, extra_time, wording_version, answered_at)
        values (gen_random_uuid(), ${w1}, ${interviewId}, true, true, true, 'interview-consent@0', ${new Date(NOW.getTime() - 60_000).toISOString()})`),
    );
    // The newer answer is in force, with the wording it was given on.
    expect(await as(AYESHA, w1, (ctx) => interviews.getConsent(ctx, interviewId))).toMatchObject({
      wordingVersion: 'interview-consent@1',
    });
  });

  it('a wording that is not the current one, a closed link and a malformed answer record nothing', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const token = await issue(interviewId);
    const before = await writes();
    expect(await pages.recordConsent(token, 'interview-consent@0', YES)).toBeNull();
    expect(await pages.recordConsent(token, CONSENT_VERSION, { transcription: true })).toBeNull();
    expect(await pages.recordConsent('x'.repeat(43), CONSENT_VERSION, YES)).toBeNull();
    const second = await issue(interviewId);
    expect(await pages.recordConsent(token, CONSENT_VERSION, YES)).toBeNull();
    expect(await pages.recordConsent(second, CONSENT_VERSION, YES)).not.toBeNull();
    expect(await answers(interviewId)).toHaveLength(1);
    expect((await writes())?.['emails']).toBe(before?.['emails']);
  });

  it('another workspace reads no answer, and a hiring owner and an interviewer with no grant see none', async () => {
    const interviewId = await newInterview('Daniel Novak');
    await pages.recordConsent(await issue(interviewId), CONSENT_VERSION, YES);
    expect(await as(AYESHA, w2, (ctx) => interviews.getConsent(ctx, interviewId))).toBeUndefined();
    expect(await as(AYESHA, w2, (ctx) => interviews.listConsents(ctx, [interviewId]))).toEqual({});
    // SAFETY: mutation check: skipped the `interview.schedule` check for a viewer who is not the interviewer -> the hiring owner case failed (D2)
    for (const who of [HANA, OMAR]) {
      expect(await as(who, w1, (ctx) => interviews.getConsent(ctx, interviewId))).toBeUndefined();
      expect(await as(who, w1, (ctx) => interviews.listConsents(ctx, [interviewId]))).toEqual({});
    }
    // The recruiter and the interview's own interviewer do read it.
    for (const who of [AYESHA, LINA])
      expect(await as(who, w1, (ctx) => interviews.listConsents(ctx, [interviewId]))).toMatchObject({
        [interviewId]: YES,
      });
  });
});

// AIV-P1-307: the page link made and copied where Credalent's email is off: one working link at a time, and which
// interviews have one open. The action, its audit entry and the copied text are in the web app's own tests and in
// tests/e2e/src/interview-link.unconfigured.spec.ts.
const open = async (interviewId: string) =>
  (
    await admin.execute<{ n: number }>(
      sql`select count(*)::int as n from interviews.candidate_links where interview_id = ${interviewId} and revoked_at is null`,
    )
  )[0]?.n;

const list = (userId: string, workspaceId: string, ids: string[]) =>
  as(userId, workspaceId, (ctx) => interviews.listOpenLinks(ctx, ids));

const linksSeenBy = (workspaceId: string) =>
  withWorkspace(app, workspaceId, (tx) => tx.execute(sql`select 1 from interviews.candidate_links`));

describe('Scenario: A new link replaces the old one, and two at once leave one (AIV-P1-307)', () => {
  // SAFETY: mutation check: kept the old link open when a new one is made (removed the revoke in linkStore.issue) -> this test failed
  it('says whether it replaced a link that was still open, and the first one then answers the closed link', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const first = await as(AYESHA, w1, (ctx) => interviews.issueCandidateLink(ctx, interviewId));
    expect(first.replaced).toBe(false);
    const second = await as(AYESHA, w1, (ctx) => interviews.issueCandidateLink(ctx, interviewId));
    expect(second.replaced).toBe(true);
    expect(await open(interviewId)).toBe(1);
    expect(await pages.openJoin(first.token)).toBeNull();
    expect(await pages.openJoin(second.token)).not.toBeNull();
  });

  // SAFETY: mutation check: removed the `for update` lock on the interview's row in linkStore.issue -> this test failed
  // (two links were open)
  it('two links made at the same moment leave exactly one working', async () => {
    const pool = createDb(urlFor('aivera_app'), { max: 6 });
    try {
      const audit = createAudit(pool);
      const parallel = createWorkspaces(pool, audit);
      const together = createInterviews(
        parallel,
        createJobs(parallel, audit, clock),
        createApprovedRubricReads().approvedRubric,
        findApplication,
        clock,
        {
          latestAssessment: unwired,
          previewScoreChange: unwired,
          applyScoreChange: unwired,
          recordSummaryEvidence: unwired,
        },
      );
      for (let round = 0; round < 5; round++) {
        const interviewId = await newInterview(`Huda Al Mansoori ${round}`);
        const made = await Promise.all(
          Array.from({ length: 4 }, () =>
            parallel.withWorkspace({ userId: AYESHA }, w1, (ctx) => together.issueCandidateLink(ctx, interviewId)),
          ),
        );
        expect(await open(interviewId)).toBe(1);
        // Exactly one of the four tokens opens the page.
        const working = (await Promise.all(made.map((m) => pages.openJoin(m.token)))).filter((page) => page !== null);
        expect(working).toHaveLength(1);
      }
    } finally {
      await pool.$client.end();
    }
  });
});

type TransactionSql = Parameters<Parameters<Db['$client']['begin']>[1]>[0];

/** Holds `interviewId`'s row locked in its own transaction until `release()`, as a reschedule or a withdrawal does. */
async function holdRow(interviewId: string, then?: (tx: TransactionSql) => PromiseLike<unknown>) {
  const holder = createDb(container.getConnectionUri(), { max: 1 });
  const gate = Promise.withResolvers<void>();
  const isLocked = Promise.withResolvers<void>();
  const done = holder.$client.begin(async (tx) => {
    await tx`select 1 from interviews.interview where id = ${interviewId} for update`;
    isLocked.resolve();
    await gate.promise;
    await then?.(tx);
  });
  await isLocked.promise;
  return {
    async commit() {
      gate.resolve();
      await done;
      await holder.$client.end();
    },
  };
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Scenario: The row lock re-checks the interview (AIV-P1-307)', () => {
  // SAFETY: mutation check: locked the row without the status and time condition (and ignored the result) -> this test failed (a link was made for a cancelled interview)
  it('a cancel that holds the row while the link is issued leaves no link, and the issue says not_schedulable', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const held = await holdRow(
      interviewId,
      (tx) => tx`update interviews.interview set status = 'cancelled' where id = ${interviewId}`,
    );
    // It reads the booked interview, then waits on the lock the cancel holds.
    const issuing = as(AYESHA, w1, (ctx) => interviews.issueCandidateLink(ctx, interviewId)).then(
      () => 'issued',
      (error: { code?: string }) => error.code,
    );
    await pause(400);
    await held.commit();
    expect(await issuing).toBe('not_schedulable');
    expect(await admin.execute(sql`select 1 from interviews.candidate_links`)).toHaveLength(0);
  });

  it('a reschedule that holds the row leaves no link with the old time', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const held = await holdRow(
      interviewId,
      (tx) => tx`update interviews.interview set scheduled_at = ${LATER.toISOString()} where id = ${interviewId}`,
    );
    const issuing = as(AYESHA, w1, (ctx) => interviews.issueCandidateLink(ctx, interviewId)).then(
      () => 'issued',
      (error: { code?: string }) => error.code,
    );
    await pause(400);
    await held.commit();
    expect(await issuing).toBe('not_schedulable');
    expect(await admin.execute(sql`select 1 from interviews.candidate_links`)).toHaveLength(0);
  });
});

const openLinks = async (...ids: string[]) =>
  await admin.execute(
    sql`select id from interviews.candidate_links where revoked_at is null
      and interview_id in (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})`,
  );

describe('Scenario: One interview page link per round (AIV-P1-316)', () => {
  // SAFETY: mutation check: issue revoked the earlier links of the interview, not of the round -> this test failed
  it("a second panellist row's link replaces the first: exactly one link opens the page", async () => {
    const first = await newInterview('Daniel Novak');
    const { interviewId: second } = await as(AYESHA, w1, (ctx) =>
      interviews.addInterviewer(ctx, first, { interviewerUserId: AYESHA, reason: 'Second panellist' }),
    );
    const one = await issue(first);
    const two = await issue(second);
    expect(await pages.openJoin(one)).toBeNull();
    expect(await pages.openJoin(two)).not.toBeNull();
    expect(await openLinks(first, second)).toHaveLength(1);
    // The round has a link, so both panellists' rows show it.
    expect((await list(AYESHA, w1, [first, second])).toSorted()).toEqual([first, second].toSorted());
  });

  it('two links issued at once for one round leave one open', async () => {
    const first = await newInterview('Daniel Novak');
    const { interviewId: second } = await as(AYESHA, w1, (ctx) =>
      interviews.addInterviewer(ctx, first, { interviewerUserId: AYESHA, reason: 'Second panellist' }),
    );
    await Promise.all([issue(first), issue(second)]);
    expect(await openLinks(first, second)).toHaveLength(1);
  });

  it('withdrawing a panellist keeps the one link, now on the remaining interview', async () => {
    const first = await newInterview('Daniel Novak');
    const token = await issue(first);
    const { interviewId: second } = await as(AYESHA, w1, (ctx) =>
      interviews.addInterviewer(ctx, first, { interviewerUserId: AYESHA, reason: 'Second panellist' }),
    );
    await as(AYESHA, w1, (ctx) => interviews.withdrawInterviewer(ctx, first, 'Travelling that day'));
    expect((await link(token))?.interview_id).toBe(second);
    expect(await pages.openJoin(token)).not.toBeNull();
    expect(await openLinks(first, second)).toHaveLength(1);
  });

  // Mutation check run and NOT caught: without lockRound in withdrawInterviewer this still passed (the interleaving is timing-dependent); the lock order is held by reading the code (AIV-P1-316, review of #1577).
  it('issuing and withdrawing on one round at once both finish and leave one open link', async () => {
    for (let i = 0; i < 5; i++) {
      const first = await newInterview(`Daniel Novak ${i}`);
      const token = await issue(first);
      const { interviewId: second } = await as(AYESHA, w1, (ctx) =>
        interviews.addInterviewer(ctx, first, { interviewerUserId: AYESHA, reason: 'Second panellist' }),
      );
      // The later-added row is the one withdrawn, so its id sorts after the one that stays.
      await Promise.all([
        issue(first),
        as(AYESHA, w1, (ctx) => interviews.withdrawInterviewer(ctx, second, 'Travelling that day')),
      ]);
      expect(await openLinks(first, second)).toHaveLength(1);
      expect(token).toBeTruthy();
    }
  });

  // SAFETY: mutation check: dropped candidate_links_one_open_per_round -> this test failed
  it('the database refuses a second open link for the same round', async () => {
    const first = await newInterview('Daniel Novak');
    await issue(first);
    await expect(
      admin.execute(sql`insert into interviews.candidate_links
        (id, workspace_id, interview_id, application_id, round, token_hash, created_at, expires_at)
        select gen_random_uuid(), workspace_id, interview_id, application_id, round, repeat('a', 64), created_at, expires_at
        from interviews.candidate_links where interview_id = ${first}`),
    ).rejects.toThrow(/candidate_links_one_open_per_round/);
  });
});

describe('Scenario: Which interviews have a link open (AIV-P1-307)', () => {
  it('lists an interview once its link is made, and not once it is replaced by nothing, expired or another workspace’s', async () => {
    const interviewId = await newInterview('Daniel Novak');
    const other = await newInterview('Sara Al Qahtani');
    expect(await list(AYESHA, w1, [interviewId, other])).toEqual([]);
    await issue(interviewId);
    expect(await list(AYESHA, w1, [interviewId, other])).toEqual([interviewId]);
    // The link closes 2 hours after the scheduled time.
    at = new Date(AT.getTime() + TWO_HOURS + 1000);
    expect(await list(AYESHA, w1, [interviewId])).toEqual([]);
    at = NOW;
    expect(await list(AYESHA, w1, [interviewId])).toEqual([interviewId]);
    await admin.execute(
      sql`update interviews.candidate_links set revoked_at = now() where interview_id = ${interviewId}`,
    );
    expect(await list(AYESHA, w1, [interviewId])).toEqual([]);
  });

  // SAFETY: mutation check: skipped the `interview.schedule` check in listOpenLinks -> the interviewer case failed
  it('lists nothing for an interviewer, and nothing in another workspace, even with the repository filter removed', async () => {
    const interviewId = await newInterview('Daniel Novak');
    await issue(interviewId);
    expect(await list(LINA, w1, [interviewId])).toEqual([]);
    expect(await list(AYESHA, w2, [interviewId])).toEqual([]);
    expect(await linksSeenBy(w2)).toHaveLength(0);
  });
});
