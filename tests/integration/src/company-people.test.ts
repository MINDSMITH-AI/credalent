import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db, type Tx } from '@credalent/db';
import { createConsumer, type Handler } from '@credalent/db/consumer';
import type { QueueEmailInput, TemplateName } from '@credalent/notifications';
import {
  createEmailHandler,
  createNotifications,
  NOTIFICATIONS_QUEUE,
  queueSignInHelp,
} from '@credalent/notifications/composition';
import {
  WorkspaceError,
  type CompanyPeopleConsole,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { createCompanyPeople, createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recheckReads } from './recheckReads.ts';

// AIV-P2-204 (ADR-029 point 7, ADR-012 points 6 to 8): what an operator reads of a company's people, "Help to sign in"
// and an invitation's "Send again", against real PostgreSQL as the non-owner aivera_app role under the tenant policies.
// Synthetic cast only (personas.md). Who may call them (the operator roles) is apps/web server/operator.test.ts.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const OMAR = '0190d4a2-0000-7000-8000-00000000c0a1'; // Omar Agency, admin of Gulf Talent Partners
const LAYLA = '0190d4a2-0000-7000-8000-00000000c0a2'; // Layla Haddad, recruiter
const HUDA = '0190d4a2-0000-7000-8000-00000000c0a4'; // Huda Client, hiring owner
const PAUSED = '0190d4a2-0000-7000-8000-00000000c0a6'; // paused in Gulf Talent Partners
const GONE = '0190d4a2-0000-7000-8000-00000000c0a5'; // removed from Gulf Talent Partners
const TARIQ = '0190d4a2-0000-7000-8000-00000000c0b1'; // Tariq Agency, admin of Harbour Talent
const RANIA = '0190d4a2-0000-7000-8000-00000000c0f3'; // Rania K, on Credalent support
const SOFIA = 'sofia@example.com';

const START = new Date('2026-12-27T06:00:00Z');
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
let now = START;
const clock = () => now;

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let audit: AuditContract;
let workspaces: WorkspacesContract;
let people: CompanyPeopleConsole;
let gulf: string;
let harbour: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const rows = async (query: ReturnType<typeof sql>) => [...(await admin.execute<Record<string, unknown>>(query))];

/** The emails as they were queued: the sealed row cannot be read back, so the real module is wrapped. */
const KEY = Buffer.alloc(32, 7).toString('base64');
const queued: QueueEmailInput<TemplateName>[] = [];
const real = createNotifications({
  encryptionKey: KEY,
  origin: 'https://credalent.example',
  synthetic: true,
  now: clock,
});
const notifications: Pick<typeof real, 'queueEmail'> = {
  queueEmail: (ctx, input) => {
    queued.push(input as QueueEmailInput<TemplateName>);
    return real.queueEmail(ctx, input);
  },
};
const rania = { name: 'Rania K', shortName: 'Rania', email: 'rania.k@example.com', workspace: 'Credalent' };

/** "Help to sign in" as the console wires it (apps/web server/operator.ts). */
const help = (userId: string, workspaceId = gulf, to = 'olivia.thompson@example.com') =>
  people.helpToSignIn({ operatorId: RANIA, workspaceId, userId }, (tx) =>
    queueSignInHelp(notifications, tx, {
      workspaceId,
      userId,
      to,
      causedBy: crypto.randomUUID(),
      sender: rania,
      data: { link: 'https://credalent.example/sign-in' },
      now,
    }),
  );
const helpEmails = () =>
  rows(sql`select workspace_id, member_id, status from notifications.message where template = 'sign-in-help'`);
const gulfLog = (action: string) =>
  rows(sql`select action, actor_type, actor_id, subject_type, subject_id from audit.entry
    where workspace_id = ${gulf} and action = ${action} order by seq`);
/** The platform log is append-only, so each test reads what was added since it began. */
let logged = 0;
const platformLog = async () =>
  (
    await rows(
      sql`select action, actor_id, subject_type, subject_id, note, before, after from audit.platform_entry order by id`,
    )
  ).slice(logged);

const asOmar = <T>(fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId: OMAR, secondFactor: true }, gulf, fn);
const invite = (email: string, role: 'recruiter' | 'interviewer' = 'recruiter', workspace = gulf, by = OMAR) =>
  workspaces.withWorkspace({ userId: by, secondFactor: true }, workspace, (ctx) =>
    workspaces.inviteMember(ctx, { email, role, title: 'Head of QA', jobIds: [], clientIds: [], name: 'Sofia F' }),
  );
