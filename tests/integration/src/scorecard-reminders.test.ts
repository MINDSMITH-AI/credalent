import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createScorecardReminderSweep, slotId } from '@credalent/interviews/composition';
import { createJobs, readJobAsSystem } from '@credalent/jobs/composition';
import type { NotificationsContract } from '@credalent/notifications';
import { createNotifications, createReminderQueue } from '@credalent/notifications/composition';
import { canSeeJobAsSystem, createWorkspaces, settingsAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-008 against real PostgreSQL as the non-owner aivera_app role (ADR-004, ADR-005): the worker's overdue-scorecard
// sweep, wired as apps/backend/worker wires it, over interviews whose booking email (`interview-scheduled`, sealed with
// its reminder) the web app queued. Synthetic cast only (docs/00-product/personas.md): Anjali Iyer's Round 1 on Senior AI
// Engineer, held on 16 Nov at 10:00 Gulf time, with Lina Haddad as interviewer.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const AYESHA = '0190d4a2-0000-7000-8000-0000000008a1'; // admin, who books the interviews
const LINA = '0190d4a2-0000-7000-8000-0000000008a2'; // recruiter, the interviewer
/** 16 Nov 2026, 10:00 in Asia/Dubai. */
const ROUND_1 = new Date('2026-11-16T06:00:00.000Z');
const day = (n: number, hours = 0) => new Date(ROUND_1.getTime() + (n * 24 + hours) * 3_600_000);
const SENDER = { name: 'Ayesha Perera', shortName: 'Ayesha', email: 'ayesha.perera@example.com', workspace: 'MT' };

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let notifications: NotificationsContract;
let sweep: () => Promise<{ workspaces: number; reminded: number }>;
let clock = ROUND_1;
let w1: string;
let jobId: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const now = () => clock;

/** Anjali's Round 1 with Lina, booked as the web app books it: the interview and Lina's booking email in one go. */
async function booked(at = ROUND_1) {
  const interview = { id: randomUUID(), timesMoved: 0 };
  await admin.execute(sql`insert into interviews.interview (id, workspace_id, application_id, job_id, candidate_id,
      round, interviewer_user_id, scheduled_at, status, rubric_version_id, competency_ids, created_by, created_at)
    values (${interview.id}, ${w1}, ${randomUUID()}, ${jobId}, ${randomUUID()}, 1, ${LINA}, ${at.toISOString()}, 'scheduled',
      ${randomUUID()}, '{}', ${AYESHA}, ${at.toISOString()})`);
  await withWorkspace(app, w1, (tx) =>
    notifications.queueEmail(
      { tx, workspaceId: w1 },
      {
        template: 'interview-scheduled',
        to: 'lina.haddad@example.com',
        causedBy: slotId(interview, at),
        sender: SENDER,
        data: {
          interviewId: interview.id,
          jobTitle: 'Senior AI Engineer',
          round: 1,
          roundName: null,
          scheduledAt: at,
          bookedAt: at,
          link: `https://credalent.example/app/interviews/${interview.id}`,
          sequence: 0,
        },
      },
    ),
  );
  return { id: interview.id, cause: slotId(interview, at) };
}

/** The overdue-scorecard reminders queued for the slot, and the day the interview was last reminded. */
async function reminders({ id, cause }: { id: string; cause: string }) {
  const [row] = await admin.execute<{ sent: number; day: number }>(sql`select
      (select count(*)::int from notifications.message where caused_by = ${cause} and template = 'scorecard-overdue')
        as sent,
      (select scorecard_reminded_day from interviews.interview where id = ${id}) as day`);
  return row;
}

async function sweepAt(at: Date) {
  clock = at;
  return sweep();
}

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 3 });
  const audit = createAudit(app, now);
  const workspaces = createWorkspaces(app, audit);
  const encryptionKey = randomBytes(32).toString('base64');
  notifications = createNotifications({ encryptionKey, origin: 'https://credalent.example', synthetic: true, now });
  w1 = (
    await workspaces.createWorkspace({
      name: 'Meridian Talent',
      company: 'Meridian Talent',
      hiringFocus: 'AI',
      synthetic: true,
      creatorUserId: AYESHA,
    })
  ).id;
  await withWorkspace(app, w1, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w1}, ${LINA}, 'recruiter', 'active')`,
    ),
  );
  // The overdue email on its own: "One email at 09:00" (on by default) would leave it to the summary (AIV-P2-182).
  await admin.execute(sql`insert into notifications.choice (workspace_id, user_id, app_off, email_off, quiet, digest,
      updated_at) values (${w1}, ${LINA}, '{}', '{candidates,news}', true, false, now())`);
  ({ id: jobId } = await workspaces.withWorkspace({ userId: AYESHA }, w1, (ctx) =>
    createJobs(workspaces, audit, now).createJob(ctx, {
      title: 'Senior AI Engineer',
      jobType: 'ai_llm_engineering',
      description: 'Senior AI Engineer, synthetic.',
      synthetic: true,
    }),
  ));
  sweep = createScorecardReminderSweep({
    db: app,
    reminders: createReminderQueue({ encryptionKey, now }),
    maxReminders: async (tx, workspaceId) => (await settingsAsSystem(tx, workspaceId)).scorecardReminderMax,
    readJob: readJobAsSystem,
    canInterview: canSeeJobAsSystem,
    workspaceIds: async () => [w1],
    now,
  });
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Overdue scorecard reminders', () => {
  it('Scenario: First reminder: none before 17 Nov 10:00, one then, queued to send as scorecard-overdue', async () => {
    const anjali = await booked();
    await sweepAt(day(0, 23));
    expect(await reminders(anjali)).toEqual({ sent: 0, day: 0 });
    await sweepAt(day(1));
    expect(await reminders(anjali)).toEqual({ sent: 1, day: 1 });
    const [queued] = await admin.execute<{ status: string; events: number }>(sql`select m.status,
        (select count(*)::int from notifications.outbox o where o.payload->>'messageId' = m.id::text) as events
      from notifications.message m where m.caused_by = ${anjali.cause} and m.template = 'scorecard-overdue'`);
    expect(queued).toEqual({ status: 'queued', events: 1 });
  });

  // SAFETY: mutation check: removed `.for('update', { skipLocked: true })` from listOpen -> this test failed (3 sent)
  it('Scenario: Duplicate message: two passes at the same moment, and another that day, send one email', async () => {
    const anjali = await booked();
    await Promise.all([sweepAt(day(1)), sweepAt(day(1)), sweepAt(day(1))]);
    await sweepAt(day(1, 6));
    expect(await reminders(anjali)).toEqual({ sent: 1, day: 1 });
  });

  it('Scenario: At most three reminders: one a day on days 1 to 3, none on day 4 or after', async () => {
    const anjali = await booked();
    for (const n of [1, 2, 3, 4, 5]) await sweepAt(day(n));
    expect(await reminders(anjali)).toEqual({ sent: 3, day: 3 });
  });

  it('Scenario: Submitted scorecards stop reminders: submitted on 17 Nov at 15:00, none on 18 Nov', async () => {
    const anjali = await booked();
    await sweepAt(day(1));
    // What the submit stores (AIV-P2-006, tests/integration/src/submit-scorecard.test.ts).
    await admin.execute(sql`update interviews.interview set status = 'completed' where id = ${anjali.id}`);
    await sweepAt(day(2));
    expect(await reminders(anjali)).toEqual({ sent: 1, day: 1 });
  });

  it('with no booking email (sending was off), nothing is sent and the day stays open', async () => {
    const id = randomUUID();
    await admin.execute(sql`insert into interviews.interview (id, workspace_id, application_id, job_id, candidate_id,
        round, interviewer_user_id, scheduled_at, status, rubric_version_id, competency_ids, created_by, created_at)
      values (${id}, ${w1}, ${randomUUID()}, ${jobId}, ${randomUUID()}, 1, ${LINA}, ${ROUND_1.toISOString()}, 'scheduled',
        ${randomUUID()}, '{}', ${AYESHA}, ${ROUND_1.toISOString()})`);
    await sweepAt(day(1));
    expect(await reminders({ id, cause: slotId({ id, timesMoved: 0 }, ROUND_1) })).toEqual({ sent: 0, day: 0 });
  });

  // SAFETY: mutation check: removed the canInterview check from remindOverdue -> this test failed (1 sent)
  it('an interviewer who has left the workspace is not reminded', async () => {
    const anjali = await booked();
    await admin.execute(sql`update workspaces.member set status = 'removed' where user_id = ${LINA}`);
    try {
      await sweepAt(day(1));
      expect(await reminders(anjali)).toEqual({ sent: 0, day: 0 });
    } finally {
      await admin.execute(sql`update workspaces.member set status = 'active' where user_id = ${LINA}`);
    }
  });

  // SAFETY: mutation check: removed `job.stage === 'closed'` from remindOverdue -> this test failed (1 sent)
  it('nobody is reminded about a closed job', async () => {
    const anjali = await booked();
    const [job] = await admin.execute<{ stage: string }>(sql`select stage from jobs.job where id = ${jobId}`);
    await admin.execute(sql`update jobs.job set stage = 'closed' where id = ${jobId}`);
    try {
      await sweepAt(day(1));
      expect(await reminders(anjali)).toEqual({ sent: 0, day: 0 });
    } finally {
      await admin.execute(sql`update jobs.job set stage = ${job?.stage ?? 'defining_rubric'} where id = ${jobId}`);
    }
  });
});
