import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, type Db } from '@credalent/db';
import { createListingModeration, createSkillReview } from '@credalent/jobs/composition';
import { createOperatorBellMail } from '@credalent/notifications/composition';
import type {
  ApprovalsContract,
  BellSettingsContract,
  BellSources,
  OperatorRole,
  OperatorTeamContract,
} from '@credalent/ops';
import {
  bellEmailSweep,
  createApprovals,
  createBellSettings,
  createOperatorTeam,
  readBell,
} from '@credalent/ops/composition';
import type { SupportConsole, SupportContract } from '@credalent/support';
import { createSupport, createSupportConsole, openSupportRequests } from '@credalent/support/composition';
import type { WorkspaceDirectory, WorkspacesContract } from '@credalent/workspaces';
import { activeMemberAsSystem, createWorkspaceDirectory, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// AIV-P2-230, AIV-P2-231 (ADR-028 point 11): the operator bell and its emails over the real reads, as the non-owner
// aivera_app role. Synthetic cast only (personas.md). Nothing is sent: an email here is a queued row.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const PIA = user(9);
const THEO = user(10);
const RANIA = user(20);
const LAYLA = user(30);
const PIA_EMAIL = 'pia.platform@example.com';
const THEO_EMAIL = 'theo.platform@example.com';
const RANIA_EMAIL = 'rania.k@example.com';
/** Tuesday 09:30 in Dubai: support is open, and it is not the summary's quarter of an hour. */
const START = new Date('2026-12-29T05:30:00.000Z');
const MINUTE = 60_000;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let directory: WorkspaceDirectory;
let support: SupportContract;
let supportDesk: SupportConsole;
let team: OperatorTeamContract;
let approvals: ApprovalsContract;
let settings: BellSettingsContract;
let now: Date;
let demo: string;
let waiting: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const later = (minutes: number) => (now = new Date(now.getTime() + minutes * MINUTE));

const sources = (): BellSources => ({
  workspaces: () => directory.listForBell(),
  requests: () => approvals.waiting(),
  support: () => openSupportRequests(app),
  listings: () => createListingModeration(app, audit).flaggedEverywhere(),
  skills: async () => {
    const pending = await createSkillReview(app, audit).listPending();
    return { count: pending.length, oldest: pending[0]?.proposedAt ?? null };
  },
  evaluations: async () => [],
  entries: (actions, since) => audit.listPlatformNews(actions, since),
});
const read = (over: Partial<BellSources> = {}, billing = true) =>
  readBell({ sources: { ...sources(), ...over }, billing, onFailed: () => undefined, now: () => now });
const needs = async (role: OperatorRole, userId = PIA) =>
  (await read().needsYou({ userId, role })).items.map((i) => i.kind);
const news = async (role: OperatorRole, userId = PIA, billing = true) =>
  (await read({}, billing).goodToKnow({ userId, role })).items.map((i) => i.what);

const ask = () =>
  workspaces.withWorkspace({ userId: LAYLA }, demo, (ctx) =>
    support.create(ctx, {
      requestKey: crypto.randomUUID(),
      subject: 'broken',
      title: 'Synthetic title nobody may see in the bell',
      text: 'Synthetic words nobody may see in the bell.',
      stuck: 'slow',
    }),
  );
const suspend = (actorId: string) =>
  approvals.ask({
    actorId,
    action: 'workspaces.suspend',
    input: { workspaceId: demo, change: 'suspend', reason: 'Synthetic reason nobody may see in the bell' },
  });

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  // Each test starts with an empty log; that it is append-only is proven in the audit module's own tests.
  await admin.execute(sql`alter table audit.platform_entry disable trigger all`);
  app = createDb(urlFor('aivera_app'), { max: 5 });
  const clock = () => now;
  now = START;
  audit = createAudit(app, clock);
  workspaces = createWorkspaces(app, audit);
  directory = createWorkspaceDirectory(app);
  support = createSupport(workspaces, audit, clock);
  supportDesk = createSupportConsole(app, audit, {
    isActiveMember: activeMemberAsSystem,
    onCandidateReply: async () => undefined,
    onTeamReply: async () => undefined,
    now: clock,
  });
  const ports = { configuredOwners: () => new Set([PIA_EMAIL, THEO_EMAIL]), now: clock };
  team = createOperatorTeam(app, audit, ports);
  approvals = createApprovals(app, audit, ports);
  settings = createBellSettings(app, audit);
  const create = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'several', synthetic: true, creatorUserId }))
      .id;
  demo = await create('Demo Hiring Co', LAYLA);
  waiting = await create('Nadia Freelance', user(31));
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  now = START;
  await admin.$client.unsafe(`
    truncate ops.operator, ops.operator_bell, ops.approval_request, support.request_index, jobs.skill_proposal,
      notifications.message cascade;
    delete from audit.platform_entry;
    delete from jobs.public_job;
    update workspaces.workspace set status = 'active', trial_ends_on = null, created_at = '${START.toISOString()}'`);
  await team.signedIn({ email: PIA_EMAIL, userId: PIA, mfaAt: now });
  await team.signedIn({ email: THEO_EMAIL, userId: THEO, mfaAt: now });
});