const addMember = (workspaceId: string, userId: string, role: string, status = 'active') =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status, title)
        values (${workspaceId}, ${userId}, ${role}, ${status}, 'Recruiting lead')`,
    ),
  );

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
  people = createCompanyPeople(app, audit, clock);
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
  await addMember(gulf, LAYLA, 'recruiter');
  await addMember(gulf, HUDA, 'hiring_owner');
  await addMember(gulf, PAUSED, 'recruiter', 'paused');
  await addMember(gulf, GONE, 'recruiter', 'removed');
});

afterAll(async () => {
  await app.$client.end();
  await admin.$client.end();
  await container.stop();
});

beforeEach(async () => {
  now = START;
  queued.length = 0;
  await admin.execute(sql`delete from notifications.message`);
  await admin.execute(sql`delete from workspaces.invitation`);
  logged = 0;
  logged = (await platformLog()).length;
});

describe('Scenario: The people of one company', () => {
  // SAFETY: mutation check: added `title: i.title` to the invitations and `title` to the members listPeople returns -> this test failed
  it('gives active members by id and role and the open invitations, and no other field', async () => {
    const { invitation } = await invite(SOFIA, 'recruiter');
    now = new Date(START.getTime() + 8 * DAY);
    const { invitation: hana } = await invite('hana@example.com');
    await invite('other@example.com', 'recruiter', harbour, TARIQ);
    expect(await people.listPeople(gulf)).toEqual({
      members: [
        { userId: OMAR, role: 'admin', paused: false, usesPlace: true },
        { userId: LAYLA, role: 'recruiter', paused: false, usesPlace: true },
        // A hiring owner is free (ADR-029 point 12); a paused person is still on the team, with their place.
        { userId: HUDA, role: 'hiring_owner', paused: false, usesPlace: false },
        { userId: PAUSED, role: 'recruiter', paused: true, usesPlace: true },
      ],
      invitations: [
        {
          id: hana.id,
          email: 'hana@example.com',
          role: 'recruiter',
          invitedBy: OMAR,
          sentAt: now,
          expired: false,
        },
        // Sent 8 days ago with the 7 days of the workspace's setting: "Link ended".
        {
          id: invitation.id,
          email: SOFIA,
          role: 'recruiter',
          invitedBy: OMAR,
          sentAt: START,
          expired: true,
        },
      ],
    });
  });

  it('a group narrows nothing here: the operator is no member, and the read names no group', async () => {
    const before = await people.listPeople(gulf);
    const group = await asOmar((ctx) =>
      workspaces.createGroup(ctx, { name: 'Payments desk', leaderUserId: LAYLA, clientIds: [], jobIds: [] }),
    );
    expect(await people.listPeople(gulf)).toEqual(before);
    expect(before?.members.map((m) => m.userId)).toContain(LAYLA);
    await asOmar((ctx) => workspaces.deleteGroup(ctx, group.id));
  });

  it('an accepted or taken-back invitation is not listed, and a workspace that does not exist is null', async () => {
    const { invitation } = await invite(SOFIA);
    await asOmar((ctx) => workspaces.revokeInvitation(ctx, invitation.id));
    expect((await people.listPeople(gulf))?.invitations).toEqual([]);
    expect(await people.listPeople(crypto.randomUUID())).toBeNull();
  });

  // SAFETY: mutation check: `alter table workspaces.member disable row level security` (and the same for invitation) before the read -> this test failed (Tariq and Harbour's invitation were read)
  it('the tenant policy alone keeps another workspace out: with no workspace filter, only this company is read', async () => {
    await invite(SOFIA);
    await invite('other@example.com', 'recruiter', harbour, TARIQ);
    const read = await withWorkspace(app, gulf, async (tx: Tx) => ({
      members: [...(await tx.execute<{ user_id: string }>(sql`select user_id from workspaces.member`))],
      invitations: [...(await tx.execute<{ email: string }>(sql`select email from workspaces.invitation`))],
    }));
    expect(read.members.map((m) => m.user_id).toSorted()).toEqual([OMAR, LAYLA, HUDA, PAUSED, GONE].toSorted());
    expect(read.invitations).toEqual([{ email: SOFIA }]);
    // And the named read, asked for one workspace, never answers with another's people.
    expect((await people.listPeople(harbour))?.members).toEqual([
      { userId: TARIQ, role: 'admin', paused: false, usesPlace: true },
    ]);
  });

  it('the opening is one platform entry with ids only', async () => {
    await audit.recordPlatform({
      actorId: RANIA,
      action: 'ops.workspace_people_viewed',
      subject: { type: 'workspace', id: gulf },
    });
    expect(await platformLog()).toEqual([
      {
        action: 'ops.workspace_people_viewed',
        actor_id: RANIA,
        subject_type: 'workspace',
        subject_id: gulf,
        note: null,
        before: null,
        after: null,
      },
    ]);
  });
});

/** Delivers the queued "how to sign in" emails to the worker's handler, with the membership read the worker uses. */
async function deliver() {
  const events = await admin.execute<{ id: string; type: string; payload: unknown; workspace_id: string }>(sql`
    select o.id, o.type, o.payload, o.workspace_id from notifications.outbox o
    join notifications.message m on m.id = (o.payload->>'messageId')::uuid
    where m.template = 'sign-in-help' and m.status = 'queued'`);
  const bodies: { recipients: { to: { address: string }[] } }[] = [];
  const consumer = createConsumer({
    db: app,
    queue: NOTIFICATIONS_QUEUE,
    now: clock,
    handlers: [
      createEmailHandler({
        encryptionKey: KEY,
        recheck: recheckReads,
        now: clock,
        acs: {
          endpoint: 'https://acs.credalent.example',
          senderAddress: 'DoNotReply@credalent.example',
          token: async () => 'test-token',
          fetch: async (_url, init) => {
            bodies.push(JSON.parse(String(init?.body)) as (typeof bodies)[number]);
            return Response.json({ id: `acs-${bodies.length}` }, { status: 202 });
          },
        },
      }) as Handler<unknown>,
    ],
  });
  for (const event of events)
    await consumer.handle({
      body: {
        id: event.id,
        type: event.type,
        payload: event.payload,
        workspaceId: event.workspace_id,
        occurredAt: now.toISOString(),
        correlationId: null,
      },
      deliveryCount: 1,
      complete: async () => {},
      abandon: async () => {},
      deadLetter: async () => {},
    });
  return bodies.flatMap((b) => b.recipients.to.map((to) => to.address));
}
const setStatus = (userId: string, status: string) =>
  admin.execute(
    sql`update workspaces.member set status = ${status} where workspace_id = ${gulf} and user_id = ${userId}`,
  );

describe('Scenario: Help someone sign in', () => {
  it('one email, kept with the company the person was helped in, audited last in both logs by ids only', async () => {
    const before = (await gulfLog('member.sign_in_help_sent')).length;
    expect(await help(LAYLA)).toBe('sent');
    expect(await helpEmails()).toEqual([{ workspace_id: gulf, member_id: LAYLA, status: 'queued' }]);
    expect(queued).toEqual([
      expect.objectContaining({
        template: 'sign-in-help',
        to: 'olivia.thompson@example.com',
        data: { link: 'https://credalent.example/sign-in' },
      }),
    ]);
    expect((await gulfLog('member.sign_in_help_sent')).slice(before)).toEqual([
      {
        action: 'member.sign_in_help_sent',
        actor_type: 'operator',
        actor_id: RANIA,
        subject_type: 'member',
        subject_id: LAYLA,
      },
    ]);
    const platform = await platformLog();
    expect(platform).toEqual([
      {
        action: 'member.sign_in_help_sent',
        actor_id: RANIA,
        subject_type: 'member',
        subject_id: LAYLA,
        note: null,
        before: null,
        after: { workspaceId: gulf },
      },
    ]);
    // No address or name in the stored email row or either log (AGENTS.md 1.2).
    const stored = await rows(sql`select m::text as row from notifications.message m`);
    expect(JSON.stringify([stored, platform])).not.toMatch(/example\.com|Olivia|Rania/);
    // Another company's scope reads none of it, and the pool is left with no scope.
    expect(await withWorkspace(app, harbour, (tx) => tx.execute(sql`select 1 from notifications.message`))).toEqual([]);
    expect(await app.execute(sql`select current_setting('app.workspace_id', true) as scope`)).toEqual([{ scope: '' }]);
  });

  // SAFETY: mutation check: removed `if (recent) return;` from queueSignInHelp -> this test failed (two emails within the hour)
  it('at most one an hour per person: a second press sends nothing and records nothing, and a later one sends', async () => {
    expect(await help(LAYLA)).toBe('sent');
    now = new Date(START.getTime() + HOUR - 1000);
    expect(await help(LAYLA)).toBe('limited');
    expect(await helpEmails()).toHaveLength(1);
    expect(await platformLog()).toHaveLength(1);
    // Another person is not held back by her hour.
    expect(await help(HUDA)).toBe('sent');
    now = new Date(START.getTime() + HOUR + 1000);
    expect(await help(LAYLA)).toBe('sent');
    expect((await helpEmails()).filter((m) => m['member_id'] === LAYLA)).toHaveLength(2);
  });

  // SAFETY: mutation check: queued the row in the reserved Credalent tenant (workspaceId 000…0, as first built) in
  // helpToSignIn's send -> this test failed (the worker found no such member and cancelled it; nothing reached ACS)
  it('the worker sends it: the queued email passes the membership re-check and reaches the member', async () => {
    expect(await help(LAYLA)).toBe('sent');
    expect(await deliver()).toEqual(['olivia.thompson@example.com']);
    expect(await helpEmails()).toEqual([{ workspace_id: gulf, member_id: LAYLA, status: 'sent' }]);
  });

  // SAFETY: mutation check: left `memberId` off the row in queueSignInHelp -> this test failed (the removed person was emailed)
  // SAFETY: mutation check: removed `notInArray(message.status, ['cancelled', 'failed'])` -> this test failed (the next help was "limited")
  it('someone removed between the press and the send gets nothing, and that email does not count against the hour', async () => {
    expect(await help(LAYLA)).toBe('sent');
    await setStatus(LAYLA, 'removed');
    try {
      expect(await deliver()).toEqual([]);
      expect(await helpEmails()).toEqual([{ workspace_id: gulf, member_id: LAYLA, status: 'cancelled' }]);
    } finally {
      await setStatus(LAYLA, 'active');
    }
    // Back in the company within the hour: the cancelled email holds nobody back.
    expect(await help(LAYLA)).toBe('sent');
    expect(await deliver()).toEqual(['olivia.thompson@example.com']);
    // One the provider refused does not count either; one that was sent does.
    await admin.execute(sql`update notifications.message set status = 'failed' where status = 'sent'`);
    expect(await help(LAYLA)).toBe('sent');
    expect(await help(LAYLA)).toBe('limited');
  });

  // SAFETY: mutation check: removed the status check from helpToSignIn -> this test failed (a suspended company's member was emailed)
  it('a workspace that is suspended, or still waiting, is refused: nobody signs in to it', async () => {
    for (const status of ['suspended', 'pending_approval', 'rejected']) {
      await admin.execute(sql`update workspaces.workspace set status = ${status} where id = ${gulf}`);
      try {
        expect(await help(LAYLA)).toBe('not_active');
      } finally {
        await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${gulf}`);
      }
    }
    expect(await helpEmails()).toEqual([]);
    expect(await platformLog()).toEqual([]);
  });

  // SAFETY: mutation check: removed the pg_advisory_xact_lock from queueSignInHelp -> this test failed (both presses sent)
  it('two presses at once send one email', async () => {
    const results = await Promise.all(Array.from({ length: 4 }, () => help(LAYLA)));
    expect(results.toSorted()).toEqual(['limited', 'limited', 'limited', 'sent']);
    expect(await helpEmails()).toHaveLength(1);
    expect(await platformLog()).toHaveLength(1);
  });

  // SAFETY: mutation check: removed the `findMember` check from helpToSignIn -> this test failed (Tariq was emailed through Gulf)
  it('Scenario: One workspace only: a member of another workspace, or one removed or paused, is not found', async () => {
    // Paused too: they are refused on sign-in until the company resumes them, and the worker would send them nothing.
    for (const userId of [TARIQ, GONE, PAUSED, crypto.randomUUID()])
      await expect(help(userId)).rejects.toEqual(new WorkspaceError('not_found'));
    await expect(help(LAYLA, harbour)).rejects.toEqual(new WorkspaceError('not_found'));
    expect(await helpEmails()).toEqual([]);
    expect(queued).toEqual([]);
    expect(await platformLog()).toEqual([]);
  });

  it('a person the company paused, as its own "Pause" writes it, is listed as paused and gets no help until resumed', async () => {
    await asOmar((ctx) => workspaces.pauseMember(ctx, LAYLA));
    try {
      expect((await people.listPeople(gulf))?.members).toContainEqual({
        userId: LAYLA,
        role: 'recruiter',
        paused: true,
        usesPlace: true,
      });
      await expect(help(LAYLA)).rejects.toEqual(new WorkspaceError('not_found'));
      // The worker's own read agrees: a paused person is no active member, so an email queued before the pause is not sent.
      expect(await withWorkspace(app, gulf, (tx) => recheckReads.member(tx, gulf, LAYLA, null))).toBe(false);
    } finally {
      await asOmar((ctx) => workspaces.resumeMember(ctx, LAYLA));
    }
    expect(await help(LAYLA)).toBe('sent');
  });

  it('an email that cannot be queued sends nothing and records nothing', async () => {
    await expect(help(LAYLA, gulf, 'not an address')).rejects.toThrow();
    expect(await helpEmails()).toEqual([]);
    expect(await platformLog()).toEqual([]);
  });
});

