import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db, type Tx } from '@credalent/db';
import { createNotifications, queueOperatorEmail } from '@credalent/notifications/composition';
import {
  OperatorError,
  type ApprovalsContract,
  type OperatorRole,
  type OperatorTeamContract,
  type TeamConsoleContract,
} from '@credalent/ops';
import { createApprovals, createOperatorTeam, createTeamConsole } from '@credalent/ops/composition';
import type { SupportConsole, SupportContract } from '@credalent/support';
import { createSupport, createSupportConsole } from '@credalent/support/composition';
import type { WorkspacesContract } from '@credalent/workspaces';
import { activeMemberAsSystem, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// AIV-P2-202 and AIV-P2-203 (ADR-029 points 2 to 8): invitations to the operator team, and changing, pausing, signing
// out and removing a person with their work handed over, against real PostgreSQL as the non-owner aivera_app role.
// Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const PIA = user(9);
const THEO = user(10);
const LINA = user(11);
const RANIA = user(12);
const TOM = user(13);
const SAMI = user(14);
const ADAM = user(15);
const NADIA = user(16);
const OMAR = user(21);
const LAYLA = user(22);
const EMAIL = {
  pia: 'pia.platform@example.com',
  theo: 'theo.platform@example.com',
  lina: 'lina.h@example.com',
  rania: 'rania.k@example.com',
  tom: 'tom.b@example.com',
  sami: 'sami.d@example.com',
  adam: 'adam@example.com',
  priya: 'priya@example.com',
  nadia: 'nadia.s@example.com',
};

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let team: OperatorTeamContract;
let consoleTeam: TeamConsoleContract;
let approvals: ApprovalsContract;
let support: SupportConsole;
let members: SupportContract;
let workspaces: WorkspacesContract;
let gulf: string;
let configured: Set<string>;
let now = new Date('2026-12-26T09:00:00.000Z');
/** What the invitation and role-change hooks were handed, in place of the queued emails. */
let sent: { to: string; token?: string }[] = [];

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const rows = async <T = Record<string, unknown>>(query: ReturnType<typeof sql>) =>
  [...(await admin.execute<Record<string, unknown>>(query))] as T[];
// In the order written: by transaction, then by statement within it. Physical order (ctid) is not that once a vacuum
// has freed the rows of the many rolled-back attempts here.
const platformLog = () =>
  rows<{ action: string; actor_id: string; subject_id: string; before: unknown; after: unknown; row: string }>(
    sql`select action, actor_id, subject_id, before, after, e::text as row from audit.platform_entry e
      order by e.xmin::text::bigint, e.cmin::text::int`,
  );
let mark = 0;
const newEntries = async () => (await platformLog()).slice(mark);
const operators = () =>
  rows<{ email: string; role: string; paused: boolean; user_id: string | null; last_day: string | null }>(
    sql`select email, role, paused, user_id, last_day::text from ops.operator order by email`,
  );
const invitations = () =>
  rows<{ id: string; email: string; role: string; accepted: boolean; revoked: boolean; token_hash: string }>(
    sql`select id, email, role, accepted_at is not null as accepted, revoked_at is not null as revoked, token_hash
      from ops.operator_invitation order by created_at, email`,
  );
const idOf = async (email: string) =>
  (await rows<{ id: string }>(sql`select id from ops.operator where email = ${email}`))[0]?.id ?? '';
const refusal = (code: string) => (error: unknown) => error instanceof OperatorError && error.code === code;
const withLink = async (_tx: Tx, invitation: { email: string }, token: string) =>
  void sent.push({ to: invitation.email, token });

/** Refused with `code`, and neither the team, the invitations nor the platform log changed. */
async function expectNothingChanged(attempt: () => Promise<unknown>, code: string) {
  const before = [await operators(), await invitations(), await platformLog()];
  await expect(attempt()).rejects.toSatisfy(refusal(code));
  expect([await operators(), await invitations(), await platformLog()]).toEqual(before);
}

const invite = (actorId: string, emails: string[], role: OperatorRole, lastDay: string | null = null) =>
  consoleTeam.invite({ actorId, emails, role, lastDay }, { withLink });
const accept = (userId: string, email: string, token: string, mfaAt: Date | null = now) =>
  consoleTeam.acceptInvitation({ userId, email, mfaAt }, token);
/** As the console's agree action does: the change as the asker, with the second person's agreement in its transaction. */
const agreed =
  (requestId: string, input: unknown, decider = THEO) =>
  (tx: Tx) =>
    approvals.agree(tx, { actorId: decider, requestId, action: 'team.owner', input, alsoNeeds: [] });
const askOwner = async (input: unknown, actorId = PIA) =>
  (await approvals.ask({ actorId, action: 'team.owner', input })).id;

const insertInvitation = (email: string, role: string, lastDay: string | null) =>
  admin.execute(sql`insert into ops.operator_invitation (email, role, last_day, invited_by, token_hash, created_at, expires_at)
    values (${email}, ${role}, ${lastDay}, ${PIA}, ${crypto.randomUUID()}, now(), now())`);
const queuedOperatorEmails = () =>
  rows(sql`select template, workspace_id, status, caused_by from notifications.message
    where template like 'operator-%' order by created_at`);
/** Past the 7 days of an invitation made at the tests' start. */
const later = () => {
  now = new Date('2027-01-05T09:00:00.000Z');
};
/** A rejection that is no refusal of ours: PostgreSQL aborting one side of a deadlock, for one. */
const deadlock = (result: PromiseSettledResult<unknown>) =>
  result.status === 'rejected' && !(result.reason instanceof OperatorError);
const mustNotRevoke = () => Promise.reject(new Error('must not be reached'));
const removal = (operatorId: string) => ({ kind: 'teamRemove', input: { operatorId, toUserId: null } });
const askSupport = () =>
  workspaces.withWorkspace({ userId: LAYLA }, gulf, (ctx) =>
    members.create(ctx, {
      requestKey: crypto.randomUUID(),
      subject: 'broken',
      title: 'Cannot open any job',
      text: 'Synthetic: the jobs page stays empty.',
      stuck: 'stuck',
    }),
  );
const holders = async (ids: string[]) =>
  (
    await rows<{ id: string; assignee_user_id: string | null }>(
      sql`select r.id, r.assignee_user_id from support.request r join support.request_index i on i.request_id = r.id
        and i.assignee_user_id is not distinct from r.assignee_user_id where r.id in ${ids}`,
    )
  ).map((r) => r.assignee_user_id);

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 5 });
  audit = createAudit(app, () => now);
  const ports = { configuredOwners: () => configured, now: () => now };
  team = createOperatorTeam(app, audit, ports);
  approvals = createApprovals(app, audit, ports);
  workspaces = createWorkspaces(app, audit);
  members = createSupport(workspaces, audit, () => now);
  support = createSupportConsole(app, audit, {
    isActiveMember: activeMemberAsSystem,
    onCandidateReply: async () => undefined,
    now: () => now,
  });
  consoleTeam = createTeamConsole(app, audit, { ...ports, handOver: (tx, input) => support.handOver(tx, input) });
  gulf = (
    await workspaces.createWorkspace({
      name: 'Gulf Talent Partners',
      company: 'Gulf Talent Partners',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: OMAR,
    })
  ).id;
  await withWorkspace(app, gulf, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${gulf}, ${LAYLA}, 'recruiter', 'active')`,
    ),
  );
}, 180_000);

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  configured = new Set([EMAIL.pia, EMAIL.theo]);
  now = new Date('2026-12-26T09:00:00.000Z');
  sent = [];
  // The app role may not delete a request or an invitation (grants.sql), so the superuser clears them.
  await admin.execute(sql`delete from ops.approval_request`);
  await admin.execute(sql`delete from ops.operator_invitation`);
  await admin.execute(sql`delete from ops.operator`);
  await admin.execute(sql`update support.request set assignee_user_id = null, status = 'closed', closed_at = now()`);
  await admin.execute(
    sql`update support.request_index set assignee_user_id = null, status = 'closed', closed_at = now()`,
  );
  // Each has signed in once, so their row names their identity user.
  await team.signedIn({ email: EMAIL.pia, userId: PIA, mfaAt: now });
  await team.signedIn({ email: EMAIL.theo, userId: THEO, mfaAt: now });
  for (const [email, userId, role] of [
    [EMAIL.lina, LINA, 'admin'],
    [EMAIL.rania, RANIA, 'support'],
    [EMAIL.tom, TOM, 'support'],
    [EMAIL.sami, SAMI, 'owner'],
  ] as const) {
    await team.add({ actorId: PIA, email, role, lastDay: null });
    await team.signedIn({ email, userId, mfaAt: now });
  }
  mark = (await platformLog()).length;
});

describe('AIV-P2-202 Scenario: Invite two people', () => {
  it('each gets one link valid for 7 days, stored only as its SHA-256, and the list shows both as invited', async () => {
    const invited = await invite(PIA, ['Adam@example.com ', EMAIL.priya], 'sales');
    expect(invited.map((i) => i.invitation.email)).toEqual([EMAIL.adam, EMAIL.priya]);
    expect(sent.map((s) => s.to)).toEqual([EMAIL.adam, EMAIL.priya]);
    const stored = await rows<{ email: string; role: string; days: number; invited_by: string; token_hash: string }>(
      sql`select email, role, extract(day from expires_at - created_at)::int as days, invited_by, token_hash
        from ops.operator_invitation order by email`,
    );
    expect(stored.map(({ email, role, days, invited_by }) => ({ email, role, days, invited_by }))).toEqual([
      { email: EMAIL.adam, role: 'sales', days: 7, invited_by: PIA },
      { email: EMAIL.priya, role: 'sales', days: 7, invited_by: PIA },
    ]);
    for (const [i, row] of stored.entries()) {
      expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.token_hash).not.toBe(sent[i]?.token);
    }
    expect((await consoleTeam.invitations()).map((i) => [i.email, i.role, i.invitedBy])).toEqual([
      [EMAIL.adam, 'sales', PIA],
      [EMAIL.priya, 'sales', PIA],
    ]);
    // Nobody joined yet, and an invitation is no access.
    expect(await team.roleOf(EMAIL.adam)).toBeNull();
  });

  it('every invitation is audited last with its id and role, never the email or the link', async () => {
    const [first] = await invite(PIA, [EMAIL.adam], 'sales', '2027-01-31');
    const log = await newEntries();
    expect(log.map((e) => [e.action, e.actor_id, e.subject_id, e.after])).toEqual([
      ['operator.invited', PIA, first?.invitation.id, { operatorRole: 'sales', operatorLastDay: '2027-01-31' }],
    ]);
    expect(JSON.stringify(log)).not.toMatch(/example\.com/);
    expect(JSON.stringify(log)).not.toContain(first?.token);
  });

  it('an invitation whose email cannot be queued is not made: one transaction', async () => {
    await expectNothingChanged(
      () =>
        consoleTeam.invite(
          { actorId: PIA, emails: [EMAIL.adam], role: 'sales', lastDay: null },
          { withLink: () => Promise.reject(new OperatorError('not_found')) },
        ),
      'not_found',
    );
  });
});

describe('AIV-P2-202: the invitation email is queued in the invitation’s own transaction', () => {
  const notifications = createNotifications({
    encryptionKey: Buffer.alloc(32, 7).toString('base64'),
    origin: 'https://credalent.example',
    synthetic: true,
    now: () => now,
  });
  const pia = { name: 'Pia Platform', shortName: 'Pia', email: EMAIL.pia, workspace: 'Credalent' };
  const emailed: Parameters<TeamConsoleContract['invite']>[1] = {
    withLink: (tx, invitation, token) =>
      queueOperatorEmail(notifications, tx, {
        template: 'operator-invitation',
        to: invitation.email,
        causedBy: invitation.id,
        sender: pia,
        data: {
          role: invitation.role,
          lastDay: null,
          expiresAt: invitation.expiresAt,
          link: `https://credalent.example/invite/team?token=${token}`,
        },
      }),
  };

  beforeEach(() => admin.execute(sql`delete from notifications.message where template like 'operator-%'`));

  it('one email per invitation, in Credalent’s own tenant, which no workspace can read; the row holds no address', async () => {
    const [invited] = await consoleTeam.invite(
      { actorId: PIA, emails: [EMAIL.adam], role: 'sales', lastDay: null },
      emailed,
    );
    expect(await queuedOperatorEmails()).toEqual([
      {
        template: 'operator-invitation',
        workspace_id: '00000000-0000-0000-0000-000000000000',
        status: 'queued',
        caused_by: invited?.invitation.id,
      },
    ]);
    const stored = await rows(sql`select m::text as row from notifications.message m where template like 'operator-%'`);
    expect(JSON.stringify(stored)).not.toContain(EMAIL.adam);
    expect(JSON.stringify(stored)).not.toContain(invited?.token);
    // A workspace's own scope reads none of it, and the pool is left with no scope.
    expect(
      await withWorkspace(app, gulf, (tx) =>
        tx.execute(sql`select 1 from notifications.message where template like 'operator-%'`),
      ),
    ).toEqual([]);
    expect(await app.execute(sql`select current_setting('app.workspace_id', true) as scope`)).toEqual([{ scope: '' }]);
  });

  it('an invitation that is refused queues nothing: the second address is already on the team', async () => {
    await expectNothingChanged(
      () =>
        consoleTeam.invite({ actorId: PIA, emails: [EMAIL.adam, EMAIL.rania], role: 'sales', lastDay: null }, emailed),
      'already_on_team',
    );
    expect(await queuedOperatorEmails()).toEqual([]);
  });

  it('"your role changed" is queued with the change, and not when the change is refused', async () => {
    const operatorId = await idOf(EMAIL.rania);
    const told: NonNullable<Parameters<TeamConsoleContract['changeRole']>[1]> = {
      told: (tx, person) =>
        queueOperatorEmail(notifications, tx, {
          template: 'operator-role-changed',
          to: person.email,
          causedBy: person.id,
          sender: pia,
          data: { from: person.role, to: 'quality', link: 'https://credalent.example/ops' },
        }),
    };
    await expectNothingChanged(
      () => consoleTeam.changeRole({ actorId: PIA, operatorId, role: 'support' }, told),
      'unchanged',
    );
    expect(await queuedOperatorEmails()).toEqual([]);
    await consoleTeam.changeRole({ actorId: PIA, operatorId, role: 'quality' }, told);
    expect((await queuedOperatorEmails()).map((m) => [m['template'], m['caused_by']])).toEqual([
      ['operator-role-changed', operatorId],
    ]);
  });
});