const pending = () =>
  admin.execute(sql`update workspaces.workspace set status = 'pending_approval' where id = ${waiting}`);
/** A published listing a rule flags, in Demo Hiring Co. */
async function flagged() {
  const id = crypto.randomUUID();
  await admin.execute(sql`insert into jobs.job (id, workspace_id, title, job_type, description, stage, published, synthetic, created_by, created_at)
    values (${id}, ${demo}, 'Warehouse Supervisor', 'software_engineering', 'Synthetic.', 'round_1', false, true, ${LAYLA}, now())`);
  await admin.execute(sql`insert into jobs.public_job (job_id, workspace_id, slug, title, job_type, descriptor, description, competencies, posted_at, open)
    values (${id}, ${demo}, ${`job-${id}`}, 'Warehouse Supervisor', 'software_engineering', 'A company',
      'Send a photo of yourself with your application.', '[]'::jsonb, now(), true)`);
  return id;
}

describe('What needs an operator (AIV-P2-230)', () => {
  // SAFETY: mutation check: removed the role filter from needsYou (every kind read for every role) -> this test failed
  it('each role is told of its own work only, and an item is gone for everyone once somebody handled it', async () => {
    await pending();
    const listing = await flagged();
    const { id: requestId } = await ask();
    await createSkillReview(app, audit).proposeSkills([
      { name: 'Synthetic Skill One', categoryGuess: null, excerpt: 'Synthetic excerpt.' },
      { name: 'Synthetic Skill Two', categoryGuess: null, excerpt: 'Synthetic excerpt.' },
    ]);
    await suspend(THEO);
    expect(await needs('owner')).toEqual(['approval', 'second_ok', 'support', 'listing', 'skills']);
    expect(await needs('admin')).toEqual(['approval', 'second_ok', 'support', 'listing']);
    expect(await needs('support', RANIA)).toEqual(['support']);
    expect(await needs('quality')).toEqual(['skills']);
    expect(await needs('sales')).toEqual([]);
    expect(await needs('view_only')).toEqual([]);

    // Taken by Rania: hers now, and nobody else's.
    await supportDesk.takeRequest(RANIA, requestId);
    expect(await needs('support', RANIA)).toEqual(['support']);
    expect(await needs('admin')).toEqual(['approval', 'second_ok', 'listing']);
    await workspaces.changeStatus({
      operatorId: PIA,
      workspaceId: waiting,
      change: 'approve',
      reason: '',
    });
    await admin.execute(sql`update jobs.public_job set moderation = 'no_problem' where job_id = ${listing}`);
    expect(await needs('admin', THEO)).toEqual([]);
  });

  // SAFETY: mutation check: removed `askedBy !== userId` from secondOkItems -> this test and the email one below failed
  it('a request for a second person is never shown to the person who asked', async () => {
    await suspend(THEO);
    expect(await needs('owner', THEO)).toEqual([]);
    expect(await needs('owner', PIA)).toEqual(['second_ok']);
  });

  it('the label of a request is its number and how a candidate’s id ends, never its title', async () => {
    const { id } = await ask();
    expect(await supportDesk.labelOf(id)).toEqual({ number: expect.stringMatching(/^CR-\d+$/), candidateEnding: null });
    expect(await supportDesk.labelOf(crypto.randomUUID())).toBeNull();
  });

  it('a source that cannot be read is named, and the others still show', async () => {
    await pending();
    const broken = { support: () => app.execute(sql`select * from support.no_such_table`) as never };
    const found = await read(broken).needsYou({ userId: PIA, role: 'owner' });
    expect([found.items.map((i) => i.kind), found.failed]).toEqual([['approval'], ['support']]);
  });
});

