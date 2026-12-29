import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db, type Tx } from '@credalent/db';
import { createApiKeys, supportApiKeysAsSystem } from '@credalent/identity/composition';
import { supportRoundsAsSystem, supportTeamsAsSystem } from '@credalent/interviews/composition';
import { createJobs, supportGuidesAsSystem, supportJobsAsSystem } from '@credalent/jobs/composition';
import { closeNotifications, storeNotification, supportDeliveriesAsSystem } from '@credalent/notifications/composition';
import { createSupport, supportErrorContextAsSystem } from '@credalent/support/composition';
import {
  ForbiddenError,
  SecondFactorRequiredError,
  SupportAccessError,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import {
  createSupportAccess,
  createSupportAccessSweep,
  createWorkspaces,
  supportClientsAsSystem,
  supportInvitationsAsSystem,
  supportMembersAsSystem,
  supportSettingsAsSystem,
  accessRequestWaitsAsSystem,
  type SupportAccessContract,
} from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P5-060, ADR-030: time-limited support access, against real PostgreSQL as the non-owner aivera_app role under the
// tenant policies. Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const OMAR = '0190d4a2-0000-7000-8000-00000000c0a1'; // Omar Agency, admin of Gulf Talent Partners
const LAYLA = '0190d4a2-0000-7000-8000-00000000c0a2'; // Layla Haddad, recruiter
const HUDA = '0190d4a2-0000-7000-8000-00000000c0a4'; // Huda Client, hiring owner
const TARIQ = '0190d4a2-0000-7000-8000-00000000c0b1'; // Tariq Agency, admin of Harbour Talent
const PIA = '0190d4a2-0000-7000-8000-00000000c0f1'; // operator
const THEO = '0190d4a2-0000-7000-8000-00000000c0f2'; // operator, also an admin of Gulf Talent Partners

/** 21 Nov 2026, 09:12 Gulf time, as the ticket's background. */
const ASKED = new Date('2026-11-21T09:12:00+04:00');
const HOUR = 60 * 60_000;
const after = (hours: number, ms = 0) => new Date(ASKED.getTime() + hours * HOUR + ms);
let now = ASKED;
const clock = () => now;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let access: SupportAccessContract;
let gulf: string;
let harbour: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const rows = async (query: ReturnType<typeof sql>) => [...(await admin.execute<Record<string, unknown>>(query))];
const entries = (workspaceId = gulf) =>
  rows(sql`select action, actor_type, actor_id, note from audit.entry
    where workspace_id = ${workspaceId} and action like 'support_access.%' order by seq`);
const platform = () =>
  rows(sql`select action, actor_id, note from audit.platform_entry
    where action like 'support_access.%' order by id`);
const openRows = () =>
  rows(sql`select user_id, kind, closed_at from notifications.notification where subject = 'support_access'`);

const as = <T>(
  userId: string,
  fn: (ctx: WorkspaceContext) => Promise<T>,
  { workspaceId = gulf, secondFactor = true } = {},
) => workspaces.withWorkspace({ userId, secondFactor }, workspaceId, fn);

const ask = (operatorId = PIA, reason = 'Ticket 4418: email not delivered', workspaceId = gulf) =>
  access.console.askAccess({ operatorId, workspaceId, reason });
const approve = (id: string, userId = OMAR, options = {}) =>
  as(userId, (ctx) => access.member.approve(ctx, id), options);
/** A read as the operator, which only their own grant in force opens. */
const readAs = (operatorId = PIA, workspaceId = gulf) =>
  access.console.readUnderGrant({ operatorId, workspaceId, section: 'settings' }, async (_tx, grant) => grant);
const grantedUntil = (userId = LAYLA) => as(userId, (ctx) => access.member.grantedUntil(ctx));
const code = (name: SupportAccessError['code']) => new SupportAccessError(name);

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 5 });
  audit = createAudit(app, clock);
  workspaces = createWorkspaces(app, audit, clock);
  access = createSupportAccess(app, audit, {
    isOperator: async (userId) => userId === PIA || userId === THEO,
    hooks: {
      asked: (tx, request, userIds) =>
        storeNotification(
          { tx, workspaceId: request.workspaceId },
          { userIds, subject: 'support_access', groupKey: `support_access:${request.id}`, refId: request.id, at: now },
        ),
      closed: (tx, request) =>
        closeNotifications(
          { tx, workspaceId: request.workspaceId },
          { subject: 'support_access', refId: request.id, at: now },
        ),
    },
    now: clock,
  });
  const create = async (name: string, creator: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'several',
        synthetic: true,
        creatorUserId: creator,
      })
    ).id;
  gulf = await create('Gulf Talent Partners', OMAR);
  harbour = await create('Harbour Talent', TARIQ);
  for (const [userId, role] of [
    [LAYLA, 'recruiter'],
    [HUDA, 'hiring_owner'],
    [THEO, 'admin'],
  ] as const)
    await withWorkspace(app, gulf, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${gulf}, ${userId}, ${role}, 'active')`,
      ),
    );
});

afterAll(async () => {
  await app.$client.end();
  await admin.$client.end();
  await container.stop();
});

beforeEach(async () => {
  now = ASKED;
  await admin.execute(sql`truncate workspaces.support_access, notifications.notification cascade`);
  // The audit logs are append-only: each test counts what it adds.
});

/** What a step adds to the workspace's log and the platform's. */
async function added(step: () => Promise<unknown>) {
  const [before, platformBefore] = [(await entries()).length, (await platform()).length];
  await step();
  return {
    workspace: (await entries()).slice(before),
    platform: (await platform()).slice(platformBefore),
  };
}

/** What a workspace's transaction reads of the table with no filter of its own. */
const seen = (workspaceId: string) =>
  withWorkspace(app, workspaceId, async (tx) => [...(await tx.execute(sql`select id from workspaces.support_access`))]);

describe('Feature: Ask a workspace admin for time-limited support access', () => {
  it('records the request with its reason in both logs, tells the admins and grants nothing', async () => {
    const logs = await added(() => ask());
    expect(logs.workspace).toEqual([
      {
        action: 'support_access.requested',
        actor_type: 'operator',
        actor_id: PIA,
        note: 'Ticket 4418: email not delivered',
      },
    ]);
    expect(logs.platform).toEqual([
      { action: 'support_access.requested', actor_id: PIA, note: 'Ticket 4418: email not delivered' },
    ]);
    expect((await openRows()).map((r) => [r['user_id'], r['kind'], r['closed_at']]).toSorted()).toEqual([
      [OMAR, 'needs_you', null],
      [THEO, 'needs_you', null],
    ]);
    await expect(readAs()).rejects.toEqual(code('not_open'));
    await expect(grantedUntil()).resolves.toBeNull();
  });

  it('needs a reason, and keeps one open request per workspace, also when two operators ask at once', async () => {
    await expect(ask(PIA, '   ')).rejects.toEqual(code('reason_required'));
    expect(await openRows()).toEqual([]);
    const both = await Promise.allSettled([ask(PIA), ask(THEO)]);
    expect(both.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect(both.find((r) => r.status === 'rejected')).toMatchObject({ reason: code('already_open') });
    await expect(ask()).rejects.toEqual(code('already_open'));
    await expect(rows(sql`select status from workspaces.support_access`)).resolves.toEqual([{ status: 'requested' }]);
    await expect(ask(PIA, 'Another workspace', harbour)).resolves.toMatchObject({ status: 'requested' });
  });

  it('is approved by the admin, ends by itself after 24 hours and the end is audited once', async () => {
    const { id } = await ask();
    now = after(0, 8 * 60_000);
    const approved = now;
    const logs = await added(() => approve(id));
    expect(logs.workspace).toMatchObject([{ action: 'support_access.approved', actor_type: 'user', actor_id: OMAR }]);
    expect(logs.platform).toMatchObject([{ action: 'support_access.approved', actor_id: OMAR }]);
    expect((await openRows()).every((r) => r['closed_at'] !== null)).toBe(true);
    const end = new Date(approved.getTime() + 24 * HOUR);
    for (const userId of [OMAR, LAYLA, HUDA]) await expect(grantedUntil(userId)).resolves.toEqual(end);

    now = new Date(end.getTime() - 1);
    await expect(readAs()).resolves.toMatchObject({ id, expiresAt: end });
    // SAFETY: mutation check: `now < access.expiresAt` changed to `<=` in domain/supportAccess.ts -> this test failed
    now = end;
    const ended = await added(async () => {
      const found = await Promise.allSettled([readAs(), readAs()]);
      expect(found).toMatchObject([{ status: 'rejected' }, { status: 'rejected' }]);
      await access.sweep(gulf);
    });
    expect(ended.workspace).toMatchObject([{ action: 'support_access.expired', actor_type: 'system' }]);
    expect(ended.platform).toMatchObject([{ action: 'support_access.expired', actor_id: PIA }]);
    await expect(grantedUntil()).resolves.toBeNull();
    await expect(rows(sql`select status, ended_by, ended_at from workspaces.support_access`)).resolves.toMatchObject([
      { status: 'ended', ended_by: null },
    ]);
  });

  it.each([
    ['refuses it', 'refused', 'support_access.refused'],
    ['ends it early', 'ended', 'support_access.ended'],
  ] as const)('the admin %s, on the record', async (_what, status, action) => {
    const { id } = await ask();
    if (status === 'ended') await approve(id);
    const logs = await added(() =>
      as(OMAR, (ctx) => (status === 'ended' ? access.member.end(ctx, id) : access.member.refuse(ctx, id))),
    );
    expect(logs.workspace).toMatchObject([{ action, actor_type: 'user', actor_id: OMAR }]);
    expect(logs.platform).toMatchObject([{ action, actor_id: OMAR }]);
    await expect(readAs()).rejects.toEqual(code('not_open'));
    await expect(access.console.currentAccess(gulf)).resolves.toMatchObject({ access: { status } });
    // Over is over: a second click changes and records nothing.
    const again = await added(() => expect(approve(id)).rejects.toEqual(code('not_open')));
    expect(again).toEqual({ workspace: [], platform: [] });
  });

  it('lapses when nobody answers in 24 hours, found by the worker pass, once', async () => {
    const { id } = await ask();
    now = after(24);
    const sweep = createSupportAccessSweep({
      db: app,
      audit,
      workspaceIds: async () => [gulf, harbour],
      closed: (tx, request) =>
        closeNotifications(
          { tx, workspaceId: request.workspaceId },
          { subject: 'support_access', refId: request.id, at: now },
        ),
      now: clock,
    });
    const logs = await added(async () => {
      await expect(sweep()).resolves.toEqual({ failed: 0 });
      await sweep();
    });
    expect(logs.workspace).toMatchObject([{ action: 'support_access.lapsed', actor_type: 'system' }]);
    expect((await openRows()).every((r) => r['closed_at'] !== null)).toBe(true);
    await expect(approve(id)).rejects.toEqual(code('not_open'));
    // Asking again is open.
    await expect(ask()).resolves.toMatchObject({ status: 'requested' });
  });

  it('the operator who asked takes it back; another operator cannot', async () => {
    await ask();
    await expect(access.console.takeBackAccess({ operatorId: THEO, workspaceId: gulf })).rejects.toEqual(
      code('not_open'),
    );
    const logs = await added(() => access.console.takeBackAccess({ operatorId: PIA, workspaceId: gulf }));
    expect(logs.workspace).toMatchObject([{ action: 'support_access.withdrawn', actor_type: 'operator' }]);
    expect((await openRows()).every((r) => r['closed_at'] !== null)).toBe(true);
  });

  it('only an admin with a second factor answers, never an operator, never another workspace', async () => {
    const { id } = await ask();
    const logs = await added(async () => {
      // SAFETY: mutation check: `support_access.approve` given to recruiters too in domain/permissions.ts -> this failed
      for (const userId of [LAYLA, HUDA]) await expect(approve(id, userId)).rejects.toBeInstanceOf(ForbiddenError);
      // SAFETY: mutation check: `authorize(ctx, 'support_access.approve')` removed from `approve` -> this test failed
      await expect(approve(id, OMAR, { secondFactor: false })).rejects.toBeInstanceOf(SecondFactorRequiredError);
      // SAFETY: mutation check: the `isOperator` condition removed from `answer` -> this test failed
      await expect(approve(id, THEO)).rejects.toEqual(code('operator_cannot_answer'));
      // Another workspace's admin: the request is not there (404).
      await expect(approve(id, TARIQ, { workspaceId: harbour })).rejects.toEqual(code('not_found'));
      await expect(as(LAYLA, (ctx) => access.member.view(ctx))).rejects.toBeInstanceOf(ForbiddenError);
    });
    expect(logs).toEqual({ workspace: [], platform: [] });
    await expect(rows(sql`select status from workspaces.support_access`)).resolves.toEqual([{ status: 'requested' }]);
    // Reading what waits needs no second factor; answering does.
    await expect(as(OMAR, (ctx) => access.member.view(ctx), { secondFactor: false })).resolves.toMatchObject({ id });
  });

  // AIV-P2-037: its admins are locked out, so a grant still in force must read nothing.
  // SAFETY: mutation check: removed the status check from `readUnderGrant` -> this test failed (it read)
  it('reads nothing while the workspace is suspended, and nobody answers there', async () => {
    const { id } = await ask();
    await approve(id);
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${gulf}`);
    try {
      const read = vi.fn();
      await expect(
        access.console.readUnderGrant({ operatorId: PIA, workspaceId: gulf, section: 'jobs' }, read),
      ).rejects.toEqual(code('not_open'));
      expect(read).not.toHaveBeenCalled();
      await expect(as(OMAR, (ctx) => access.member.end(ctx, id))).rejects.toBeInstanceOf(ForbiddenError);
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${gulf}`);
    }
    await as(OMAR, (ctx) => access.member.end(ctx, id));
  });

  it('cannot be asked of a suspended workspace, whose admin could not approve', async () => {
    await admin.execute(sql`update workspaces.workspace set status = 'suspended' where id = ${gulf}`);
    try {
      await expect(ask()).rejects.toEqual(code('not_available'));
      await expect(access.console.currentAccess(gulf)).resolves.toMatchObject({ canAsk: false });
    } finally {
      await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${gulf}`);
    }
  });

  // What the worker re-checks when a held access email comes due.
  it('a held email waits only while the request does and its member is an admin', async () => {
    const { id } = await ask();
    const waits = (userId: string) =>
      withWorkspace(app, gulf, (tx) => accessRequestWaitsAsSystem(tx, gulf, id, userId, now));
    await expect(waits(OMAR)).resolves.toBe(true);
    await expect(waits(LAYLA)).resolves.toBe(false);
    now = after(24);
    await expect(waits(OMAR)).resolves.toBe(false);
    now = ASKED;
    await access.console.takeBackAccess({ operatorId: PIA, workspaceId: gulf });
    await expect(waits(OMAR)).resolves.toBe(false);
  });

  it('goes with a purged demo workspace', async () => {
    const demo = await workspaces.createWorkspace({
      name: 'Demo Hiring Co',
      company: 'Demo Hiring Co',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: TARIQ,
    });
    await ask(PIA, 'Ticket 4418', demo.id);
    await as(TARIQ, (ctx) => workspaces.purgeSyntheticWorkspace(ctx), { workspaceId: demo.id });
    await expect(rows(sql`select id from workspaces.support_access where workspace_id = ${demo.id}`)).resolves.toEqual(
      [],
    );
  });

  it('is invisible to another workspace also with the repository filter removed', async () => {
    await ask();
    await expect(seen(gulf)).resolves.toHaveLength(1);
    // SAFETY: mutation check: `alter table workspaces.support_access disable row level security` before this read
    // -> this test failed
    await expect(seen(harbour)).resolves.toEqual([]);
  });
});