describe('AIV-P2-202 Scenario: Who may invite whom', () => {
  // SAFETY: mutation check: removed the `owner_only` line from teamRule -> this test failed (an invitation was stored)
  it('Lina H, an Admin, cannot invite an Owner, whatever the caller checked: no invitation exists', async () => {
    await expectNothingChanged(() => invite(LINA, ['new.owner@example.com'], 'owner'), 'owner_only');
    expect(sent).toEqual([]);
  });

  it('an Admin invites every other role alone', async () => {
    await invite(LINA, [EMAIL.adam], 'support');
    expect((await invitations()).map((i) => [i.email, i.role])).toEqual([[EMAIL.adam, 'support']]);
  });

  it.each(['support', 'sales', 'marketing', 'quality', 'view_only'] as const)(
    'a %s operator is refused any invitation',
    async (role) => {
      await team.add({ actorId: PIA, email: EMAIL.nadia, role, lastDay: null });
      await team.signedIn({ email: EMAIL.nadia, userId: NADIA, mfaAt: now });
      await expectNothingChanged(() => invite(NADIA, [EMAIL.adam], 'view_only'), 'role_refused');
    },
  );

  it('someone who is not on the team, is paused, or is past their last day is refused: the role is read from their row', async () => {
    await expectNothingChanged(() => invite(user(99), [EMAIL.adam], 'sales'), 'role_refused');
    await team.change({ actorId: PIA, operatorId: await idOf(EMAIL.lina), paused: true });
    await expectNothingChanged(() => invite(LINA, [EMAIL.adam], 'sales'), 'role_refused');
  });

  it('an Owner has no last day', async () => {
    const id = await askOwner({ invite: 1 });
    await expectNothingChanged(
      () =>
        consoleTeam.invite(
          { actorId: PIA, emails: [EMAIL.adam], role: 'owner', lastDay: '2027-01-31' },
          { agreed: agreed(id, { invite: 1 }) },
        ),
      'owner_no_last_day',
    );
  });
});

