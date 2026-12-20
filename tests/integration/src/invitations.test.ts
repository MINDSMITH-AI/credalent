import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, withWorkspace, type Db, type Tx } from '@credalent/db';
import { ApplicationReleasedV1, type IntakeContract, type InvitationPage, type Invitee } from '@credalent/intake';
import { createIntake, createInvitationPage, personErasure } from '@credalent/intake/composition';
import type { JobsContract } from '@credalent/jobs';
import { createJobs, readJobAsSystem } from '@credalent/jobs/composition';
import { ForbiddenError, type Role, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createEmailHandler, createNotifications } from '@credalent/notifications/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { recheckReads } from './recheckReads.ts';

// AIV-P2-023: inviting someone who applied themselves to another job, on real PostgreSQL as the non-owner aivera_app
// role. The web action's email or copy step is apps/web/src/features/invitations/services/invite.test.ts, as is the
// app's `invitee` wiring (archived, hired, deletion); here it is a stand-in. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const AYESHA = '0190d4a2-0000-7000-8000-00000000e251'; // admin of Meridian Talent
const HANA = '0190d4a2-0000-7000-8000-00000000e252'; // Hana Owner, hiring owner
const INA = '0190d4a2-0000-7000-8000-00000000e253'; // Ina Interviewer
const ALEX = '0190d4a2-0000-7000-8000-00000000e254'; // admin of Demo Hiring Co
const START = new Date('2026-12-04T09:00:00Z');
const DAY = 86_400_000;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let jobs: JobsContract;
let intake: IntakeContract;
let page: InvitationPage;
let meridian: string;
let demo: string;
let first: string;
let clock = START;
let serial = 0;
/** People the stand-in `invitee` refuses, as an archived, hired or deletion-asking person is. */
const barred = new Set<string>();
const invitee = async (_scope: unknown, personId: string): Promise<Invitee | null> =>
  barred.has(personId) ? null : { displayName: 'Imran Qureshi', email: 'imran.qureshi@example.com' };

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>, workspaceId = meridian) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);

const newJob = (title = `QA Automation Engineer ${++serial}`) =>
  as(
    AYESHA,
    async (ctx) =>
      (
        await jobs.createJob(ctx, {
          title,
          jobType: 'software_engineering',
          description: 'Synthetic.',
          synthetic: true,
        })
      ).id,
  );
/** Someone who applied themselves to the first job through the careers page. */
const applicant = () =>
  as(AYESHA, async (ctx) => {
    const n = ++serial;
    const received = await intake.receiveCareersApplication(ctx, {
      jobId: first,
      applyKey: crypto.randomUUID(),
      applicantConsented: true,
      applicant: { displayName: 'Imran Qureshi', email: `imran.${n}@example.com`, synthetic: true },
    });
    return received.personId;
  });
const invite = (personId: string, jobId: string, userId = AYESHA) =>
  as(userId, (ctx) => intake.createInvitation(ctx, { personId, jobId }, async () => undefined));
const applications = (personId: string, jobId: string) =>
  admin.execute<{ id: string; stage: string }>(
    sql`select id, stage from intake.application where person_id = ${personId} and job_id = ${jobId}`,
  );
const sources = (applicationId: string) =>
  admin.execute<{ source: string; applicant_consented: boolean }>(
    sql`select source, applicant_consented from intake.application_source where application_id = ${applicationId}`,
  );
const actionsOf = async (invitationId: string) =>
  (
    await admin.execute<{ action: string; actor_type: string }>(
      sql`select action, actor_type from audit.entry where subject_id = ${invitationId} order by seq`,
    )
  ).map((row) => `${row.action} by ${row.actor_type}`);