describe('The workspaces read', () => {
  it('answers every workspace’s facts in one call, and leaves the connection in the caller’s scope', async () => {
    const facts = await directory.listForBell();
    expect(facts.map((w) => w.name).toSorted()).toEqual(['Demo Hiring Co', 'Nadia Freelance']);
    expect(facts[0]?.createdAt).toEqual(START);
    await app.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.workspace_id', ${demo}, true)`);
      await tx.execute(sql`select * from workspaces.list_bell_facts()`);
      expect([...(await tx.execute(sql`select name from workspaces.workspace`))]).toEqual([{ name: 'Demo Hiring Co' }]);
    });
  });
  it('is for the app role alone', async () => {
    await expect(
      app.transaction(async (tx) => {
        await tx.execute(sql`set local role aivera_public`);
        await tx.execute(sql`select * from workspaces.list_bell_facts()`);
      }),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

describe('Good to know', () => {
  it('leaves out my own actions, what a role is not told of, and subscriptions and trials in the pilot', async () => {
    await team.add({ actorId: PIA, email: RANIA_EMAIL, role: 'support', lastDay: null });
    await admin.execute(sql`update workspaces.workspace set trial_ends_on = '2026-12-31' where id = ${demo}`);
    await audit.recordPlatform({
      actorId: THEO,
      action: 'subscription.ended',
      subject: { type: 'workspace', id: demo },
      note: 'Synthetic reason nobody may see in the bell',
    });
    expect((await news('owner', THEO)).toSorted()).toEqual(['joined', 'trial_ending']);
    expect((await news('owner', PIA)).toSorted()).toEqual(['subscription_ended', 'trial_ending']);
    expect(await news('owner', PIA, false)).toEqual([]);
    expect(await news('admin', THEO)).toEqual(['joined']);
    expect(await news('support', RANIA)).toEqual([]);
    later(31 * 24 * 60);
    expect(await news('admin', THEO)).toEqual([]);
  });

  it('never carries a note out of the log', async () => {
    await audit.recordPlatform({
      actorId: THEO,
      action: 'catalogue.published',
      subject: { type: 'catalogue_version', id: crypto.randomUUID() },
      note: 'Synthetic reason nobody may see in the bell',
      after: { catalogueVersion: 3 },
    });
    const found = await audit.listPlatformNews(['catalogue.published', 'operator.added'], new Date(0));
    expect(found).toHaveLength(1);
    expect(JSON.stringify(found)).not.toContain('nobody may see');
    expect(await audit.listPlatformNews([], new Date(0))).toEqual([]);
  });
});

describe("An operator's own bell row", () => {
  it('answers when it was last opened, then notes this time, with no audit entry', async () => {
    expect(await settings.open(PIA, now)).toEqual({ seenAt: null, email: true });
    later(5);
    expect(await settings.open(PIA, now)).toEqual({ seenAt: START, email: true });
    expect([...(await admin.execute(sql`select 1 from audit.platform_entry`))]).toEqual([]);
  });

  it('notes nothing when a source could not be read: what was not shown stays new', async () => {
    await settings.open(PIA, null);
    expect(await settings.all()).toEqual([]);
    await settings.open(PIA, START);
    await settings.open(PIA, null);
    expect(await settings.all()).toEqual([{ userId: PIA, seenAt: START, email: true }]);
  });

  it('keeps the email switch, audited by the operator’s row id, once per change', async () => {
    await Promise.all([settings.setEmail(PIA, false), settings.setEmail(PIA, false)]);
    expect(await settings.all()).toEqual([{ userId: PIA, seenAt: null, email: false }]);
    expect([
      ...(await admin.execute(sql`select action, before, after, subject_id = (select id from ops.operator where user_id = ${PIA}) as own
        from audit.platform_entry`)),
    ]).toEqual([
      { action: 'operator.changed', before: { operatorEmails: true }, after: { operatorEmails: false }, own: true },
    ]);
    await expect(settings.setEmail(user(77), false)).rejects.toMatchObject({ code: 'not_found' });
  });
});

const queued = async () => [
  ...(await admin.execute<{ template: string; caused_by: string; row: string }>(
    sql`select template, caused_by, m::text as row from notifications.message m order by template, caused_by`,
  )),
];

describe('The emails (AIV-P2-231)', () => {
  const KEY = Buffer.alloc(32, 7).toString('base64');
  const sweep = (over: { outbound?: boolean; sources?: Partial<BellSources> } = {}) =>
    bellEmailSweep({
      outbound: over.outbound ?? true,
      billing: true,
      team: () => team.inForce(),
      settings: () => settings.all(),
      sources: { ...sources(), ...over.sources },
      mail: createOperatorBellMail({
        db: app,
        origin: 'https://app.credalent.example',
        synthetic: true,
        encryptionKey: KEY,
        now: () => now,
      }),
      onFailed: () => undefined,
      onRecipientFailed: (error) => {
        throw error;
      },
      now: () => now,
    })();

  // SAFETY: mutation check: made message_operator_bell_key a plain index -> this test and the 09:00 one failed
  it('are queued once per operator, also by two sweeps at the same moment', async () => {
    await pending();
    later(31);
    const both = await Promise.all([sweep(), sweep()]);
    expect(both.reduce((all, one) => all + one.queued, 0)).toBe(2);
    later(5);
    expect(await sweep()).toEqual({ queued: 0, failed: 0 });
    const rows = await queued();
    expect(rows.map((r) => [r.template, r.caused_by])).toEqual([
      ['operator-waiting', waiting],
      ['operator-waiting', waiting],
    ]);
    for (const { row } of rows) expect(row).not.toMatch(/Nadia|example\.com|Demo/);
  });

  it('are not sent for what was handled or seen in time, nor where sending is off', async () => {
    await pending();
    later(31);
    expect(await sweep({ outbound: false })).toEqual({ queued: 0, failed: 0 });
    await settings.open(PIA, now);
    await settings.setEmail(THEO, false);
    expect(await sweep()).toEqual({ queued: 0, failed: 0 });
    // The switch is the email's alone: the bell still shows it.
    expect(await needs('owner', THEO)).toEqual(['approval']);
    await settings.setEmail(THEO, true);
    await admin.execute(sql`update workspaces.workspace set status = 'active'`);
    expect(await sweep()).toEqual({ queued: 0, failed: 0 });
  });

  // SAFETY: mutation check: removed the activeRole filter from inForce -> this test failed; so it did without the role
  // filter in needsYou
  it('go to nobody paused, past their last day, removed or whose role is not told of it', async () => {
    const add = (email: string, role: OperatorRole, lastDay: string | null = null) =>
      team.add({ actorId: PIA, email, role, lastDay });
    const paused = await add('paused@example.com', 'admin');
    await team.change({ actorId: PIA, operatorId: paused, paused: true });
    await add('ended@example.com', 'admin', '2026-12-28');
    const removed = await add('removed@example.com', 'admin');
    await team.remove({ actorId: PIA, operatorId: removed });
    await add('sami.sales@example.com', 'sales');
    await add('vera.viewer@example.com', 'view_only');
    await pending();
    later(31);
    // Pia and Theo alone.
    expect(await sweep()).toEqual({ queued: 2, failed: 0 });
  });

  it('ask the other person for a second OK, never the one who asked', async () => {
    const { id } = await suspend(THEO);
    later(31);
    expect(await sweep()).toEqual({ queued: 1, failed: 0 });
    expect((await queued()).map((r) => r.caused_by)).toEqual([id]);
  });

  it('go at once for support from an hour of support time before it is due, until it is answered', async () => {
    const { id } = await ask(); // Due in 4 support hours, 13:30.
    later(180);
    expect(await sweep()).toEqual({ queued: 0, failed: 0 });
    later(31);
    expect(await sweep()).toEqual({ queued: 2, failed: 0 });
    expect(new Set((await queued()).map((r) => r.caused_by))).toEqual(new Set([id]));
  });

  it('sum up the rest at 09:00 once, whoever sweeps', async () => {
    await flagged();
    now = new Date('2026-12-30T05:00:00.000Z');
    const both = await Promise.all([sweep(), sweep()]);
    expect(both.reduce((all, one) => all + one.queued, 0)).toBe(2);
    later(1);
    expect(await sweep()).toEqual({ queued: 0, failed: 0 });
    expect(new Set((await queued()).map((r) => `${r.template} ${r.caused_by}`))).toEqual(
      new Set(['operator-summary 00000000-0000-4000-8000-000020261230']),
    );
  });
});