describe('AIV-P2-202 Scenario: A new Owner needs a second person', () => {
  const input = { kind: 'teamInvite', input: { emails: ['sami.new@example.com'], role: 'owner', lastDay: null } };

  // SAFETY: mutation check: removed the `second_person` throw from `allow` in team.ts -> this test failed
  it('alone, even an Owner sends nothing: no email and no link exists', async () => {
    await expectNothingChanged(() => invite(PIA, ['sami.new@example.com'], 'owner'), 'second_person');
    expect(sent).toEqual([]);
  });

  it('the check before asking finds nothing wrong, and stores, sends and audits nothing', async () => {
    const before = [await invitations(), await platformLog()];
    await consoleTeam.invite(
      { actorId: PIA, emails: ['sami.new@example.com'], role: 'owner', lastDay: null },
      { check: true, withLink },
    );
    expect([await invitations(), await platformLog()]).toEqual(before);
    await expect(
      consoleTeam.invite({ actorId: PIA, emails: [EMAIL.rania], role: 'owner', lastDay: null }, { check: true }),
    ).rejects.toSatisfy(refusal('already_on_team'));
  });

  it('when Theo agrees, one invitation is sent, in the transaction of the agreement, and both are in the log', async () => {
    const id = await askOwner(input);
    expect(await invitations()).toEqual([]);
    await consoleTeam.invite(
      { actorId: PIA, emails: ['sami.new@example.com'], role: 'owner', lastDay: null },
      { agreed: agreed(id, input), withLink },
    );
    expect(sent.map((s) => s.to)).toEqual(['sami.new@example.com']);
    expect((await newEntries()).map((e) => [e.action, e.actor_id])).toEqual([
      ['approval.asked', PIA],
      ['approval.agreed', THEO],
      ['operator.invited', PIA],
    ]);
    // The agreement is used: the same request applies nothing a second time.
    await expect(
      consoleTeam.invite(
        { actorId: PIA, emails: ['other.owner@example.com'], role: 'owner', lastDay: null },
        { agreed: agreed(id, input), withLink },
      ),
    ).rejects.toThrow('This request can no longer be used.');
    expect((await invitations()).map((i) => i.email)).toEqual(['sami.new@example.com']);
  });

  it('the person who asked cannot agree to their own request', async () => {
    const id = await askOwner(input);
    await expect(
      consoleTeam.invite(
        { actorId: PIA, emails: ['sami.new@example.com'], role: 'owner', lastDay: null },
        { agreed: agreed(id, input, PIA), withLink },
      ),
    ).rejects.toThrow('The person who asked cannot agree to their own request.');
    expect(await invitations()).toEqual([]);
  });
});