const approved = async () => {
  const { id } = await ask();
  await approve(id);
};

/** The newest read on the record in one of the two logs. */
const lastRead = async (table: 'entry' | 'platform_entry') =>
  (
    await rows(sql`select action, actor_id, after from ${sql.identifier('audit')}.${sql.identifier(table)}
      where action = 'support_access.read' order by id desc limit 1`)
  )[0];

// A synthetic candidate with an application, a score, a decision and its email: none of it may come out of a read.
const SARA = {
  id: '0190d4a2-0000-7000-8000-00000000ca01',
  application: '0190d4a2-0000-7000-8000-00000000ca02',
  result: '0190d4a2-0000-7000-8000-00000000ca03',
  name: 'Sara Al Qahtani',
  email: 'sara@example.com',
  note: 'Synthetic decision note.',
};

async function seedCandidate(jobId: string) {
  const at = ASKED.toISOString();
  const pack = crypto.randomUUID();
  await admin.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic,
    created_at) values (${SARA.id}, ${gulf}, ${SARA.name}, ${`{${SARA.email}}`}, '{}', true, ${at})`);
  await admin.execute(sql`insert into intake.application (id, workspace_id, person_id, job_id, stage, received_at)
    values (${SARA.application}, ${gulf}, ${SARA.id}, ${jobId}, 'round2_shortlist', ${at})`);
  await admin.execute(sql`insert into assessment.result (id, workspace_id, candidate_id, job_id, rubric_version_id,
    backed_score, upper_bound, meets_need, competency_count, missing_critical, confidence, competencies, assessed_at)
    values (${SARA.result}, ${gulf}, ${SARA.id}, ${jobId}, ${crypto.randomUUID()}, 0, 87, 0, 2, '[]'::jsonb, 'Low',
    ${JSON.stringify([{ proven: { level: 0, itemIds: [] }, claimItemIds: ['synthetic-claim'] }])}::jsonb, ${at})`);
  await admin.execute(sql`insert into decisions.pack (id, workspace_id, job_id, rubric_version_id, name, prepared_by,
    prepared_at, status) values (${pack}, ${gulf}, ${jobId}, ${crypto.randomUUID()}, 'Synthetic pack', ${OMAR}, ${at},
    'decided')`);
  await admin.execute(sql`insert into decisions.pack_member (workspace_id, pack_id, candidate_id, assessment_id,
    backed_score, upper_bound, position) values (${gulf}, ${pack}, ${SARA.id}, ${SARA.result}, 73, 87, 1)`);
  await admin.execute(sql`insert into decisions.decision (workspace_id, pack_id, candidate_id, decision, decided_by,
    decided_at, note) values (${gulf}, ${pack}, ${SARA.id}, 'advance', ${OMAR}, ${at}, ${SARA.note})`);
  for (const [template, status] of [
    ['decision-advance', 'sent'],
    ['decision-not-advanced', 'sent'],
    ['evidence-request-reminder', 'held'],
  ])
    await admin.execute(sql`insert into notifications.message (id, workspace_id, template, recipient_hash, sealed,
      status, caused_by, candidate_id, created_at) values (gen_random_uuid(), ${gulf}, ${template},
      'synthetic-recipient-hash', 'sealed', ${status}, gen_random_uuid(), ${SARA.id}, ${at})`);
}

/** The same access with one thing changed, to reach what the normal one cannot. */
const variant = (over: { audit?: AuditContract; now?: () => Date }) =>
  createSupportAccess(app, over.audit ?? audit, {
    isOperator: async () => false,
    hooks: {},
    now: over.now ?? clock,
  });

describe('Feature: Read a workspace’s setup during approved support access (AIV-P5-083)', () => {
  let jobId: string;
  let requestId: string;

  beforeAll(async () => {
    const jobs = createJobs(workspaces, audit, clock);
    jobId = (
      await as(OMAR, (ctx) =>
        jobs.createJob(ctx, {
          title: 'Senior AI Engineer',
          jobType: 'ai_llm_engineering',
          description: 'Senior AI Engineer, synthetic demo job.',
          synthetic: true,
        }),
      )
    ).id;
    await admin.execute(sql`insert into jobs.rubric_version (id, workspace_id, job_id, version, status,
      success_statement, created_by, created_at, approved_by, approved_at) values (gen_random_uuid(), ${gulf}, ${jobId},
      7, 'approved', 'Synthetic success statement.', ${OMAR}, now(), ${OMAR}, now())`);
    await as(OMAR, (ctx) => createApiKeys(app).create(gulf, OMAR, 'Job board', ctx));
    await admin.execute(sql`insert into workspaces.invitation (id, workspace_id, email, role, token_hash, invited_by,
      expires_at) values (gen_random_uuid(), ${gulf}, 'rana@example.com', 'recruiter', 'synthetic-hash', ${OMAR},
      ${after(72).toISOString()})`);
    await admin.execute(sql`insert into interviews.teams_connections (workspace_id, user_id, tenant_id, object_id,
      organisation, sealed_refresh_token, connected_at) values (${gulf}, ${LAYLA}, gen_random_uuid(),
      gen_random_uuid(), 'Gulf Talent Partners', 'sealed', now())`);
    await admin.execute(sql`insert into notifications.message (id, workspace_id, template, recipient_hash, sealed,
      status, caused_by, created_at) values (gen_random_uuid(), ${gulf}, 'member-invitation', 'synthetic-recipient-hash',
      'sealed', 'bounced', gen_random_uuid(), now())`);
    await admin.execute(sql`insert into workspaces.client (id, workspace_id, name) values (gen_random_uuid(), ${gulf},
      'Falcon Pay')`);
    await seedCandidate(jobId);
    const support = createSupport(workspaces, audit, clock);
    requestId = (
      await as(LAYLA, (ctx) =>
        support.create(ctx, {
          requestKey: crypto.randomUUID(),
          subject: 'broken',
          title: 'Cannot open any job',
          text: 'Synthetic: the jobs page stays empty.',
          stuck: 'stuck',
          context: { page: '/app/jobs', errorReference: 'a1b2-c3d4' },
        }),
      )
    ).id;
  });

  const READS = {
    settings: (tx: Tx) => supportSettingsAsSystem(tx, gulf).then((row) => [row]),
    members: (tx: Tx) => supportMembersAsSystem(tx, gulf),
    invitations: (tx: Tx) => supportInvitationsAsSystem(tx, gulf, now),
    clients: (tx: Tx) => supportClientsAsSystem(tx, gulf),
    jobs: (tx: Tx) => supportJobsAsSystem(tx, gulf),
    guides: (tx: Tx) => supportGuidesAsSystem(tx, gulf),
    rounds: (tx: Tx) => supportRoundsAsSystem(tx, gulf),
    teams: (tx: Tx) => supportTeamsAsSystem(tx, gulf),
    apiKeys: (tx: Tx) => supportApiKeysAsSystem(tx, gulf),
    emails: (tx: Tx) => supportDeliveriesAsSystem(tx, gulf),
    errors: (tx: Tx) => supportErrorContextAsSystem(tx, gulf, requestId).then((row) => (row ? [row] : [])),
  };

  // The exact keys: a new field in any read fails here, so it is readable only once someone says so (ADR-030 point 3).
  const KEYS: Record<keyof typeof READS, string[]> = {
    clients: ['id', 'name'],
    settings: [
      'accent',
      'brandColor',
      'candidateFeedbackEnabled',
      'clientShareLinkDays',
      'connectorEnabled',
      'evidenceFollowUpAfterDays',
      'evidenceFollowUpMax',
      'evidencePortalLinkDays',
      'hasLogo',
      'hiringFocus',
      'invitationDays',
      'mergeUndoDays',
      'monthlyCloseTarget',
      'name',
      'pilotPassLinePercent',
      'scorecardReminderMax',
      'sessionIdleHours',
      'sessionMaxDays',
      'teamsTranscripts',
      'timeZone',
      'type',
      'workWeek',
    ],
    members: ['clientIds', 'jobIds', 'role', 'status', 'userId'],
    invitations: ['createdAt', 'email', 'expiresAt', 'name', 'role'],
    jobs: ['clientId', 'description', 'hiringOwnerUserId', 'id', 'published', 'publishedAt', 'stage', 'title'],
    guides: ['approvedAt', 'approvedBy', 'jobId', 'status', 'version'],
    rounds: ['format', 'name', 'number'],
    teams: ['connectedAt', 'organisation', 'userId'],
    apiKeys: ['createdAt', 'lastUsedAt', 'name'],
    emails: ['at', 'messageId', 'sentAt', 'status', 'template'],
    errors: ['errorReference', 'jobId', 'page'],
  };

  it('returns exactly the listed fields of each read, and none of a guide’s content or a recipient', async () => {
    await approved();
    const found = await access.console.readUnderGrant(
      { operatorId: PIA, workspaceId: gulf, section: 'settings' },
      async (tx) => {
        const out: Record<string, object[]> = {};
        for (const [name, read] of Object.entries(READS)) out[name] = await read(tx);
        return out;
      },
    );
    for (const [name, keys] of Object.entries(KEYS)) {
      expect(found[name]?.length, name).toBeGreaterThan(0);
      for (const row of found[name] ?? []) expect([name, Object.keys(row).toSorted()]).toEqual([name, keys]);
    }
    expect(JSON.stringify(found)).not.toMatch(/success statement|synthetic-recipient-hash|synthetic-hash|sealed/);
  });

  const everyRead = () =>
    access.console.readUnderGrant({ operatorId: PIA, workspaceId: gulf, section: 'settings' }, async (tx) => {
      const out: Record<string, object[]> = {};
      for (const [name, read] of Object.entries(READS)) out[name] = await read(tx);
      return out;
    });

  it('holds nothing of a candidate in any answer: no name, contact, id, score or decision', async () => {
    await approved();
    const leaves = (value: unknown): unknown[] =>
      value && typeof value === 'object' && !(value instanceof Date) ? Object.values(value).flatMap(leaves) : [value];
    const found = await everyRead();
    const values = leaves(found);
    for (const secret of [73, 87]) expect(values).not.toContain(secret);
    expect(JSON.stringify(values)).not.toMatch(
      new RegExp(
        [SARA.id, SARA.application, SARA.result, SARA.name, SARA.email, SARA.note, 'advance', 'shortlist'].join('|'),
      ),
    );
    // SAFETY: mutation check: `shownAs(row.template)` replaced by `row.template` -> this test failed
    expect(found['emails']?.map((row) => (row as { template: string }).template).toSorted()).toEqual([
      'candidate-email',
      'candidate-email',
      'member-invitation',
    ]);
  });

  it('puts every read on the record in both logs, with the section and ids only', async () => {
    await approved();
    await access.console.readUnderGrant({ operatorId: PIA, workspaceId: gulf, section: 'members' }, async () => null);
    const entry = { action: 'support_access.read', actor_id: PIA, after: { section: 'members' } };
    await expect(lastRead('entry')).resolves.toEqual(entry);
    await expect(lastRead('platform_entry')).resolves.toEqual(entry);
  });

  // SAFETY: mutation check: `grant?.status !== 'approved'` removed from `readUnderGrant` -> the "only asked for" case
  // failed
  it.each(['only asked for', 'refused', 'ended by the admin', '24 hours old, to the second'])(
    'reads nothing when the access is %s',
    async (state) => {
      const { id } = await ask();
      if (state === 'refused') await as(OMAR, (ctx) => access.member.refuse(ctx, id));
      if (state === 'ended by the admin') {
        await approve(id);
        await as(OMAR, (ctx) => access.member.end(ctx, id));
      }
      if (state === '24 hours old, to the second') {
        await approve(id);
        now = after(24);
      }
      const read = vi.fn();
      await expect(
        access.console.readUnderGrant({ operatorId: PIA, workspaceId: gulf, section: 'jobs' }, read),
      ).rejects.toEqual(code('not_open'));
      expect(read).not.toHaveBeenCalled();
    },
  );

  // SAFETY: mutation check: `!isOpen(grant, now())` removed from `readUnderGrant` -> this test failed
  it('reads nothing when the grant runs out between the settling of it and the read', async () => {
    await approved();
    const ticks = [ASKED];
    const read = vi.fn();
    const late = variant({ now: () => ticks.shift() ?? after(24) });
    await expect(
      late.console.readUnderGrant({ operatorId: PIA, workspaceId: gulf, section: 'jobs' }, read),
    ).rejects.toEqual(code('not_open'));
    expect(read).not.toHaveBeenCalled();
  });

  it('gives no answer when the read cannot be put on the record', async () => {
    await approved();
    const failing = variant({ audit: { ...audit, record: () => Promise.reject(new Error('audit is down')) } });
    await expect(
      failing.console.readUnderGrant({ operatorId: PIA, workspaceId: gulf, section: 'jobs' }, async () => 'setup'),
    ).rejects.toThrow('audit is down');
  });

  // SAFETY: mutation check: `query.for(hold)` replaced by `query` in the store -> this test failed
  it('holds the grant while it reads: ending access waits for the read to finish', async () => {
    const { id } = await ask();
    await approve(id);
    const reading = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const order: string[] = [];
    const read = access.console
      .readUnderGrant({ operatorId: PIA, workspaceId: gulf, section: 'jobs' }, async () => {
        reading.resolve();
        await finish.promise;
      })
      .then(() => order.push('read'));
    await reading.promise;
    const end = as(OMAR, (ctx) => access.member.end(ctx, id)).then(() => order.push('ended'));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(order).toEqual([]);
    finish.resolve();
    await Promise.all([read, end]);
    expect(order).toEqual(['read', 'ended']);
  });

  it('gives an operator nothing on a colleague’s grant, nor on a grant for another workspace', async () => {
    await approved();
    const read = vi.fn();
    const attempt = (operatorId: string, workspaceId: string) =>
      access.console.readUnderGrant({ operatorId, workspaceId, section: 'jobs' }, read);
    // SAFETY: mutation check: `grant.operatorId !== input.operatorId` removed from `readUnderGrant` -> this test failed
    await expect(attempt(THEO, gulf)).rejects.toEqual(code('not_open'));
    await expect(attempt(PIA, harbour)).rejects.toEqual(code('not_open'));
    expect(read).not.toHaveBeenCalled();
  });

  it('gives no way to change anything: the operator is still no member', async () => {
    await approved();
    const write = vi.fn(async () => {});
    await expect(workspaces.withWorkspace({ userId: PIA }, gulf, write)).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: row-level security disabled on notifications.message -> this test failed
  it('has row-level security behind each read’s filter: another workspace’s scope returns no row', async () => {
    const tables = [
      'workspaces.invitation',
      'jobs.job',
      'jobs.rubric_version',
      'interviews.teams_connections',
      'identity.api_key',
      'notifications.message',
      'support.request',
    ];
    for (const table of tables) {
      const count = (workspaceId: string) =>
        withWorkspace(app, workspaceId, async (tx) => {
          await tx.execute(sql`select set_config('app.job_scope', 'all', true)`);
          const [row] = await tx.execute<{ n: number }>(
            sql`select count(*)::int as n from ${sql.raw(table)} where workspace_id = ${gulf}`,
          );
          return row?.n;
        });
      await expect(count(gulf), table).resolves.toBeGreaterThan(0);
      await expect(count(harbour), table).resolves.toBe(0);
    }
  });
});