const accepted = (jobId: string) =>
  admin.execute<{ payload: Record<string, unknown> }>(
    sql`select payload from intake.outbox where type = ${ApplicationReleasedV1.type} and payload->>'jobId' = ${jobId}`,
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 4 });
  const audit = createAudit(app, () => clock);
  workspaces = createWorkspaces(app, audit, () => clock);
  jobs = createJobs(workspaces, audit, () => clock);
  intake = createIntake(
    workspaces,
    createCandidates(workspaces, () => clock),
    jobs,
    displayNamesInWorkspace,
    audit,
    () => clock,
    undefined,
    undefined,
    undefined,
    invitee,
  );
  page = createInvitationPage({
    db: app,
    readJob: readJobAsSystem,
    workspace: async () => ({ name: 'Meridian Talent', active: true }),
    invitee,
    audit,
    now: () => clock,
  });
  const workspace = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  meridian = await workspace('Meridian Talent', AYESHA);
  demo = await workspace('Demo Hiring Co', ALEX);
  const addMember = (userId: string, role: Role) =>
    withWorkspace(app, meridian, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${meridian}, ${userId}, ${role}, 'active')`,
      ),
    );
  await addMember(HANA, 'hiring_owner');
  await addMember(INA, 'interviewer');
  first = await newJob('Platform Engineer');
});

afterAll(async () => {
  await Promise.all([app?.$client.end(), admin?.$client.end()]);
  await container?.stop();
});

describe('Feature: Invite someone who applied themselves (AIV-P2-023)', () => {
  it('Scenario: Preview first, then send: the preview writes nothing; the send stores a hash and audits it', async () => {
    const [person, job] = [await applicant(), await newJob()];
    // SAFETY: mutation check: made previewInvitation call createInvitation -> this test failed (a row on preview)
    const preview = await as(AYESHA, (ctx) => intake.previewInvitation(ctx, { personId: person, jobId: job }));
    expect(preview).toMatchObject({ displayName: 'Imran Qureshi', replaces: false });
    const count = async () =>
      (await admin.execute(sql`select 1 from intake.job_invitations where person_id = ${person}`)).length;
    expect(await count()).toBe(0);
    const sent = await invite(person, job);
    expect(sent.expiresAt).toEqual(new Date(START.getTime() + 14 * DAY));
    const rows = await admin.execute(sql`select * from intake.job_invitations where person_id = ${person}`);
    expect(JSON.stringify([...rows])).not.toContain(sent.token.slice(37));
    expect(await actionsOf(sent.invitationId)).toEqual(['application.invite_sent by user']);
    // He is not on the job until he accepts, and opening the link changes nothing.
    expect(await page.open(sent.token)).toMatchObject({ status: 'open', workspaceName: 'Meridian Talent' });
    expect(await applications(person, job)).toHaveLength(0);
  });

  it('Scenario: Sending fails: nothing is stored', async () => {
    const [person, job] = [await applicant(), await newJob()];
    await expect(
      as(AYESHA, (ctx) =>
        intake.createInvitation(ctx, { personId: person, jobId: job }, async () => {
          throw new Error('send failed');
        }),
      ),
    ).rejects.toThrow('send failed');
    expect(await admin.execute(sql`select 1 from intake.job_invitations where person_id = ${person}`)).toHaveLength(0);
  });

  it('Scenario: Accepting joins the ranking once, and only with the consent tick', async () => {
    const [person, job] = [await applicant(), await newJob()];
    const { token, invitationId } = await invite(person, job);
    // SAFETY: mutation check: removed the consent check from accept -> this test failed (accepted with no tick)
    expect(await page.accept(token, false)).toMatchObject({ status: 'open' });
    expect(await applications(person, job)).toHaveLength(0);
    // SAFETY: mutation check: let an answering call past an answered invitation in onOpen -> this test failed
    const both = await Promise.all([page.accept(token, true), page.accept(token, true)]);
    expect(both.map((view) => view.status).toSorted()).toEqual(['accepted', 'used']);
    const [application] = await applications(person, job);
    expect(application?.stage).toBe('new');
    expect(await sources(application?.id ?? '')).toEqual([{ source: 'invited', applicant_consented: true }]);
    expect((await accepted(job)).map((row) => row.payload)).toEqual([
      { applicationId: application?.id, candidateId: person, jobId: job },
    ]);
    expect(await actionsOf(invitationId)).toEqual([
      'application.invite_sent by user',
      'application.invite_accepted by candidate',
    ]);
    expect(await page.open(token)).toEqual({ status: 'used' });
    const trail = await withWorkspace(app, meridian, (tx) =>
      createAudit(app).listForJob(meridian, { jobId: job, resultIds: [] }, { tx }),
    );
    expect(trail.map((entry) => entry.action)).toEqual(['application.invite_sent', 'application.invite_accepted']);
  });

  it('Scenario: An application already there only gains the source; its stage is left', async () => {
    const [person, job] = [await applicant(), await newJob()];
    await invite(person, job).then(({ token }) => page.accept(token, true));
    await admin.execute(
      sql`update intake.application set stage = 'in_pool' where person_id = ${person} and job_id = ${job}`,
    );
    const again = await invite(person, job);
    expect(await page.accept(again.token, true)).toEqual({ status: 'accepted' });
    const rows = await applications(person, job);
    expect(rows.map((r) => r.stage)).toEqual(['in_pool']);
    expect(await sources(rows[0]?.id ?? '')).toHaveLength(2);
  });

  it('Scenario Outline: declined, expired, replaced or closed: no application', async () => {
    const [person, job] = [await applicant(), await newJob()];
    const declined = await invite(person, job);
    expect(await page.decline(declined.token)).toEqual({ status: 'declined' });
    expect(await page.accept(declined.token, true)).toEqual({ status: 'declined' });
    expect(await actionsOf(declined.invitationId)).toContain('application.invite_declined by candidate');

    const replaced = await invite(person, job);
    expect((await as(AYESHA, (ctx) => intake.previewInvitation(ctx, { personId: person, jobId: job }))).replaces).toBe(
      true,
    );
    const current = await invite(person, job);
    expect(await page.accept(replaced.token, true)).toEqual({ status: 'gone' });

    clock = new Date(START.getTime() + 15 * DAY);
    expect(await page.accept(current.token, true)).toEqual({ status: 'expired' });
    clock = START;

    await admin.execute(sql`update jobs.job set stage = 'closed' where id = ${job}`);
    expect(await page.accept(current.token, true)).toEqual({ status: 'closed' });
    await expect(invite(person, job)).rejects.toThrow(/closed/i);
    expect(await applications(person, job)).toHaveLength(0);
  });

  // SAFETY: mutation check: removed leftJob from check() and from onOpen -> this test failed
  it.each(['removed', 'withdrawn'])(
    'refuses a %s application, at preview and between send and accept',
    async (stage) => {
      const [person, job] = [await applicant(), await newJob()];
      await invite(person, job).then(({ token }) => page.accept(token, true));
      const { token } = await invite(person, job);
      await admin.execute(
        stage === 'removed'
          ? sql`update intake.application set stage = 'removed', removed_from_stage = 'new', removed_by = ${AYESHA},
            removed_at = now(), removal_reason = 'wrong_cv' where person_id = ${person} and job_id = ${job}`
          : sql`update intake.application set stage = 'withdrawn' where person_id = ${person} and job_id = ${job}`,
      );
      expect(await page.open(token)).toEqual({ status: 'gone' });
      expect(await page.accept(token, true)).toEqual({ status: 'gone' });
      const [application] = await applications(person, job);
      expect(await sources(application?.id ?? '')).toHaveLength(1);
      const code = { code: `application_${stage}` };
      await expect(invite(person, job)).rejects.toMatchObject(code);
      await expect(
        as(AYESHA, (ctx) => intake.previewInvitation(ctx, { personId: person, jobId: job })),
      ).rejects.toMatchObject(code);
    },
  );

  // SAFETY: mutation check: ignored the insert's result in createInvitation -> this test failed
  it('one preview confirmed twice, at once or later, makes one invitation and sends once', async () => {
    const [person, job] = [await applicant(), await newJob()];
    const { invitationId } = await as(AYESHA, (ctx) => intake.previewInvitation(ctx, { personId: person, jobId: job }));
    let sends = 0;
    const confirm = () =>
      as(AYESHA, (ctx) =>
        intake.createInvitation(ctx, { personId: person, jobId: job, invitationId }, async () => void (sends += 1)),
      );
    const both = await Promise.allSettled([confirm(), confirm()]);
    expect(both.map((result) => result.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    await expect(confirm()).rejects.toMatchObject({ code: 'invitation_already_sent' });
    expect(sends).toBe(1);
    const [made] = both.filter((result) => result.status === 'fulfilled');
    expect(await page.open(made?.value.token ?? '')).toMatchObject({ status: 'open' });
  });

  // The worker's own send path, with its real re-check reads: he has no application on the job yet.
  it('the worker sends the invitation email of someone with no application on the job', async () => {
    const [person, job] = [await applicant(), await newJob()];
    const key = Buffer.alloc(32, 7).toString('base64');
    const { queueEmail } = createNotifications({
      encryptionKey: key,
      origin: 'https://credalent.example',
      synthetic: true,
      now: () => clock,
    });
    let messageId = '';
    await as(AYESHA, (ctx) =>
      intake.createInvitation(ctx, { personId: person, jobId: job }, async ({ invitationId, expiresAt, token }) => {
        ({ messageId } = await queueEmail(ctx, {
          template: 'job-invitation',
          to: 'imran.qureshi@example.com',
          causedBy: invitationId,
          sender: { name: 'Ayesha Perera', shortName: 'Ayesha', email: 'ayesha@example.com', workspace: 'Meridian' },
          candidateId: person,
          jobId: job,
          data: {
            jobTitle: 'QA Automation Engineer',
            message: 'Hi Imran.',
            expiresAt,
            link: `https://credalent.example/invited/${token}`,
            deleteUrl: 'https://credalent.example/l/delete/signed',
          },
        }));
      }),
    );
    const fetch = vi.fn(async () => Response.json({ id: 'acs-1', status: 'Running' }, { status: 202 }));
    const handler = createEmailHandler({
      encryptionKey: key,
      recheck: recheckReads,
      now: () => clock,
      acs: {
        endpoint: 'https://acs-aivera-dev.communication.azure.com',
        senderAddress: 'DoNotReply@credalent.example',
        token: async () => 'test-token',
        fetch,
      },
    });
    const steps = {
      read: <T>(work: (tx: Tx) => Promise<T>) => withWorkspace(app, meridian, work),
      write: <T>(work: (tx: Tx) => Promise<T>) => withWorkspace(app, meridian, work),
    };
    const run = handler.run as (steps: unknown, payload: { messageId: string }) => Promise<void>;
    await run(steps, { messageId });
    expect(fetch).toHaveBeenCalledOnce();
    const [row] = await admin.execute(sql`select status from notifications.message where id = ${messageId}`);
    expect(row).toEqual({ status: 'sent' });
  });

  it('refuses a person who never applied themselves, and one who has since become uncontactable', async () => {
    const job = await newJob();
    const uploaded = await as(AYESHA, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId: first,
        person: {
          displayName: 'Sara Upload',
          identifiers: [{ type: 'email', value: `sara.${++serial}@example.com` }],
          synthetic: true,
        },
        source: 'linkedin',
      }),
    );
    await expect(invite(uploaded.personId, job)).rejects.toMatchObject({ code: 'not_invitable' });
    const person = await applicant();
    const { token } = await invite(person, job);
    barred.add(person);
    expect(await page.accept(token, true)).toEqual({ status: 'gone' });
    await expect(invite(person, job)).rejects.toMatchObject({ code: 'not_invitable' });
    expect(await applications(person, job)).toHaveLength(0);
  });

  it('Scenario: Job-scoped roles are refused, and nothing is stored', async () => {
    const [person, job] = [await applicant(), await newJob()];
    // SAFETY: mutation check: removed p.authorize from check() -> this test failed
    for (const userId of [HANA, INA]) {
      await expect(invite(person, job, userId)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        as(userId, (ctx) => intake.previewInvitation(ctx, { personId: person, jobId: job })),
      ).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(await admin.execute(sql`select 1 from intake.job_invitations where person_id = ${person}`)).toHaveLength(0);
  });

  it('tenancy: another workspace reads none of it, and its id in a token opens nothing', async () => {
    const [person, job] = [await applicant(), await newJob()];
    const { token } = await invite(person, job);
    // SAFETY: mutation check: DISABLE ROW LEVEL SECURITY on intake.job_invitations -> this test failed
    const seen = await withWorkspace(app, demo, (tx) => tx.execute(sql`select 1 from intake.job_invitations`));
    expect(seen).toHaveLength(0);
    expect(await page.accept(`${demo}_${token.slice(37)}`, true)).toEqual({ status: 'gone' });
    expect(await page.open('not-a-token')).toEqual({ status: 'gone' });
    await expect(
      as(ALEX, (ctx) => intake.previewInvitation(ctx, { personId: person, jobId: job }), demo),
    ).rejects.toMatchObject({ code: 'job_not_found' });
    expect(await applications(person, job)).toHaveLength(0);
  });

  // SAFETY: mutation check: dropped the release from accept -> this test failed (held for good, nothing queued)
  it('a person held since their arrival is released by accepting: picked, so read and mapped, audited last', async () => {
    const person = await applicant();
    const email = `imran.${serial}@example.com`;
    const job = await newJob();
    const held = async (jobId: string) =>
      (
        await admin.execute(sql`select held from intake.application where person_id = ${person} and job_id = ${jobId}`)
      )[0];
    expect(await held(first)).toEqual({ held: true });
    // Already on the job too, held from an arrival: the same release reaches it.
    await as(AYESHA, (ctx) =>
      intake.receiveCareersApplication(ctx, {
        jobId: job,
        applyKey: crypto.randomUUID(),
        applicantConsented: true,
        applicant: { displayName: 'Imran Qureshi', email, synthetic: true },
      }),
    );
    expect(await held(job)).toEqual({ held: true });
    const { token } = await invite(person, job);
    expect(await page.accept(token, true)).toEqual({ status: 'accepted' });
    expect(await held(job)).toEqual({ held: false });
    expect(await held(first)).toEqual({ held: true });
    expect(await accepted(job)).toHaveLength(1);
    const [last] = await admin.execute(
      sql`select action, actor_type from audit.entry where workspace_id = ${meridian} order by seq desc limit 1`,
    );
    expect(last).toEqual({ action: 'application.released', actor_type: 'candidate' });
  });

  it('erasing a person deletes their invitations', async () => {
    const [person, job] = [await applicant(), await newJob()];
    await invite(person, job);
    const counts = await withWorkspace(app, meridian, (tx) => personErasure.erase(tx, meridian, person));
    expect(counts).toMatchObject({ job_invitations: 1 });
  });
});