/**
 * "Send again" as the console wires it: the new token goes to the email only. `sent` is what the test saw of it;
 * `claims` counts how often the members limit was claimed, and `full` is what that claim answers.
 */
const resend = (invitationId: string, workspaceId = gulf, full = false) => {
  const sent: { to: string; token: string; inviterActive: boolean }[] = [];
  let claims = 0;
  return people
    .resendInvitation(
      { operatorId: RANIA, workspaceId, invitationId },
      async (tx, invitation, token, inviterActive) => {
        sent.push({ to: invitation.email, token, inviterActive });
        await notifications.queueEmail(
          { tx, workspaceId },
          {
            template: 'member-invitation',
            to: invitation.email,
            causedBy: invitation.id,
            sender: {
              name: 'Omar Agency',
              shortName: 'Omar',
              email: 'omar@example.com',
              workspace: 'Gulf Talent Partners',
            },
            data: {
              role: invitation.role,
              scope: null,
              expiresAt: invitation.expiresAt,
              link: `https://credalent.example/invite?token=${token}`,
            },
          },
        );
      },
      async () => {
        claims += 1;
        return full;
      },
    )
    .then((result) => ({ result, sent, claims }));
};

describe('Scenario: Send an invitation again', () => {
  // SAFETY: mutation check: returned `token` from resendInvitation -> this test failed (the operator was given the link)
  it('a new link is emailed to that address, the old one opens nothing, and the operator is given no link', async () => {
    const { invitation, token: old } = await invite(SOFIA);
    now = new Date(START.getTime() + 8 * DAY);
    expect((await workspaces.findInvitation(old))?.state).toBe('expired');
    const before = (await gulfLog('invitation.link_reissued')).length;

    const { result, sent } = await resend(invitation.id);

    // A word, never the link.
    expect(result).toBe('sent');
    // The list says when it was last sent, not when it was first made.
    expect((await people.listPeople(gulf))?.invitations.find((i) => i.id === invitation.id)).toMatchObject({
      sentAt: now,
      expired: false,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe(SOFIA);
    expect(await workspaces.findInvitation(old)).toBeNull();
    expect(await workspaces.findInvitation(sent[0]?.token ?? '')).toMatchObject({
      state: 'open',
      invitation: { id: invitation.id, email: SOFIA, channel: 'email' },
    });
    expect(
      await rows(sql`select template, workspace_id, caused_by from notifications.message where status = 'queued'`),
    ).toEqual([{ template: 'member-invitation', workspace_id: gulf, caused_by: invitation.id }]);
    expect((await gulfLog('invitation.link_reissued')).slice(before)).toEqual([
      {
        action: 'invitation.link_reissued',
        actor_type: 'operator',
        actor_id: RANIA,
        subject_type: 'invitation',
        subject_id: invitation.id,
      },
    ]);
    const platform = await platformLog();
    expect(platform).toEqual([
      {
        action: 'invitation.link_reissued',
        actor_id: RANIA,
        subject_type: 'invitation',
        subject_id: invitation.id,
        note: null,
        before: null,
        after: { workspaceId: gulf },
      },
    ]);
    // Neither log holds the address or the link.
    const logs = JSON.stringify([platform, await rows(sql`select e::text as row from audit.entry e`)]);
    expect(logs).not.toContain(SOFIA);
    expect(logs).not.toContain(sent[0]?.token.split('.')[1]);
  });

  // SAFETY: mutation check: removed the `placesFull` claim from resendInvitation -> this test failed (the ended recruiter invitation was sent at the limit)
  it('an invitation whose link ended claims a place again when its role uses one, and is refused when there is none', async () => {
    const { invitation } = await invite(SOFIA, 'recruiter');
    const { invitation: guest } = await asOmar((ctx) =>
      workspaces.inviteMember(ctx, {
        email: 'dana@example.com',
        role: 'interviewer',
        title: null,
        jobIds: [crypto.randomUUID()],
        clientIds: [],
      }),
    );
    // Still open: it holds its place already, so nothing is claimed.
    expect(await resend(invitation.id, gulf, true)).toMatchObject({ result: 'sent', claims: 0 });
    now = new Date(START.getTime() + 8 * DAY);
    const stored = () =>
      rows(sql`select token_hash, expires_at from workspaces.invitation where id = ${invitation.id}`);
    const [before, entries, emails] = [await stored(), (await platformLog()).length, queued.length];
    expect(await resend(invitation.id, gulf, true)).toEqual({ result: 'places_full', sent: [], claims: 1 });
    // Nothing was written: the same link, still ended, no email and no entry.
    expect(await stored()).toEqual(before);
    expect(queued).toHaveLength(emails);
    expect(await platformLog()).toHaveLength(entries);
    // An interviewer uses no place: sent at the limit, with no claim.
    expect(await resend(guest.id, gulf, true)).toMatchObject({ result: 'sent', claims: 0 });
    // With a place free the ended invitation is sent, after one claim.
    expect(await resend(invitation.id, gulf, false)).toMatchObject({ result: 'sent', claims: 1 });
  });

  // SAFETY: mutation check: removed the status check from resendInvitation -> this test failed (a suspended company's invitee was emailed)
  it('a workspace that is not active sends nothing: its invitee could not join anyway', async () => {
    const { invitation, token } = await invite(SOFIA);
    for (const status of ['suspended', 'pending_approval', 'rejected']) {
      await admin.execute(sql`update workspaces.workspace set status = ${status} where id = ${gulf}`);
      try {
        expect(await resend(invitation.id)).toEqual({ result: 'not_active', sent: [], claims: 0 });
      } finally {
        await admin.execute(sql`update workspaces.workspace set status = 'active' where id = ${gulf}`);
      }
    }
    expect((await workspaces.findInvitation(token))?.state).toBe('open');
    expect(await platformLog()).toEqual([]);
  });

  // SAFETY: mutation check: passed `true` for inviterActive whatever the inviter's status -> this test failed
  it('says whether the inviter is still an active member, so no email is signed by someone who left', async () => {
    const { invitation } = await invite(SOFIA, 'recruiter', gulf, OMAR);
    expect((await resend(invitation.id)).sent[0]?.inviterActive).toBe(true);
    for (const status of ['paused', 'removed']) {
      await setStatus(OMAR, status);
      try {
        expect((await resend(invitation.id)).sent[0]?.inviterActive).toBe(false);
      } finally {
        await setStatus(OMAR, 'active');
      }
    }
  });

  it('the invited person joins with the new link', async () => {
    const { invitation } = await invite(SOFIA);
    const { sent } = await resend(invitation.id);
    const sofia = crypto.randomUUID();
    await workspaces.acceptInvitation({ userId: sofia, email: SOFIA }, sent[0]?.token ?? '');
    expect((await people.listPeople(gulf))?.members).toContainEqual({
      userId: sofia,
      role: 'recruiter',
      paused: false,
      usesPlace: true,
    });
    await admin.execute(sql`delete from workspaces.member where user_id = ${sofia}`);
  });

  // SAFETY: mutation check: removed the workspace filter from replaceInvitationToken -> still passed (the tenant policy refuses it); with row-level security on workspaces.invitation disabled as well -> this test failed
  it('Scenario: One workspace only: an invitation of another workspace, an accepted or a taken-back one is not found', async () => {
    const { invitation, token } = await invite(SOFIA);
    const { invitation: theirs, token: theirToken } = await invite('other@example.com', 'recruiter', harbour, TARIQ);
    await expect(resend(theirs.id)).rejects.toEqual(new WorkspaceError('invitation_invalid'));
    await expect(resend(invitation.id, harbour)).rejects.toEqual(new WorkspaceError('invitation_invalid'));
    await expect(resend(crypto.randomUUID())).rejects.toEqual(new WorkspaceError('invitation_invalid'));
    await asOmar((ctx) => workspaces.revokeInvitation(ctx, invitation.id));
    await expect(resend(invitation.id)).rejects.toEqual(new WorkspaceError('invitation_invalid'));
    // Nothing was sent, and both links are as they were.
    expect(queued).toEqual([]);
    expect(await platformLog()).toEqual([]);
    expect((await workspaces.findInvitation(theirToken))?.state).toBe('open');
    expect((await workspaces.findInvitation(token))?.state).toBe('revoked');
  });

  it('an email that cannot be queued leaves the old link working', async () => {
    const { invitation, token } = await invite(SOFIA);
    await expect(
      people.resendInvitation(
        { operatorId: RANIA, workspaceId: gulf, invitationId: invitation.id },
        async () => {
          throw new Error('email is not configured');
        },
        async () => false,
      ),
    ).rejects.toThrow('email is not configured');
    expect((await workspaces.findInvitation(token))?.state).toBe('open');
    expect(await platformLog()).toEqual([]);
  });
});