describe('AIV-P2-202 Scenario: Only the invited person can accept, once', () => {
  let token: string;
  beforeEach(async () => {
    token = (await invite(PIA, [EMAIL.adam], 'sales'))[0]?.token ?? '';
    mark = (await platformLog()).length;
  });

  it('Adam joins with the invited role, in the inviter’s name, and gets nothing in any workspace', async () => {
    const before = await rows(sql`select count(*)::int as n from workspaces.member`);
    await accept(ADAM, EMAIL.adam, token);
    expect((await operators()).find((o) => o.email === EMAIL.adam)).toEqual({
      email: EMAIL.adam,
      role: 'sales',
      paused: false,
      user_id: ADAM,
      last_day: null,
    });
    expect(await team.roleOf(EMAIL.adam)).toBe('sales');
    expect(await rows(sql`select count(*)::int as n from workspaces.member`)).toEqual(before);
    const log = await newEntries();
    expect(log.map((e) => [e.action, e.actor_id])).toEqual([
      ['operator.added', PIA],
      ['operator.invitation_accepted', ADAM],
    ]);
    expect(JSON.stringify(log)).not.toMatch(/example\.com/);
  });

  // SAFETY: mutation check: removed the `invitation_email` line from acceptInvitation -> this test failed (Nadia joined)
  it('signing in as another email joins nobody', async () => {
    await expectNothingChanged(() => accept(NADIA, EMAIL.nadia, token), 'invitation_email');
  });

  // SAFETY: mutation check: removed the `second_factor` line from acceptInvitation -> this test failed (Adam joined)
  it('a sign-in without a second factor joins nobody', async () => {
    await expectNothingChanged(() => accept(ADAM, EMAIL.adam, token, null), 'second_factor');
  });

  // SAFETY: mutation check: `invitationOpen` no longer compared expiresAt with now -> this test failed (Adam joined)
  it('after 7 days the link joins nobody', async () => {
    now = new Date('2027-01-02T09:00:00.000Z');
    await expectNothingChanged(() => accept(ADAM, EMAIL.adam, token), 'invitation_invalid');
    expect((await consoleTeam.findInvitation(token))?.open).toBe(false);
  });

  it('after "Take back" the link joins nobody, at once, and taking back is audited', async () => {
    const [{ id } = { id: '' }] = await invitations();
    await consoleTeam.takeBackInvitation({ actorId: LINA, invitationId: id });
    expect((await newEntries()).map((e) => [e.action, e.actor_id, e.subject_id])).toEqual([
      ['operator.invitation_withdrawn', LINA, id],
    ]);
    await expectNothingChanged(() => accept(ADAM, EMAIL.adam, token), 'invitation_invalid');
    expect(await consoleTeam.invitations()).toEqual([]);
  });

  // SAFETY: mutation check: `invitationPending` no longer looked at acceptedAt -> this test failed (the used link was read as open)
  it('a second time joins nobody: the link is used once, also when two accept at once', async () => {
    await accept(ADAM, EMAIL.adam, token);
    await expectNothingChanged(() => accept(ADAM, EMAIL.adam, token), 'invitation_invalid');
    const again = (await invite(PIA, [EMAIL.priya], 'sales'))[0]?.token ?? '';
    const both = await Promise.allSettled([accept(user(30), EMAIL.priya, again), accept(user(30), EMAIL.priya, again)]);
    expect(both.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect((await operators()).filter((o) => o.email === EMAIL.priya)).toHaveLength(1);
  });

  it('an unknown link matches nothing', async () => {
    expect(await consoleTeam.findInvitation('not-a-link')).toBeNull();
    await expectNothingChanged(() => accept(ADAM, EMAIL.adam, 'not-a-link'), 'invitation_invalid');
  });

  it('"Send again" makes a new link, ends the old one and restarts the 7 days', async () => {
    now = new Date('2026-12-30T09:00:00.000Z');
    const [{ id } = { id: '' }] = await invitations();
    const again = await consoleTeam.resendInvitation({ actorId: PIA, invitationId: id }, withLink);
    expect(again.invitation.expiresAt.toISOString()).toBe('2027-01-06T09:00:00.000Z');
    expect((await newEntries()).map((e) => [e.action, e.actor_id, e.subject_id])).toEqual([
      ['operator.invitation_resent', PIA, id],
    ]);
    await expectNothingChanged(() => accept(ADAM, EMAIL.adam, token), 'invitation_invalid');
    await accept(ADAM, EMAIL.adam, again.token ?? '');
    expect(await team.roleOf(EMAIL.adam)).toBe('sales');
    // Accepted: it can be neither sent again nor taken back.
    await expectNothingChanged(
      () => consoleTeam.resendInvitation({ actorId: PIA, invitationId: id }),
      'invitation_invalid',
    );
    await expectNothingChanged(
      () => consoleTeam.takeBackInvitation({ actorId: PIA, invitationId: id }),
      'invitation_invalid',
    );
  });

  it('an Admin can neither send an Owner invitation again nor take it back', async () => {
    const input = { owner: 1 };
    const request = await askOwner(input);
    const [owner] = await consoleTeam.invite(
      { actorId: PIA, emails: ['sami.new@example.com'], role: 'owner', lastDay: null },
      { agreed: agreed(request, input) },
    );
    const invitationId = owner?.invitation.id ?? '';
    await expectNothingChanged(() => consoleTeam.resendInvitation({ actorId: LINA, invitationId }), 'owner_only');
    await expectNothingChanged(() => consoleTeam.takeBackInvitation({ actorId: LINA, invitationId }), 'owner_only');
  });
});

describe('AIV-P2-202 Scenario: Access ends by itself', () => {
  // SAFETY: mutation check: acceptInvitation passed `lastDay: null` to the add write -> this test failed (still Sales on 1 February)
  it('Adam W, added with last day 31 January 2027, works on 31 January and is refused from 1 February', async () => {
    const [invited] = await invite(PIA, [EMAIL.adam], 'sales', '2027-01-31');
    await accept(ADAM, EMAIL.adam, invited?.token ?? '');
    now = new Date('2027-01-31T23:59:59.000Z');
    expect(await team.roleOf(EMAIL.adam)).toBe('sales');
    now = new Date('2027-02-01T00:00:00.000Z');
    expect(await team.roleOf(EMAIL.adam)).toBeNull();
    // Nobody did anything: the row is as it was.
    expect((await operators()).find((o) => o.email === EMAIL.adam)?.last_day).toBe('2027-01-31');
  });
});

describe('AIV-P2-202 Scenario: Bad input sends nothing', () => {
  it('an address already on the team, or a configured Owner’s, is refused and nothing is created for the others', async () => {
    await expectNothingChanged(() => invite(PIA, [EMAIL.adam, EMAIL.rania], 'sales'), 'already_on_team');
    await expectNothingChanged(() => invite(PIA, [EMAIL.theo], 'sales'), 'already_on_team');
    expect(sent).toEqual([]);
  });

  it('an address written twice, and confirming twice, create one invitation per address and send one email', async () => {
    await invite(PIA, [EMAIL.adam, ' ADAM@example.com'], 'sales');
    const second = await invite(PIA, [EMAIL.adam], 'sales');
    expect(second.map((i) => i.token)).toEqual([null]);
    await Promise.all([invite(PIA, [EMAIL.priya], 'sales'), invite(LINA, [EMAIL.priya], 'sales')]);
    expect((await invitations()).map((i) => i.email)).toEqual([EMAIL.adam, EMAIL.priya]);
    expect(sent.map((s) => s.to).toSorted()).toEqual([EMAIL.adam, EMAIL.priya]);
  });

  it('an invitation left to expire is closed and replaced by a new one for the same address', async () => {
    await invite(PIA, [EMAIL.adam], 'sales');
    now = new Date('2027-01-05T09:00:00.000Z');
    const [fresh] = await invite(PIA, [EMAIL.adam], 'support');
    expect(fresh?.token).not.toBeNull();
    expect((await invitations()).map((i) => [i.role, i.revoked])).toEqual([
      ['sales', true],
      ['support', false],
    ]);
  });

  it('the database refuses an upper-case address, a role the team does not have, and an Owner with a last day', async () => {
    await expect(insertInvitation('Adam@example.com', 'sales', null)).rejects.toThrow();
    await expect(insertInvitation(EMAIL.adam, 'recruiter', null)).rejects.toThrow();
    await expect(insertInvitation(EMAIL.adam, 'owner', '2027-01-31')).rejects.toThrow();
  });

  it('the app role cannot delete an invitation', async () => {
    await invite(PIA, [EMAIL.adam], 'sales');
    await expect(app.execute(sql`delete from ops.operator_invitation`)).rejects.toThrow();
  });
});

describe('AIV-P2-203 Scenario: Change a role', () => {
  it('Rania K, Support, becomes Quality: the role she holds on her next request, the audit entry and her email', async () => {
    const operatorId = await idOf(EMAIL.rania);
    await consoleTeam.changeRole(
      { actorId: PIA, operatorId, role: 'quality' },
      { told: async (_tx, person) => void sent.push({ to: person.email }) },
    );
    expect(await team.roleOf(EMAIL.rania)).toBe('quality');
    expect(sent).toEqual([{ to: EMAIL.rania }]);
    expect((await newEntries()).map((e) => [e.action, e.actor_id, e.subject_id, e.before, e.after])).toEqual([
      [
        'operator.changed',
        PIA,
        operatorId,
        { operatorRole: 'support', operatorPaused: false },
        { operatorRole: 'quality', operatorPaused: false },
      ],
    ]);
  });

  it('the same role again changes nothing and tells nobody', async () => {
    const operatorId = await idOf(EMAIL.rania);
    await expectNothingChanged(
      () => consoleTeam.changeRole({ actorId: PIA, operatorId, role: 'support' }),
      'unchanged',
    );
  });
});

describe('AIV-P2-203 Scenario: Pause and sign out', () => {
  it('"Pause access" refuses her next request, and resuming gives the same role back', async () => {
    const operatorId = await idOf(EMAIL.rania);
    await consoleTeam.setPaused({ actorId: LINA, operatorId, paused: true });
    expect(await team.roleOf(EMAIL.rania)).toBeNull();
    await consoleTeam.setPaused({ actorId: LINA, operatorId, paused: false });
    expect(await team.roleOf(EMAIL.rania)).toBe('support');
    expect((await newEntries()).map((e) => [e.action, e.actor_id])).toEqual([
      ['operator.changed', LINA],
      ['operator.changed', LINA],
    ]);
  });

  it('"Sign out everywhere" ends her sessions through the given revoke, then audits it by her row’s id', async () => {
    const operatorId = await idOf(EMAIL.rania);
    const revoked: string[] = [];
    const revoke = async (userId: string) => void revoked.push(userId);
    expect(await consoleTeam.signOut({ actorId: LINA, operatorId }, revoke)).toBe(true);
    expect(revoked).toEqual([RANIA]);
    expect((await newEntries()).map((e) => [e.action, e.actor_id, e.subject_id])).toEqual([
      ['operator.signed_out', LINA, operatorId],
    ]);
    // A revoke that fails is not audited as done.
    await expectNothingChanged(
      () => consoleTeam.signOut({ actorId: LINA, operatorId }, () => Promise.reject(new OperatorError('not_found'))),
      'not_found',
    );
  });
});

describe('AIV-P2-203 Scenario Outline: Refused on the server', () => {
  // SAFETY: mutation check: removed the `owner_only` line from teamRule -> this test failed (Sami was paused)
  it('Lina H, an Admin, cannot pause, demote, remove or sign out an Owner', async () => {
    const operatorId = await idOf(EMAIL.sami);
    for (const attempt of [
      () => consoleTeam.setPaused({ actorId: LINA, operatorId, paused: true }),
      () => consoleTeam.changeRole({ actorId: LINA, operatorId, role: 'admin' }),
      () => consoleTeam.remove({ actorId: LINA, operatorId, toUserId: null }),
      () => consoleTeam.signOut({ actorId: LINA, operatorId }, mustNotRevoke),
    ])
      await expectNothingChanged(attempt, 'owner_only');
    // Nor make one.
    await expectNothingChanged(
      async () => consoleTeam.changeRole({ actorId: LINA, operatorId: await idOf(EMAIL.rania), role: 'owner' }),
      'owner_only',
    );
  });

  it('Rania K, Support, cannot change any team member', async () => {
    const operatorId = await idOf(EMAIL.tom);
    for (const attempt of [
      () => consoleTeam.setPaused({ actorId: RANIA, operatorId, paused: true }),
      () => consoleTeam.changeRole({ actorId: RANIA, operatorId, role: 'admin' }),
      () => consoleTeam.remove({ actorId: RANIA, operatorId, toUserId: null }),
      () => consoleTeam.signOut({ actorId: RANIA, operatorId }, async () => undefined),
    ])
      await expectNothingChanged(attempt, 'role_refused');
  });

  // SAFETY: mutation check: removed the `self` line from teamRule -> this test failed (Lina paused herself)
  it('nobody changes their own role, pauses or removes themselves', async () => {
    const operatorId = await idOf(EMAIL.lina);
    for (const attempt of [
      () => consoleTeam.setPaused({ actorId: LINA, operatorId, paused: true }),
      () => consoleTeam.changeRole({ actorId: LINA, operatorId, role: 'sales' }),
      () => consoleTeam.remove({ actorId: LINA, operatorId, toUserId: null }),
    ])
      await expectNothingChanged(attempt, 'self');
    // Pia Platform is named in configuration, so she cannot be changed here at all, by herself or by Theo.
    const pia = await idOf(EMAIL.pia);
    for (const actorId of [PIA, THEO])
      await expectNothingChanged(
        () => consoleTeam.changeRole({ actorId, operatorId: pia, role: 'admin' }),
        'configured_owner',
      );
  });

  it('Theo Platform cannot remove, pause or demote an Owner listed in configuration', async () => {
    const operatorId = await idOf(EMAIL.pia);
    for (const attempt of [
      () => consoleTeam.remove({ actorId: THEO, operatorId, toUserId: null }),
      () => consoleTeam.setPaused({ actorId: THEO, operatorId, paused: true }),
      () => consoleTeam.changeRole({ actorId: THEO, operatorId, role: 'admin' }),
    ])
      await expectNothingChanged(attempt, 'configured_owner');
  });
});

describe('AIV-P2-203 Scenario: Removing an Owner needs two people and leaves two', () => {
  it('with three Owners, nothing changes until another Owner agrees; then Sami D is removed as Pia asked', async () => {
    const operatorId = await idOf(EMAIL.sami);
    await expectNothingChanged(() => consoleTeam.remove({ actorId: PIA, operatorId, toUserId: null }), 'second_person');
    // The check before asking passes and changes nothing.
    await consoleTeam.remove({ actorId: PIA, operatorId, toUserId: null }, { check: true });
    expect(await team.roleOf(EMAIL.sami)).toBe('owner');
    const id = await askOwner(removal(operatorId));
    await consoleTeam.remove({ actorId: PIA, operatorId, toUserId: null }, { agreed: agreed(id, removal(operatorId)) });
    expect(await team.roleOf(EMAIL.sami)).toBeNull();
    expect((await newEntries()).map((e) => [e.action, e.actor_id])).toEqual([
      ['approval.asked', PIA],
      ['approval.agreed', THEO],
      ['operator.removed', PIA],
    ]);
  });

  // SAFETY: mutation check: removed `if (isActiveOwner(before)) keepTwoOwners()` from the remove write -> this test failed
  it('with only two Owners the request is refused before it is asked, and an agreed one changes nothing', async () => {
    configured = new Set([EMAIL.pia]);
    const operatorId = await idOf(EMAIL.sami);
    await team.signedIn({ email: EMAIL.pia, userId: PIA, mfaAt: now });
    await expectNothingChanged(
      () => consoleTeam.remove({ actorId: PIA, operatorId, toUserId: null }, { check: true }),
      'two_owners',
    );
    // An Owner added to the team agrees; still two would not be left.
    await team.change({ actorId: PIA, operatorId: await idOf(EMAIL.lina), role: 'owner' });
    await team.change({ actorId: PIA, operatorId: await idOf(EMAIL.lina), paused: true });
    const id = await askOwner(removal(operatorId));
    const before = await operators();
    await expect(
      consoleTeam.remove(
        { actorId: PIA, operatorId, toUserId: null },
        { agreed: agreed(id, removal(operatorId), SAMI) },
      ),
    ).rejects.toSatisfy(refusal('two_owners'));
    expect(await operators()).toEqual(before);
    // The agreement rolled back with the removal: the request is still waiting.
    expect((await approvals.waiting()).map((r) => r.id)).toEqual([id]);
  });

  it('making an Owner needs a second person too, and so does demoting one', async () => {
    const rania = await idOf(EMAIL.rania);
    const sami = await idOf(EMAIL.sami);
    await expectNothingChanged(
      () => consoleTeam.changeRole({ actorId: PIA, operatorId: rania, role: 'owner' }),
      'second_person',
    );
    await expectNothingChanged(
      () => consoleTeam.changeRole({ actorId: PIA, operatorId: sami, role: 'admin' }),
      'second_person',
    );
    const input = { kind: 'teamRole', input: { operatorId: rania, role: 'owner' } };
    const id = await askOwner(input);
    await consoleTeam.changeRole({ actorId: PIA, operatorId: rania, role: 'owner' }, { agreed: agreed(id, input) });
    expect(await team.roleOf(EMAIL.rania)).toBe('owner');
  });
});

describe('AIV-P2-203 Scenario: Hand over, then remove', () => {
  let held: string[];
  let rania: string;

  beforeEach(async () => {
    const [first, second, others] = [await askSupport(), await askSupport(), await askSupport()];
    held = [first.id, second.id];
    for (const id of held) await support.takeRequest(RANIA, id);
    await support.takeRequest(TOM, others.id);
    rania = await idOf(EMAIL.rania);
    mark = (await platformLog()).length;
  });

  it('lists what she holds, by number', async () => {
    const list = await support.heldBy(RANIA);
    expect(list.map((r) => r.requestId).toSorted()).toEqual(held.toSorted());
    expect(list.every((r) => /^CR-\d+$/.test(r.number))).toBe(true);
  });

  it('Tom B holds both and Rania K is refused from her next request, in one transaction, each move audited', async () => {
    await consoleTeam.remove({ actorId: PIA, operatorId: rania, toUserId: TOM });
    expect(await holders(held)).toEqual([TOM, TOM]);
    expect(await team.roleOf(EMAIL.rania)).toBeNull();
    expect(await support.heldBy(RANIA)).toEqual([]);
    expect((await newEntries()).map((e) => [e.action, e.actor_id])).toEqual([
      ['support.request_assigned', PIA],
      ['support.request_assigned', PIA],
      ['operator.removed', PIA],
    ]);
    // The workspace's own log has each move too, by the operator.
    expect(
      await rows(sql`select action, actor_type, actor_id from audit.entry where subject_id = ${held[0]}
        and action = 'support.request_assigned' and after->>'assigneeUserId' = ${TOM}`),
    ).toEqual([{ action: 'support.request_assigned', actor_type: 'operator', actor_id: PIA }]);
    // The transaction left no workspace scope behind for the next statement on the pool.
    expect(await app.execute(sql`select current_setting('app.workspace_id', true) as scope`)).toEqual([{ scope: '' }]);
  });

  // SAFETY: mutation check: removed the `hand_over_first` throw from remove in team.ts -> this test failed (Rania was removed holding two requests)
  it('with open work and nobody chosen, she is not removed', async () => {
    await expectNothingChanged(
      () => consoleTeam.remove({ actorId: PIA, operatorId: rania, toUserId: null }),
      'hand_over_first',
    );
    expect(await holders(held)).toEqual([RANIA, RANIA]);
  });

  // SAFETY: mutation check: removed the `receiver_gone` check from remove in team.ts -> this test failed (the requests went to someone removed)
  it('if Tom is removed meanwhile, nothing changes and Pia is told to choose again', async () => {
    await team.remove({ actorId: PIA, operatorId: await idOf(EMAIL.tom) });
    mark = (await platformLog()).length;
    await expectNothingChanged(
      () => consoleTeam.remove({ actorId: PIA, operatorId: rania, toUserId: TOM }),
      'receiver_gone',
    );
    expect(await holders(held)).toEqual([RANIA, RANIA]);
    expect(await team.roleOf(EMAIL.rania)).toBe('support');
  });

  it('work goes only to someone who answers support: not to a paused person, another role, or herself', async () => {
    await team.add({ actorId: PIA, email: EMAIL.nadia, role: 'quality', lastDay: null });
    await team.signedIn({ email: EMAIL.nadia, userId: NADIA, mfaAt: now });
    await team.change({ actorId: PIA, operatorId: await idOf(EMAIL.tom), paused: true });
    for (const toUserId of [NADIA, TOM, RANIA, user(98)])
      await expectNothingChanged(
        () => consoleTeam.remove({ actorId: PIA, operatorId: rania, toUserId }),
        'receiver_gone',
      );
  });

  it('a removal that fails after the hand-over moves nothing: the transaction rolls back', async () => {
    const broken = createTeamConsole(
      app,
      {
        recordPlatform: (entry, tx) =>
          entry.action === 'operator.removed'
            ? Promise.reject(new Error('audit down'))
            : audit.recordPlatform(entry, tx),
      },
      { configuredOwners: () => configured, now: () => now, handOver: (tx, input) => support.handOver(tx, input) },
    );
    await expect(broken.remove({ actorId: PIA, operatorId: rania, toUserId: TOM })).rejects.toThrow('audit down');
    expect(await holders(held)).toEqual([RANIA, RANIA]);
    expect(await team.roleOf(EMAIL.rania)).toBe('support');
    expect(await newEntries()).toEqual([]);
  });

  it('with no open work, removal is direct', async () => {
    await consoleTeam.remove({ actorId: LINA, operatorId: await idOf(EMAIL.tom), toUserId: RANIA });
    await consoleTeam.remove({ actorId: LINA, operatorId: rania, toUserId: null }).catch(() => undefined);
    // Rania now holds Tom's one request, so she still needs a hand-over; someone with nothing open does not.
    expect(await team.roleOf(EMAIL.rania)).toBe('support');
    await team.add({ actorId: PIA, email: EMAIL.nadia, role: 'quality', lastDay: null });
    await team.signedIn({ email: EMAIL.nadia, userId: NADIA, mfaAt: now });
    await consoleTeam.remove({ actorId: LINA, operatorId: await idOf(EMAIL.nadia), toUserId: null });
    expect(await team.roleOf(EMAIL.nadia)).toBeNull();
  });
});

// Review B1: an invitation outlives none of its inviter's access.
describe('AIV-P2-202: an invitation is only as good as the person who sent it', () => {
  let token: string;
  let lina: string;
  beforeEach(async () => {
    token = (await invite(LINA, [EMAIL.adam], 'admin'))[0]?.token ?? '';
    lina = await idOf(EMAIL.lina);
    mark = (await platformLog()).length;
  });
  /** The link reads "no longer valid" on the page and joins nobody. */
  const expectDead = async () => {
    expect((await consoleTeam.findInvitation(token))?.open).toBe(false);
    await expectNothingChanged(() => accept(ADAM, EMAIL.adam, token), 'invitation_invalid');
  };

  // SAFETY: mutation check: removed the `inviterStillMay` line from acceptInvitation -> the four tests below failed (Adam joined as Admin)
  it('Lina H is removed: the invitation she sent joins nobody', async () => {
    // The write with no acting person, so the link is still pending: the acceptance itself must refuse it.
    await team.remove({ actorId: PIA, operatorId: lina });
    mark = (await platformLog()).length;
    await expectDead();
  });

  it('Lina H is paused: her invitation is dead while she is, and works again once she is resumed', async () => {
    await team.change({ actorId: PIA, operatorId: lina, paused: true });
    await expectDead();
    await team.change({ actorId: PIA, operatorId: lina, paused: false });
    await accept(ADAM, EMAIL.adam, token);
    expect(await team.roleOf(EMAIL.adam)).toBe('admin');
  });

  it('Lina H is past her last day: her invitation is dead', async () => {
    await team.change({ actorId: PIA, operatorId: lina, lastDay: '2026-12-27' });
    now = new Date('2026-12-28T09:00:00.000Z');
    await expectDead();
  });

  it('Lina H is moved to Sales, which invites nobody: her invitation is dead', async () => {
    await team.change({ actorId: PIA, operatorId: lina, role: 'sales' });
    await expectDead();
  });

  it('an agreed Owner invitation dies when the Owner who asked for it stops being one', async () => {
    const input = { owner: 'by sami' };
    const id = await askOwner(input, SAMI);
    const [owner] = await consoleTeam.invite(
      { actorId: SAMI, emails: ['new.owner@example.com'], role: 'owner', lastDay: null },
      { agreed: agreed(id, input) },
    );
    await team.change({ actorId: PIA, operatorId: await idOf(EMAIL.sami), role: 'admin' });
    expect((await consoleTeam.findInvitation(owner?.token ?? ''))?.open).toBe(false);
    await expectNothingChanged(
      () => accept(user(40), 'new.owner@example.com', owner?.token ?? ''),
      'invitation_invalid',
    );
  });

  // SAFETY: mutation check: removed the loop over the removed person's pending invitations in remove -> this test failed (the invitation stayed pending)
  it('removing her from the console takes back what she sent, each audited, before the removal’s own entry', async () => {
    const [{ id } = { id: '' }] = await invitations();
    await consoleTeam.remove({ actorId: PIA, operatorId: lina, toUserId: null });
    expect(await consoleTeam.invitations()).toEqual([]);
    expect((await newEntries()).map((e) => [e.action, e.actor_id, e.subject_id])).toEqual([
      ['operator.invitation_withdrawn', PIA, id],
      ['operator.removed', PIA, lina],
    ]);
    await expectDead();
  });
});

// Second review N1: an invitation whose inviter may no longer invite is not waiting, and can be got out of.
describe('AIV-P2-202: an invitation whose inviter may no longer invite', () => {
  let invitationId: string;
  let first: string;
  beforeEach(async () => {
    const [made] = await invite(LINA, [EMAIL.adam], 'sales');
    [invitationId, first] = [made?.invitation.id ?? '', made?.token ?? ''];
    await team.change({ actorId: PIA, operatorId: await idOf(EMAIL.lina), paused: true });
    mark = (await platformLog()).length;
  });

  it('the team list reads it as a link that ended, not as waiting', async () => {
    expect((await consoleTeam.invitations()).map((i) => [i.email, i.usable])).toEqual([[EMAIL.adam, false]]);
    await team.change({ actorId: PIA, operatorId: await idOf(EMAIL.lina), paused: false });
    expect((await consoleTeam.invitations()).map((i) => i.usable)).toEqual([true]);
  });

  // SAFETY: mutation check: resend kept the first inviter (`invitedBy: invitation.invitedBy`) -> this test failed (the new link read "no longer valid")
  it('"Send again" by Pia makes her the inviter, so the new link works', async () => {
    const again = await consoleTeam.resendInvitation({ actorId: PIA, invitationId }, withLink);
    expect(again.invitation.invitedBy).toBe(PIA);
    expect((await consoleTeam.findInvitation(again.token ?? ''))?.open).toBe(true);
    await accept(ADAM, EMAIL.adam, again.token ?? '');
    expect(await team.roleOf(EMAIL.adam)).toBe('sales');
    // He joined in the name of the person who answers for the link now.
    expect((await newEntries()).map((e) => [e.action, e.actor_id])).toEqual([
      ['operator.invitation_resent', PIA],
      ['operator.added', PIA],
      ['operator.invitation_accepted', ADAM],
    ]);
    await expectNothingChanged(() => accept(ADAM, EMAIL.adam, first), 'invitation_invalid');
  });

  // SAFETY: mutation check: `locked` worked `usable` out from the 7 days alone -> this test failed (`token: null`, nothing sent)
  it('inviting him again replaces the dead invitation, taken back in the audit log, and sends a link that works', async () => {
    const [fresh] = await invite(PIA, [EMAIL.adam], 'sales');
    expect(fresh?.token).not.toBeNull();
    expect((await newEntries()).map((e) => [e.action, e.actor_id, e.subject_id])).toEqual([
      ['operator.invitation_withdrawn', PIA, invitationId],
      ['operator.invited', PIA, fresh?.invitation.id],
    ]);
    await accept(ADAM, EMAIL.adam, fresh?.token ?? '');
    expect(await team.roleOf(EMAIL.adam)).toBe('sales');
  });

  // SAFETY: mutation check: `locked` worked `usable` out from the 7 days alone -> this test failed (a dead Owner link was sent again)
  it('an Owner invitation whose asker stopped being an Owner is not sent again: it is asked for again', async () => {
    const input = { owner: 'asked by sami' };
    const id = await askOwner(input, SAMI);
    const [owner] = await consoleTeam.invite(
      { actorId: SAMI, emails: ['new.owner@example.com'], role: 'owner', lastDay: null },
      { agreed: agreed(id, input) },
    );
    await team.change({ actorId: PIA, operatorId: await idOf(EMAIL.sami), role: 'admin' });
    await expectNothingChanged(
      () => consoleTeam.resendInvitation({ actorId: PIA, invitationId: owner?.invitation.id ?? '' }),
      'invitation_expired',
    );
    // While the asker is an Owner, the agreed invitation is sent again and still rests on them.
    await team.change({ actorId: PIA, operatorId: await idOf(EMAIL.sami), role: 'owner' });
    const again = await consoleTeam.resendInvitation({ actorId: PIA, invitationId: owner?.invitation.id ?? '' });
    expect(again.invitation.invitedBy).toBe(SAMI);
  });
});

// Second review N4: an invitation for an access that has already ended joins nobody.
describe('AIV-P2-202: an invitation whose last day passes before it is accepted', () => {
  // SAFETY: mutation check: removed the last-day line from `usable` -> this test failed (Adam "joined", audited, with no access)
  it('reads "no longer valid", joins nobody, is not sent again, and is replaced by a new invitation with a new day', async () => {
    const [made] = await invite(PIA, [EMAIL.adam], 'sales', '2026-12-28');
    now = new Date('2026-12-28T23:00:00.000Z');
    expect((await consoleTeam.findInvitation(made?.token ?? ''))?.open).toBe(true);
    now = new Date('2026-12-29T00:00:00.000Z');
    mark = (await platformLog()).length;
    expect((await consoleTeam.findInvitation(made?.token ?? ''))?.open).toBe(false);
    expect((await consoleTeam.invitations()).map((i) => i.usable)).toEqual([false]);
    await expectNothingChanged(() => accept(ADAM, EMAIL.adam, made?.token ?? ''), 'invitation_invalid');
    await expectNothingChanged(
      () => consoleTeam.resendInvitation({ actorId: PIA, invitationId: made?.invitation.id ?? '' }),
      'last_day_past',
    );
    const [fresh] = await invite(PIA, [EMAIL.adam], 'sales', '2027-01-31');
    await accept(ADAM, EMAIL.adam, fresh?.token ?? '');
    expect((await operators()).find((o) => o.email === EMAIL.adam)?.last_day).toBe('2027-01-31');
  });
});

// Second review N2: one lock order (Owner rows, operator rows, the invitation), and a page read that locks nothing.
describe('AIV-P2-202: opening and accepting a link while the team changes', () => {
  // SAFETY: mutation check: `findInvitation` read the invitation and its inviter with their locks again -> this test failed (the page read waited for the lock and timed out)
  it('the public page read takes no lock: it answers while another transaction holds the invitation and the team', async () => {
    const [made] = await invite(PIA, [EMAIL.adam], 'sales');
    await app.transaction(async (tx) => {
      await tx.execute(sql`select 1 from ops.operator_invitation for update`);
      await tx.execute(sql`select 1 from ops.operator for update`);
      const read = await Promise.race([
        consoleTeam.findInvitation(made?.token ?? ''),
        new Promise<'waited'>((resolve) => setTimeout(() => resolve('waited'), 1500)),
      ]);
      expect(read).toMatchObject({ open: true });
    });
  });

  // The old order (invitation, then the inviter's row) against a resend or a removal (Owner rows, then the
  // invitation) could deadlock; PostgreSQL then aborts one side with an error that is no refusal of ours.
  // SAFETY: mutation check: acceptInvitation locked the invitation first and no Owner rows (the old order) -> this test failed (PostgreSQL aborted one side of a deadlock)
  it('accepting while the link is sent again, round after round, never deadlocks: one of the two links joins him', async () => {
    for (let round = 0; round < 8; round++) {
      const email = `race.${round}@example.com`;
      const [made] = await invite(SAMI, [email], 'sales');
      const invitationId = made?.invitation.id ?? '';
      const [joined, resent] = await Promise.allSettled([
        accept(user(100 + round), email, made?.token ?? ''),
        consoleTeam.resendInvitation({ actorId: PIA, invitationId }),
      ]);
      expect([deadlock(joined), deadlock(resent)]).toEqual([false, false]);
      // Either he joined first (the resend finds nothing pending), or the link was replaced first (his is dead).
      expect([joined.status, resent.status].toSorted()).toEqual(['fulfilled', 'rejected']);
    }
  });

  it('accepting while the inviter is removed never deadlocks, and he joins only if he was first', async () => {
    for (let round = 0; round < 8; round++) {
      const email = `leaving.${round}@example.com`;
      await team.add({ actorId: PIA, email: EMAIL.nadia, role: 'admin', lastDay: null });
      await team.signedIn({ email: EMAIL.nadia, userId: NADIA, mfaAt: now });
      const [made] = await invite(NADIA, [email], 'sales');
      const operatorId = await idOf(EMAIL.nadia);
      const [joined, removed] = await Promise.allSettled([
        accept(user(200 + round), email, made?.token ?? ''),
        consoleTeam.remove({ actorId: PIA, operatorId, toUserId: null }),
      ]);
      expect([deadlock(joined), deadlock(removed)]).toEqual([false, false]);
      expect(removed.status).toBe('fulfilled');
      expect(await team.roleOf(email)).toBe(joined.status === 'fulfilled' ? 'sales' : null);
      expect(await consoleTeam.invitations()).toEqual([]);
    }
  });
});

// Second review N3: the sessions ended, so a failed audit write is never "nothing changed".
describe('AIV-P2-203: a sign-out whose record cannot be written', () => {
  it('ends the sessions and says the record could not be written', async () => {
    const broken = createTeamConsole(
      app,
      {
        recordPlatform: (entry, tx) =>
          entry.action === 'operator.signed_out'
            ? Promise.reject(new Error('audit down'))
            : audit.recordPlatform(entry, tx),
      },
      { configuredOwners: () => configured, now: () => now },
    );
    const revoked: string[] = [];
    await expect(
      broken.signOut(
        { actorId: LINA, operatorId: await idOf(EMAIL.rania) },
        async (userId) => void revoked.push(userId),
      ),
    ).rejects.toSatisfy(refusal('signed_out_unrecorded'));
    expect(revoked).toEqual([RANIA]);
  });
});

// Review S1 to S3: what an old or a second invitation to the same address may do.
describe('AIV-P2-202: an invitation that ran out, and a second one to the same address', () => {
  const ownerInput = { owner: 'sami.new' };
  const inviteOwner = async () => {
    const id = await askOwner(ownerInput);
    const [owner] = await consoleTeam.invite(
      { actorId: PIA, emails: ['sami.new@example.com'], role: 'owner', lastDay: null },
      { agreed: agreed(id, ownerInput), withLink },
    );
    return owner?.invitation.id ?? '';
  };

  // SAFETY: mutation check: removed the `invitation_expired` throw from `pending` -> this test failed (one Owner alone revived the invitation)
  it('one Owner alone cannot send an expired Owner invitation again: it is asked for again', async () => {
    const invitationId = await inviteOwner();
    // While its link is open, the agreed invitation is sent again alone.
    await consoleTeam.resendInvitation({ actorId: PIA, invitationId }, withLink);
    later();
    now = new Date('2027-01-20T09:00:00.000Z');
    await expectNothingChanged(
      () => consoleTeam.resendInvitation({ actorId: PIA, invitationId }),
      'invitation_expired',
    );
    // Asked and agreed again, a new invitation replaces it, and the old one is taken back in the log.
    const again = { owner: 'sami.new, again' };
    const id = await askOwner(again);
    mark = (await platformLog()).length;
    await consoleTeam.invite(
      { actorId: PIA, emails: ['sami.new@example.com'], role: 'owner', lastDay: null },
      { agreed: agreed(id, again) },
    );
    expect((await newEntries()).map((e) => [e.action, e.subject_id === invitationId])).toEqual([
      ['approval.agreed', false],
      ['operator.invitation_withdrawn', true],
      ['operator.invited', false],
    ]);
  });

  it('an expired invitation to any other role is sent again alone', async () => {
    const [sales] = await invite(PIA, [EMAIL.adam], 'sales');
    later();
    const again = await consoleTeam.resendInvitation({ actorId: LINA, invitationId: sales?.invitation.id ?? '' });
    await accept(ADAM, EMAIL.adam, again.token ?? '');
    expect(await team.roleOf(EMAIL.adam)).toBe('sales');
  });

  // SAFETY: mutation check: removed the `already_invited` throw from invite -> this test failed (the agreement was spent and no Owner invitation existed)
  it('an agreed Owner invitation is never spent on nothing: an open invitation on other terms refuses it, in the check too', async () => {
    await invite(PIA, ['sami.new@example.com'], 'sales');
    const owner = { actorId: PIA, emails: ['sami.new@example.com'], role: 'owner' as const, lastDay: null };
    await expectNothingChanged(() => consoleTeam.invite(owner, { check: true }), 'already_invited');
    const id = await askOwner(ownerInput);
    const before = [await invitations(), await platformLog()];
    await expect(consoleTeam.invite(owner, { agreed: agreed(id, ownerInput) })).rejects.toSatisfy(
      refusal('already_invited'),
    );
    expect([await invitations(), await platformLog()]).toEqual(before);
    // The agreement rolled back with it: the request still waits.
    expect((await approvals.waiting()).map((r) => r.id)).toEqual([id]);
    // Another last day is other terms too.
    await expectNothingChanged(() => invite(PIA, ['sami.new@example.com'], 'sales', '2027-01-31'), 'already_invited');
  });

  // SAFETY: mutation check: removed the `take_back` rule from invite's check of an expired invitation -> this test failed (an Admin closed an Owner invitation)
  it('an Admin cannot close an expired Owner invitation by inviting the address as Sales', async () => {
    await inviteOwner();
    later();
    await expectNothingChanged(() => invite(LINA, ['sami.new@example.com'], 'sales'), 'owner_only');
  });

  it('replacing an expired invitation takes the old one back in the audit log, before the new one', async () => {
    const [old] = await invite(LINA, [EMAIL.adam], 'sales');
    later();
    mark = (await platformLog()).length;
    const [fresh] = await invite(PIA, [EMAIL.adam], 'support');
    expect((await newEntries()).map((e) => [e.action, e.actor_id, e.subject_id])).toEqual([
      ['operator.invitation_withdrawn', PIA, old?.invitation.id],
      ['operator.invited', PIA, fresh?.invitation.id],
    ]);
  });
});

// Review S4: a last day is today or later, an Owner has none, and it can be changed from the person's page.
describe('AIV-P2-203: a last day', () => {
  it('sets and clears a person’s last day under the team rules, audited with the day before and after', async () => {
    const operatorId = await idOf(EMAIL.rania);
    await consoleTeam.setLastDay({ actorId: LINA, operatorId, lastDay: '2027-01-31' });
    now = new Date('2027-02-01T00:00:00.000Z');
    expect(await team.roleOf(EMAIL.rania)).toBeNull();
    now = new Date('2026-12-26T09:00:00.000Z');
    await consoleTeam.setLastDay({ actorId: LINA, operatorId, lastDay: null });
    expect((await newEntries()).map((e) => [e.action, e.actor_id, e.before, e.after])).toEqual([
      [
        'operator.changed',
        LINA,
        { operatorRole: 'support', operatorPaused: false },
        { operatorRole: 'support', operatorPaused: false, operatorLastDay: '2027-01-31' },
      ],
      [
        'operator.changed',
        LINA,
        { operatorRole: 'support', operatorPaused: false, operatorLastDay: '2027-01-31' },
        { operatorRole: 'support', operatorPaused: false },
      ],
    ]);
  });

  // SAFETY: mutation check: changeRole no longer passed the stored last day to teamRule -> this test failed (it read `second_person`, and an agreed change hit the database check)
  it('someone with a last day is not made an Owner until it is cleared, and the refusal says why', async () => {
    const operatorId = await idOf(EMAIL.rania);
    await consoleTeam.setLastDay({ actorId: PIA, operatorId, lastDay: '2027-01-31' });
    mark = (await platformLog()).length;
    await expectNothingChanged(
      () => consoleTeam.changeRole({ actorId: PIA, operatorId, role: 'owner' }),
      'owner_no_last_day',
    );
    await consoleTeam.setLastDay({ actorId: PIA, operatorId, lastDay: null });
    await expectNothingChanged(
      () => consoleTeam.changeRole({ actorId: PIA, operatorId, role: 'owner' }),
      'second_person',
    );
  });

  // SAFETY: mutation check: emptied `notPast` in team.ts -> this test failed (a last day gone by was stored)
  it('a day gone by, on the injected clock, is refused for an invitation and for a person; today is not', async () => {
    const operatorId = await idOf(EMAIL.rania);
    await expectNothingChanged(() => invite(PIA, [EMAIL.adam], 'sales', '2026-12-25'), 'last_day_past');
    await expectNothingChanged(
      () => consoleTeam.setLastDay({ actorId: PIA, operatorId, lastDay: '2026-12-25' }),
      'last_day_past',
    );
    await consoleTeam.setLastDay({ actorId: PIA, operatorId, lastDay: '2026-12-26' });
    expect(await team.roleOf(EMAIL.rania)).toBe('support');
  });

  it('an Owner gets none; an Admin sets none on an Owner; nobody sets their own; a configured Owner’s is not changed', async () => {
    const sami = await idOf(EMAIL.sami);
    const day = '2027-01-31';
    await expectNothingChanged(
      () => consoleTeam.setLastDay({ actorId: PIA, operatorId: sami, lastDay: day }),
      'owner_no_last_day',
    );
    await expectNothingChanged(
      () => consoleTeam.setLastDay({ actorId: LINA, operatorId: sami, lastDay: day }),
      'owner_only',
    );
    await expectNothingChanged(
      async () => consoleTeam.setLastDay({ actorId: LINA, operatorId: await idOf(EMAIL.lina), lastDay: day }),
      'self',
    );
    await expectNothingChanged(
      async () => consoleTeam.setLastDay({ actorId: THEO, operatorId: await idOf(EMAIL.pia), lastDay: day }),
      'configured_owner',
    );
    await expectNothingChanged(
      async () => consoleTeam.setLastDay({ actorId: RANIA, operatorId: await idOf(EMAIL.tom), lastDay: day }),
      'role_refused',
    );
  });
});

// Review S6: signing a person out holds no team lock and no transaction while identity ends their sessions.
describe('AIV-P2-203: "Sign out everywhere" holds nothing while the sessions end', () => {
  // SAFETY: mutation check: called `revoke` inside the locked transaction again -> this test failed (the Owner rows were locked: `nowait` was refused)
  it('the revoke runs with the team’s rows unlocked, and the audit entry is written after it', async () => {
    const operatorId = await idOf(EMAIL.rania);
    const seen: unknown[] = [];
    const revoke = async () => {
      // Another connection can lock every team row at once: the sign-out holds none of them now.
      await app.transaction((tx) => tx.execute(sql`select id from ops.operator for update nowait`));
      seen.push((await newEntries()).map((e) => e.action));
    };
    expect(await consoleTeam.signOut({ actorId: LINA, operatorId }, revoke)).toBe(true);
    expect(seen).toEqual([[]]);
    expect((await newEntries()).map((e) => e.action)).toEqual(['operator.signed_out']);
  });
});

// Review: the two-owner rule through the console contract, with two removals at once.
describe('AIV-P2-203: two Owners removed at once', () => {
  it('each asked by Pia and agreed by the other Owner: one goes through, and two Owners are left', async () => {
    configured = new Set([EMAIL.pia]);
    const [sami, lina] = [await idOf(EMAIL.sami), await idOf(EMAIL.lina)];
    await team.change({ actorId: PIA, operatorId: lina, role: 'owner' });
    const [bySami, byLina] = [await askOwner(removal(lina)), await askOwner(removal(sami))];
    const both = await Promise.allSettled([
      consoleTeam.remove(
        { actorId: PIA, operatorId: lina, toUserId: null },
        { agreed: agreed(bySami, removal(lina), SAMI) },
      ),
      consoleTeam.remove(
        { actorId: PIA, operatorId: sami, toUserId: null },
        { agreed: agreed(byLina, removal(sami), LINA) },
      ),
    ]);
    expect(both.map((r) => r.status).toSorted()).toEqual(['fulfilled', 'rejected']);
    const owners = (await operators()).filter((o) => o.role === 'owner' && !o.paused);
    // Pia, named in configuration, and exactly one of the two.
    expect(owners.map((o) => o.email).filter((email) => email !== EMAIL.theo)).toHaveLength(2);
  });
});

describe('the person page', () => {
  it('reads one person with the day they joined; nobody for an unknown id', async () => {
    const person = await consoleTeam.person(await idOf(EMAIL.rania));
    expect(person).toMatchObject({
      email: EMAIL.rania,
      role: 'support',
      paused: false,
      userId: RANIA,
      configured: false,
    });
    expect(person?.joinedAt).toBeInstanceOf(Date);
    expect(await consoleTeam.person(crypto.randomUUID())).toBeNull();
  });
});
