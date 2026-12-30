import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import {
  candidateAccountsIn,
  createCandidateAccounts,
  linkAnsweredRequest,
  submitApplication,
  type LinkPorts,
} from '@credalent/candidate-accounts/composition';
import { createConsumer, type Delivery, type Handler } from '@credalent/db/consumer';
import {
  createDb,
  migrateModules,
  MODULES,
  withCandidateAccount,
  withWorkspace,
  type Db,
  type Tx,
} from '@credalent/db';
import { createRelay } from '@credalent/db/relay';
import type { Envelope } from '@credalent/db/outbox';
import { EmailQueuedV1 } from '@credalent/notifications';
import {
  createCandidateInbox,
  createCandidateNotificationPurge,
  createEmailHandler,
  createNotifications,
  NOTIFICATIONS_QUEUE,
} from '@credalent/notifications/composition';
import { seedDemo } from '@credalent/seed';
import { createCandidateQuestions, createSupportConsole, createSupportPurge } from '@credalent/support/composition';
import { activeMemberAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { recheckReads } from './recheckReads.ts';

// AIV-P2-193 and AIV-P2-194 against real PostgreSQL as aivera_app: a candidate's notifications and questions, through
// apps/web's own wiring (server/candidateNotifications.ts) over the demo seed. Synthetic cast only (personas.md).

const KEY = Buffer.alloc(32, 7).toString('base64');
const NOW = new Date('2026-12-01T05:00:00.000Z');
const SARA = '0190d4a2-0000-7000-8000-00000000c193'; // Sara's candidate account
const OTHER = '0190d4a2-0000-7000-8000-00000000c194'; // another candidate's account
const PIA = '0190d4a2-0000-7000-8000-00000000b0f1'; // operator

const web = vi.hoisted(() => {
  // The app's env is read by the portal My applications uses; nothing here connects with this URL.
  process.env['APP_ENV'] = 'local';
  process.env['DATABASE_URL'] = 'postgres://unused:unused@localhost:1/unused';
  return { db: (): unknown => null, pilot: false, outbound: null as unknown, session: null as string | null };
});
vi.mock('../../../apps/web/src/server/db.ts', () => ({ getDb: () => web.db(), getSideDb: () => web.db() }));
vi.mock('../../../apps/web/src/server/auth.ts', () => ({
  getIdentity: () => ({ getUser: async () => ({ email: 'sara.alqahtani@example.com', displayName: null }) }),
}));
vi.mock('../../../apps/web/src/server/flags.ts', () => ({ pilotMode: () => web.pilot, candidateSite: () => {} }));
vi.mock('../../../apps/web/src/server/candidateAuth.ts', () => ({
  getCandidateSessionUserId: async () => web.session,
}));
vi.mock('../../../apps/web/src/server/notifications.ts', () => ({ getNotifications: () => web.outbound }));

type Item = {
  id: string;
  subject: string;
  needsYou: boolean;
  isNew: boolean;
  updatedAt: Date;
  jobTitle: string;
  moved: boolean;
};
type Web = {
  readMyNotifications(userId: string): Promise<{ items: Item[]; choices: Record<string, boolean> }>;
  clearMyNotification(userId: string, id: string, undo: boolean): Promise<void>;
  markMyNotificationsRead(userId: string): Promise<void>;
};
// Variable paths: the app's own tsconfig checks these files, not this suite's.
const server = (name: string) => import(join(import.meta.dirname, '../../../apps/web/src/server', name));
const { readMyNotifications, clearMyNotification, markMyNotificationsRead } = (await server(
  'candidateNotifications.ts',
)) as Web;
const { setMyEmailChoice } = (await server('candidateMutes.ts')) as {
  setMyEmailChoice(userId: string, subject: string, email: boolean): Promise<void>;
};
const { supportAnswerEmail } = (await server('supportAnswerEmail.ts')) as {
  supportAnswerEmail(tx: unknown, reply: { accountId: string; messageId: string }): Promise<void>;
};
const { lockAccount, muteNewLink, claimGuestApplications } = (await server('candidateMutes.ts')) as {
  lockAccount(tx: unknown, accountId: string): Promise<unknown>;
  muteNewLink(tx: unknown, accountId: string, workspaceId: string, candidateId: string): Promise<void>;
  claimGuestApplications(userId: string, verifiedEmail: string): Promise<void>;
};
const { askAsMe } = (await server('candidateNotifications.ts')) as {
  askAsMe(userId: string, input: unknown): Promise<unknown>;
};
const { deleteMine, confirmMyLinkCode, linkPorts } = (await server('candidateApplications.ts')) as {
  linkPorts(tx: Tx): LinkPorts;
  deleteMine(userId: string, verifiedEmail: string): Promise<void>;
  confirmMyLinkCode(userId: string, code: string): Promise<string>;
};

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let relayDb: Db;
let demo: string;
let sara: { id: string; applications: { id: string; jobId: string }[] };

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const notifications = () =>
  createNotifications({ encryptionKey: KEY, origin: 'https://credalent.example', synthetic: true, now: () => NOW });
const inAccount = <T>(accountId: string, work: Parameters<typeof withCandidateAccount<T>>[2]) =>
  withCandidateAccount(app, accountId, work);
const rows = async (query: ReturnType<typeof sql>) => [...(await admin.execute<Record<string, unknown>>(query))];
const subjects = (items: Item[]) => items.map((i) => i.subject).toSorted();
const mutes = () =>
  rows(sql`select candidate_id as "candidateId", subject from notifications.candidate_mute order by subject`);
const ofSubject = async (subject: string) =>
  (await readMyNotifications(SARA)).items.filter((i) => i.subject === subject);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 6 });
  relayDb = createDb(urlFor('aivera_relay'), { max: 1 });
  web.db = () => app;
  web.outbound = { notifications: notifications(), origin: 'https://credalent.example' };
  demo = await seedDemo(app, { appEnv: 'local', now: NOW });
  const [person] = await admin.execute<{ id: string }>(sql`select p.id from candidates.person p
    where p.workspace_id = ${demo} order by (select count(*) from intake.application a where a.person_id = p.id) desc,
    p.id limit 1`);
  if (!person) throw new Error('the seed made people');
  const applications = await admin.execute<{ id: string; jobId: string }>(sql`select id, job_id as "jobId"
    from intake.application where person_id = ${person.id} order by received_at`);
  sara = { id: person.id, applications: [...applications] };
  // Every application is recent and undecided, so each starts as "We received your application".
  await admin.execute(sql`update intake.application set stage = 'in_pool',
    received_at = ${NOW.toISOString()}::timestamptz - interval '2 days' where person_id = ${sara.id}`);
  const accounts = createCandidateAccounts(app, () => NOW);
  for (const { jobId } of sara.applications)
    await accounts.withAccount(SARA, async (ctx) => {
      const consent = await accounts.recordConsent(ctx, {
        purpose: 'apply_to_job',
        workspaceId: demo,
        jobId,
        textVersion: 'v1',
      });
      await accounts.linkToWorkspace(ctx, {
        consentId: consent.id,
        workspaceId: demo,
        workspaceCandidateId: sara.id,
        reason: 'applied',
      });
    });
}, 180_000);

afterAll(async () => {
  vi.useRealTimers();
  await relayDb?.$client.end();
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

/** One relay pass and the worker's email consumer over what it sent; returns what reached the mail service. */
async function send() {
  const sent: Envelope[] = [];
  await createRelay({
    db: relayDb,
    schemas: ['notifications'],
    queueFor: (type) => (type === EmailQueuedV1.type ? NOTIFICATIONS_QUEUE : undefined),
    send: async (_queue, envelope) => void sent.push(envelope),
    now: () => new Date(NOW.getTime() + 1000),
  })();
  const bodies: Record<string, unknown>[] = [];
  const consumer = createConsumer({
    db: app,
    queue: NOTIFICATIONS_QUEUE,
    now: () => NOW,
    handlers: [
      createEmailHandler({
        encryptionKey: KEY,
        recheck: recheckReads,
        now: () => NOW,
        acs: {
          endpoint: 'https://acs-aivera-dev.communication.azure.com',
          senderAddress: 'DoNotReply@credalent.example',
          token: async () => 'test-token',
          fetch: (async (_url: unknown, init?: RequestInit) => {
            bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
            return Response.json({ id: `acs-${crypto.randomUUID()}`, status: 'Running' }, { status: 202 });
          }) as typeof fetch,
        },
      }) as Handler<unknown>,
    ],
  });
  for (const body of sent) {
    const delivery: Delivery = {
      body,
      deliveryCount: 1,
      complete: async () => undefined,
      abandon: async () => undefined,
      deadLetter: async () => undefined,
    };
    await consumer.handle(delivery);
  }
  return bodies;
}

const stage = (id: string, set: ReturnType<typeof sql>) =>
  admin.execute(sql`update intake.application set ${set} where id = ${id}`);
const ask = (accountId: string, text: string, requestKey: string = crypto.randomUUID()) =>
  inAccount(accountId, (tx) => createCandidateQuestions(tx, accountId, () => new Date()).ask({ requestKey, text }));
const team = () =>
  createSupportConsole(
    app,
    createAudit(app, () => NOW),
    {
      isActiveMember: activeMemberAsSystem,
      onCandidateReply: supportAnswerEmail,
      now: () => new Date(),
    },
  );

/** A person removed it from the job: the one decision a test can write without a whole pack. */
const REMOVED = sql`stage = 'removed', removed_from_stage = 'first_pass_done', removed_by = ${PIA},
  removed_at = ${NOW.toISOString()}::timestamptz, removal_reason = 'other'`;

describe('Feature: See what happened with my applications (AIV-P2-193)', () => {
  it('Scenario: List and count: each application reads "received", and nothing needs her', async () => {
    const { items } = await readMyNotifications(SARA);
    expect(items.length).toBe(sara.applications.length);
    expect(items.every((i) => i.subject === 'received' && !i.needsYou && i.isNew && i.jobTitle)).toBe(true);
  });

  it('Scenario: Only after a person acts: a stage a scoring run moved adds nothing; a person’s removal does', async () => {
    const [first] = sara.applications;
    for (const moved of ['assessing', 'first_pass_done', 'in_process']) {
      await stage(first?.id ?? '', sql`stage = ${moved}`);
      expect(subjects((await readMyNotifications(SARA)).items)).not.toContain('news');
    }
    await stage(first?.id ?? '', REMOVED);
    expect(await ofSubject('news')).toMatchObject([{ needsYou: false }]);
    await stage(
      first?.id ?? '',
      sql`stage = 'in_pool', removed_from_stage = null, removed_by = null, removed_at = null,
      removal_reason = null`,
    );
    expect(await ofSubject('news')).toEqual([]);
  });

  it('Scenario: List and count: a booked interview needs her, and a new time reads "moved"', async () => {
    const [first] = sara.applications;
    await admin.execute(sql`delete from interviews.interview where application_id = ${first?.id ?? ''}`);
    const id = crypto.randomUUID();
    await admin.execute(sql`insert into interviews.interview (id, workspace_id, application_id, job_id, candidate_id,
      round, interviewer_user_id, scheduled_at, status, rubric_version_id, competency_ids, created_by, created_at)
      values (${id}, ${demo},
      ${first?.id ?? ''}, ${first?.jobId ?? ''}, ${sara.id}, 1, ${crypto.randomUUID()},
      ${NOW.toISOString()}::timestamptz + interval '3 days', 'scheduled', ${crypto.randomUUID()}, array[]::uuid[],
      ${crypto.randomUUID()}, ${NOW.toISOString()}::timestamptz)`);
    expect(await ofSubject('interview')).toMatchObject([{ needsYou: true, moved: false }]);
    await markMyNotificationsRead(SARA);
    await admin.execute(sql`update interviews.interview set scheduled_at = scheduled_at + interval '1 day'
      where id = ${id}`);
    expect(await ofSubject('interview')).toMatchObject([{ moved: true, isNew: true }]);
  });

  it('Scenario: Clear and undo: a cleared row stays away on the next read, and comes back on undo', async () => {
    const [row] = await ofSubject('interview');
    await clearMyNotification(SARA, row?.id ?? '', false);
    expect(await ofSubject('interview')).toEqual([]);
    await clearMyNotification(SARA, row?.id ?? '', true);
    expect(await ofSubject('interview')).toHaveLength(1);
  });

  // SAFETY: mutation check: the route read a fixed account (SARA) in place of the session's -> this test failed
  it('Scenario (AIV-P2-247): the count route answers my own number and nothing else, marks nothing seen, and refuses no session', async () => {
    const { GET } = (await import(
      join(import.meta.dirname, '../../../apps/web/src/app/(candidate)/candidates/bell/route.ts')
    )) as { GET(): Promise<Response> };
    const read = async (session: string | null) => {
      web.session = session;
      const response = await GET();
      return [response.status, await response.json(), response.headers.get('cache-control')];
    };
    const before = (await readMyNotifications(SARA)).items;
    const needsMe = before.filter((i) => i.needsYou).length;
    expect(needsMe).toBeGreaterThan(0);
    expect(await read(SARA)).toEqual([200, { waiting: needsMe }, 'private, no-store']);
    expect(await read(OTHER)).toEqual([200, { waiting: 0 }, 'private, no-store']);
    expect(await read(null)).toEqual([401, { error: 'unauthorised' }, null]);
    expect((await readMyNotifications(SARA)).items.map((i) => [i.id, i.isNew])).toEqual(
      before.map((i) => [i.id, i.isNew]),
    );
  });

  // SAFETY: mutation check: an allow-all policy added to notifications.candidate_notification -> this test failed
  it('Scenario: Only mine: another account reads and clears none, also with no filter in the query', async () => {
    const [row] = (await readMyNotifications(SARA)).items;
    await clearMyNotification(OTHER, row?.id ?? '', false);
    expect((await readMyNotifications(SARA)).items.map((i) => i.id)).toContain(row?.id);
    for (const table of ['candidate_notification', 'candidate_choice'])
      expect(
        await inAccount(OTHER, async (tx) => [
          ...(await tx.execute(sql`select 1 from ${sql.identifier('notifications')}.${sql.identifier(table)}`)),
        ]),
        table,
      ).toEqual([]);
    expect((await readMyNotifications(OTHER)).items).toEqual([]);
  });

  it('Scenario: Email choices: "News" off stops that email, the list keeps the news, an invitation still goes', async () => {
    const [first] = sara.applications;
    const queue = (template: 'application-received' | 'interview-invitation') =>
      withWorkspace(app, demo, (tx) =>
        notifications().queueEmail({ tx, workspaceId: demo }, {
          template,
          to: 'sara.alqahtani@example.com',
          causedBy: crypto.randomUUID(),
          candidateId: sara.id,
          sender: { name: 'Layla Haddad', shortName: 'Layla', email: null, workspace: 'Demo' },
          data:
            template === 'application-received'
              ? {
                  jobTitle: 'Senior AI Engineer',
                  descriptor: 'A BNPL fintech',
                  competencies: 'six',
                  receivedAt: NOW,
                  link: 'https://credalent.example/candidates/me',
                  deleteUrl: 'https://credalent.example/l/delete-1',
                }
              : {
                  jobTitle: 'Senior AI Engineer',
                  firstName: 'Sara',
                  round: 1,
                  roundName: null,
                  interviewer: 'Layla',
                  scheduledAt: new Date('2026-12-10T05:00:00.000Z'),
                  competencies: [],
                  interviewUrl: 'https://credalent.example/i/1',
                  meetingTool: null,
                  deleteUrl: 'https://credalent.example/l/delete-1',
                },
        } as never),
      );
    await send();
    await setMyEmailChoice(SARA, 'news', false);
    expect((await readMyNotifications(SARA)).choices).toMatchObject({ news: false, asked: true, interview: true });
    const off = await queue('application-received');
    expect(await send()).toEqual([]);
    expect(await rows(sql`select status from notifications.message where id = ${off.messageId}`)).toEqual([
      { status: 'cancelled' },
    ]);
    await queue('interview-invitation');
    expect(await send()).toHaveLength(1);
    await setMyEmailChoice(SARA, 'news', true);
    await queue('application-received');
    expect(await send()).toHaveLength(1);
    // The list is not an email: the news row shows whatever the switch says.
    await setMyEmailChoice(SARA, 'news', false);
    await stage(first?.id ?? '', REMOVED);
    expect(await ofSubject('news')).toHaveLength(1);
  });

  // SAFETY: mutation check: the mirror put back into readMyNotifications -> this test failed
  it('Scenario: Email choices: a page load writes no copy of the switches; a new link takes them', async () => {
    await admin.execute(sql`delete from notifications.candidate_mute`);
    await readMyNotifications(SARA);
    expect(await mutes()).toEqual([]);
    await withWorkspace(app, demo, (tx) => muteNewLink(tx, SARA, demo, sara.id));
    expect(await mutes()).toContainEqual({ candidateId: sara.id, subject: 'news' });
  });

  it('Scenario: Email choices: a guest application claimed by the account takes them', async () => {
    const guest = '0190d4a2-0000-7000-8000-00000000c195';
    const email = 'omar.haddad@example.com';
    // As candidate-accounts derives it (guestKey.ts).
    const key = createHash('sha256').update(`guest-application:${email}`).digest('hex').slice(0, 32).split('');
    key[12] = '8';
    key[16] = ((Number.parseInt(key[16] ?? '', 16) & 3) | 8).toString(16);
    await admin.execute(sql`insert into candidate_accounts.guest_application
      (guest_key, workspace_id, workspace_candidate_id, job_id, granted_at, text_version)
      values (${key.join('')}::uuid, ${demo}, ${sara.id}, ${sara.applications[0]?.jobId ?? ''}, ${NOW.toISOString()},
      'apply-to-job-v1')`);
    await inAccount(guest, (tx) => createCandidateInbox(tx, guest, () => NOW).setChoice('asked', false));
    await admin.execute(sql`delete from notifications.candidate_mute`);
    await claimGuestApplications(guest, email);
    // "card" is off unless she turns it on.
    expect((await mutes()).map((m) => m['subject'])).toEqual(['asked', 'card']);
    await admin.execute(sql`delete from notifications.candidate_mute`);
  });

  it('Scenario: List and count: a decision is news only once a person made it', async () => {
    const [, second] = sara.applications;
    const application = second ?? sara.applications[0];
    await stage(application?.id ?? '', sql`stage = 'round2_shortlist'`);
    const news = async () =>
      (await ofSubject('news')).filter((i) => i.updatedAt.getTime() === NOW.getTime() - 3_600_000);
    expect(await news()).toEqual([]);
    const pack = crypto.randomUUID();
    await admin.execute(sql`insert into decisions.pack (id, workspace_id, job_id, rubric_version_id, name, prepared_by,
      prepared_at, status) values (${pack}, ${demo}, ${application?.jobId ?? ''}, ${crypto.randomUUID()},
      'Synthetic pack', ${PIA}, ${NOW.toISOString()}, 'decided')`);
    await admin.execute(sql`insert into decisions.pack_member (workspace_id, pack_id, candidate_id, assessment_id,
      backed_score, upper_bound, position) values (${demo}, ${pack}, ${sara.id}, ${crypto.randomUUID()}, 1, 1, 1)`);
    // A pack on its way is not a decision.
    expect(await news()).toEqual([]);
    await admin.execute(sql`insert into decisions.decision (workspace_id, pack_id, candidate_id, decision, decided_by,
      decided_at, note) values (${demo}, ${pack}, ${sara.id}, 'advance', ${PIA},
      ${new Date(NOW.getTime() - 3_600_000).toISOString()}, 'Synthetic.')`);
    expect(await news()).toMatchObject([{ needsYou: false }]);
    await stage(application?.id ?? '', sql`stage = 'in_pool'`);
  });

  let proofRequest: string;
  it('Scenario: List and count: a sent evidence request needs her', async () => {
    proofRequest = crypto.randomUUID();
    const jobId = sara.applications[0]?.jobId ?? '';
    await admin.execute(sql`delete from evidence.request where candidate_id = ${sara.id} and job_id = ${jobId}`);
    await admin.execute(sql`insert into evidence.request (id, workspace_id, candidate_id, job_id, requested_by, status,
      sent_at, created_at) values (${proofRequest}, ${demo}, ${sara.id}, ${jobId}, ${PIA}, 'sent',
      ${NOW.toISOString()}, ${NOW.toISOString()})`);
    await admin.execute(sql`insert into evidence.portal_token (workspace_id, request_id, token_hash, expires_at,
      created_at) values (${demo}, ${proofRequest}, ${'a'.repeat(64)},
      ${new Date(NOW.getTime() + 7 * 86_400_000).toISOString()}, ${NOW.toISOString()})`);
    expect(await ofSubject('proof_asked')).toMatchObject([{ needsYou: true }]);
  });

  // SAFETY: mutation check: `turnedOff` removed from the worker's stillDue -> this test failed
  it('Scenario: Email choices: the switches stop the reminder and the decision emails on PostgreSQL', async () => {
    const data = {
      jobTitle: 'Senior AI Engineer',
      deleteUrl: 'https://credalent.example/l/delete-1',
    };
    const written = { ...data, firstName: 'Sara', subject: 'Your application', opening: 'Thank you.' };
    const emails = [
      {
        template: 'evidence-request-reminder',
        causedBy: proofRequest,
        data: {
          ...data,
          message: 'Hi Sara, a link please.',
          link: 'https://credalent.example/e/1',
          sentAt: NOW,
          last: false,
        },
      },
      { template: 'decision-advance', candidateId: sara.id, data: { ...written, round: 'Round 2' } },
      { template: 'decision-not-advanced', candidateId: sara.id, data: written },
    ];
    const queueAll = async () => {
      for (const email of emails)
        await withWorkspace(app, demo, (tx) =>
          notifications().queueEmail({ tx, workspaceId: demo }, {
            to: 'sara.alqahtani@example.com',
            causedBy: crypto.randomUUID(),
            sender: { name: 'Layla Haddad', shortName: 'Layla', email: null, workspace: 'Demo' },
            ...email,
          } as never),
        );
    };
    await setMyEmailChoice(SARA, 'asked', false);
    await setMyEmailChoice(SARA, 'news', false);
    await send();
    await queueAll();
    expect(await send()).toEqual([]);
    await setMyEmailChoice(SARA, 'asked', true);
    await setMyEmailChoice(SARA, 'news', true);
    await queueAll();
    expect(await send()).toHaveLength(3);
    await setMyEmailChoice(SARA, 'news', false);
  });

  // SAFETY: mutation check: `records` made to return only its own id in the send check, the copy written to the
  // surviving record only, then to every merged record -> this test failed each time
  it('Scenario: Email choices: a switched-off email stays off after the person is merged into another', async () => {
    const survivor = '0190d4a2-0000-7000-8000-00000000c196';
    await admin.execute(sql`delete from notifications.candidate_mute`);
    await setMyEmailChoice(SARA, 'news', false);
    await admin.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic,
      created_at) values (${survivor}, ${demo}, 'Sara Al Qahtani', '{}', '{}', true, ${NOW.toISOString()})`);
    await admin.execute(sql`insert into candidates.merge (id, workspace_id, survivor_id, merged_id, reason, automatic,
      merged_at, undo_until, moved) values (${crypto.randomUUID()}, ${demo}, ${survivor}, ${sara.id}, 'Synthetic.', false,
      ${NOW.toISOString()}, ${NOW.toISOString()}, '{}')`);
    await admin.execute(sql`update candidates.person set merged_into_id = ${survivor} where id = ${sara.id}`);
    // Changed again while merged: the copy must not land on the other person's record.
    await setMyEmailChoice(SARA, 'news', false);
    const queue = () =>
      withWorkspace(app, demo, (tx) =>
        notifications().queueEmail({ tx, workspaceId: demo }, {
          template: 'application-received',
          to: 'sara.alqahtani@example.com',
          causedBy: crypto.randomUUID(),
          candidateId: survivor,
          sender: { name: 'Layla Haddad', shortName: 'Layla', email: null, workspace: 'Demo' },
          data: {
            jobTitle: 'Senior AI Engineer',
            descriptor: 'A BNPL fintech',
            competencies: 'six',
            receivedAt: NOW,
            link: 'https://credalent.example/candidates/me',
            deleteUrl: 'https://credalent.example/l/delete-1',
          },
        } as never),
      );
    try {
      await send();
      await queue();
      expect(await send()).toEqual([]);
      // Turned on again, the merged record's copy goes too.
      await setMyEmailChoice(SARA, 'news', true);
      await queue();
      expect(await send()).toHaveLength(1);
      // Off while merged, then the merge is undone: the other person still gets theirs.
      await setMyEmailChoice(SARA, 'news', false);
      await admin.execute(sql`update candidates.person set merged_into_id = null where id = ${sara.id}`);
      await admin.execute(sql`delete from candidates.merge where merged_id = ${sara.id}`);
      await queue();
      expect(await send()).toHaveLength(1);
    } finally {
      await admin.execute(sql`update candidates.person set merged_into_id = null where id = ${sara.id}`);
      await admin.execute(sql`delete from candidates.merge where merged_id = ${sara.id}`);
      await admin.execute(sql`delete from candidates.person where id = ${survivor}`);
    }
  });

  it('Scenario: the retention pass drops rows older than 90 days', async () => {
    const later = new Date(NOW.getTime() + 91 * 86_400_000);
    await createCandidateNotificationPurge({ db: app, now: () => later })();
    expect(await rows(sql`select 1 from notifications.candidate_notification`)).toEqual([]);
    expect(await rows(sql`select 1 from notifications.candidate_inbox`)).toEqual([]);
  });
});

describe('Feature: Ask us a question (AIV-P2-194)', () => {
  let question: string;

  it('Scenario: Send: sent once, however often "Send" is pressed', async () => {
    const key = crypto.randomUUID();
    const first = await ask(SARA, 'Synthetic: I cannot upload my file.', key);
    expect(await ask(SARA, 'Synthetic: I cannot upload my file.', key)).toEqual(first);
    if (!('requestId' in first)) throw new Error('asked');
    question = first.requestId;
    expect(await rows(sql`select 1 from support.candidate_request`)).toHaveLength(1);
    expect(await rows(sql`select 1 from support.candidate_message`)).toEqual([]);
  });

  // SAFETY: mutation check: the operator read returns the account's id as askerUserId -> this test failed
  it('Scenario: The operator sees no identity: "Candidate, ending …" and nothing else about her', async () => {
    const [listed] = (await team().listRequests(PIA)).requests;
    expect(listed).toMatchObject({ id: question, candidate: { ending: '193' }, workspaceId: null, askerUserId: null });
    const shown = JSON.stringify([listed, await team().getRequestAsTeam(PIA, question)]);
    for (const hidden of [SARA, demo, sara.id, 'sara.alqahtani@example.com', ...sara.applications.map((a) => a.id)])
      expect(shown).not.toContain(hidden);
  });

  it('Scenario: The answer comes back in the list and by one email with no question text', async () => {
    const reply = { key: crypto.randomUUID(), text: 'Synthetic: try a PDF.', solve: false };
    await team().replyAsTeam(PIA, question, reply);
    await team().replyAsTeam(PIA, question, reply);
    expect(await ofSubject('answer')).toMatchObject([{ needsYou: false }]);
    const sent = await send();
    expect(sent).toHaveLength(1);
    const mail = JSON.stringify(sent[0]);
    expect(mail).toContain('Your question has an answer');
    expect(mail).toContain('https://credalent.example/candidates/me/notifications');
    expect(mail).not.toContain('upload my file');
    expect(mail).not.toContain('try a PDF');
  });

  // SAFETY: mutation check: an allow-all policy added to support.candidate_request -> this test failed
  it('Scenario: Only mine: another account and a workspace see neither the question nor the answer', async () => {
    expect(await inAccount(OTHER, (tx) => createCandidateQuestions(tx, OTHER, () => NOW).list())).toEqual([]);
    for (const read of [
      () => inAccount(OTHER, (tx) => tx.execute(sql`select 1 from support.candidate_request`)),
      () => inAccount(OTHER, (tx) => tx.execute(sql`select 1 from support.candidate_message`)),
      () => withWorkspace(app, demo, (tx) => tx.execute(sql`select 1 from support.candidate_request`)),
      () => withWorkspace(app, demo, (tx) => tx.execute(sql`select 1 from support.candidate_message`)),
    ])
      expect([...(await read())]).toEqual([]);
  });

  // SAFETY: mutation check: the three-a-day limit removed from candidateUseCases' ask -> this test failed
  it('Scenario: Too many: the fourth in a day says when to try again and stores nothing', async () => {
    await ask(OTHER, 'Synthetic one.');
    await ask(OTHER, 'Synthetic two.');
    await ask(OTHER, 'Synthetic three.');
    const refused = await ask(OTHER, 'Synthetic four.');
    expect(refused).toEqual({ retryAt: new Date(NOW.getTime() + 86_400_000) });
    expect(await rows(sql`select 1 from support.candidate_request where account_id = ${OTHER}`)).toHaveLength(3);
  });

  // SAFETY: mutation check: this pilot check removed from supportAnswerEmail -> this test failed
  it('Scenario: Pilot: nothing is emailed while the pilot runs', async () => {
    web.pilot = true;
    await inAccount(SARA, (tx) => supportAnswerEmail(tx, { accountId: SARA, messageId: crypto.randomUUID() }));
    web.pilot = false;
    expect(await send()).toEqual([]);
  });

  it('Scenario: the support retention pass deletes a candidate’s closed question after 24 months', async () => {
    await admin.execute(sql`update support.request_index set status = 'closed',
      closed_at = ${NOW.toISOString()}::timestamptz - interval '25 months' where request_id = ${question}`);
    await admin.execute(sql`update support.candidate_request set status = 'closed', fixed_at = null,
      closed_at = ${NOW.toISOString()}::timestamptz - interval '25 months' where id = ${question}`);
    await createSupportPurge(
      app,
      createAudit(app, () => NOW),
      () => NOW,
    )();
    expect(await rows(sql`select 1 from support.candidate_request where id = ${question}`)).toEqual([]);
    expect(await rows(sql`select 1 from support.candidate_message where request_id = ${question}`)).toEqual([]);
  });
});

const saraCount = async (table: string) =>
  (await rows(sql`select 1 from ${sql.raw(table)} where account_id = ${SARA}`)).length;
const fillSara = async () => {
  await readMyNotifications(SARA);
  await inAccount(SARA, (tx) =>
    createCandidateQuestions(tx, SARA, () => NOW).ask({ requestKey: crypto.randomUUID(), text: 'Synthetic.' }),
  );
  await setMyEmailChoice(SARA, 'news', false);
  await inAccount(SARA, (tx) => supportAnswerEmail(tx, { accountId: SARA, messageId: crypto.randomUUID() }));
  await readMyNotifications(SARA);
};

/** Waits until `locks` transactions queue for an advisory lock. */
async function waiting(locks: number) {
  for (let tries = 0; tries < 200; tries++) {
    const [row] = await rows(sql`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`);
    if (row?.['n'] === locks) return;
    await admin.execute(sql`select pg_sleep(0.05)`);
  }
  throw new Error('nothing waits for the lock');
}
const holdLock = (tx: { execute: Db['execute'] }) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`candidate-account:${SARA}`}, 0))`);

/**
 * Starts `write` while another connection holds the account's turn, as a deletion does, then takes the rows the
 * deletion would: a writer that had already written under the account would hold them, and the two would deadlock.
 */
async function waitsEmptyHanded(write: () => Promise<unknown>, table: 'account' | 'link_code' = 'account') {
  const holder = createDb(container.getConnectionUri(), { max: 1 });
  let written: Promise<unknown> = Promise.resolve();
  try {
    await holder.transaction(async (tx) => {
      await holdLock(tx);
      written = write();
      await waiting(1);
      const column = table === 'account' ? 'identity_user_id' : 'account_id';
      await tx.execute(sql`select 1 from ${sql.raw(`candidate_accounts.${table}`)}
        where ${sql.raw(column)} = ${SARA} for update nowait`);
    });
  } finally {
    await written.catch(() => undefined);
    await holder.$client.end();
  }
  return written;
}

describe('Applying or linking while the account is deleted (AIV-P2-193)', () => {
  // SAFETY: mutation check: listed `news` whatever `alive` says -> this test failed
  it('Scenario: an account deleted while its list is read gets no row back, news to all candidates included', async () => {
    await readMyNotifications(OTHER);
    await admin.execute(sql`insert into notifications.broadcast (id, title, body, button, target, kind, roles, scope,
        workspace_ids, service, send_at, created_by, created_at, started_at, expected_count)
      values (gen_random_uuid(), 'Careers pages move', 'Synthetic service news.', 'Open', 'notifications',
        'good_to_know', '{candidate}', 'all', '{}', true, ${NOW.toISOString()}, ${PIA}, ${NOW.toISOString()},
        ${NOW.toISOString()}, 0)`);
    const holder = createDb(container.getConnectionUri(), { max: 1 });
    let read: Promise<unknown> = Promise.resolve();
    try {
      await holder.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`candidate-account:${OTHER}`}, 0))`);
        read = readMyNotifications(OTHER);
        await waiting(1);
        await tx.execute(sql`delete from notifications.candidate_notification where account_id = ${OTHER}`);
        await tx.execute(sql`delete from candidate_accounts.profile where account_id = ${OTHER}`);
        await tx.execute(sql`delete from candidate_accounts.account where identity_user_id = ${OTHER}`);
      });
    } finally {
      await read;
      await holder.$client.end();
      await admin.execute(sql`delete from notifications.broadcast`);
    }
    expect(await rows(sql`select 1 from notifications.candidate_notification where account_id = ${OTHER}`)).toEqual([]);
  });

  // SAFETY: mutation check: `lockAccount` removed from submitApplication -> this test failed
  it('Scenario: an application takes the account’s turn before it writes under the account', async () => {
    const jobId = sara.applications[0]?.jobId ?? '';
    await waitsEmptyHanded(() =>
      submitApplication(
        {
          site: {
            inWorkspace: (workspaceId, work) =>
              withWorkspace(app, workspaceId, (tx) => work({ tx, workspaceId }, { synthetic: true })),
          },
          intake: {
            receiveCareersApplication: async () => ({ applicationId: crypto.randomUUID(), personId: sara.id }),
          },
          accountsIn: (tx) => candidateAccountsIn(tx, () => NOW),
          isOwnCleanCv: async () => true,
          lockAccount,
          linked: muteNewLink,
          confirm: async () => undefined,
          notConfirmed: () => undefined,
          audit: createAudit(app, () => NOW),
        },
        { workspaceId: demo, jobId },
        {
          applyKey: crypto.randomUUID(),
          fullName: 'Sara Al Qahtani',
          location: '',
          cvFileId: null,
          links: [],
          source: 'careers_page',
        },
        { accountId: SARA, verifiedEmail: 'sara.alqahtani@example.com' },
      ),
    );
  });

  // SAFETY: mutation check: `lockAccount` removed from linkAndAudit -> this test failed
  it('Scenario: an answered request’s link takes the account’s turn before it writes under the account', async () => {
    const jobId = sara.applications[0]?.jobId ?? '';
    await waitsEmptyHanded(() =>
      withWorkspace(app, demo, (tx) =>
        linkAnsweredRequest(
          { ...linkPorts(tx), emailOnFile: async () => true },
          { id: SARA, verifiedEmail: 'sara.alqahtani@example.com' },
          { tx, workspaceId: demo, request: { jobId, candidateId: sara.id, sentAt: NOW } },
        ),
      ),
    );
  });

  // SAFETY: mutation check: `lockAccount` moved after useLinkCode in confirmLinkCode -> this test failed
  it('Scenario: a typed link code takes the account’s turn before it touches the code', async () => {
    const jobId = sara.applications[0]?.jobId ?? '';
    const accounts = createCandidateAccounts(app, () => new Date());
    const { code } = await accounts.withAccount(SARA, (ctx) =>
      accounts.issueLinkCode(ctx, { workspaceId: demo, workspaceCandidateId: sara.id, jobId, sentAt: NOW }),
    );
    expect(await waitsEmptyHanded(() => confirmMyLinkCode(SARA, code), 'link_code')).toBe('linked');
  });
});

describe('Deleting the account (AIV-P2-193, AIV-P2-194)', () => {
  const kept = ['notifications.candidate_choice', 'support.candidate_request', 'notifications.candidate_notification'];
  // SAFETY: mutation check: eraseMyNotifications called before deleteMyAccount, in its own transaction -> this test
  // failed
  it('Scenario: a workspace step fails: the choices and questions are still there', async () => {
    await fillSara();
    await admin.$client.unsafe(`
      create function public.refuse_deletion() returns trigger language plpgsql as
        $$ begin raise exception 'synthetic failure'; end $$;
      create trigger refuse_deletion before insert on audit.entry for each row
        when (new.action = 'candidate.deletion_requested') execute function public.refuse_deletion();`);
    await expect(deleteMine(SARA, 'sara.alqahtani@example.com')).rejects.toThrow();
    await admin.$client.unsafe('drop trigger refuse_deletion on audit.entry');
    for (const table of kept) expect(await saraCount(table), table).toBeGreaterThan(0);
    expect(await mutes()).toContainEqual({ candidateId: sara.id, subject: 'news' });
  });

  // SAFETY: mutation check: the links re-check removed from readMyNotifications, then askAsMe's and the switch's account
  // check -> this test failed each time
  it('Scenario: rows, choices, questions, answers and answer emails all go, also when a page load raced it', async () => {
    await fillSara();
    const holder = createDb(container.getConnectionUri(), { max: 1 });
    let deleted: Promise<void> = Promise.resolve();
    let loaded: Promise<unknown> = Promise.resolve();
    let asked: Promise<unknown> = Promise.resolve();
    let switched: Promise<unknown> = Promise.resolve();
    await holder.transaction(async (tx) => {
      await holdLock(tx);
      // The deletion waits first; the page load then reads applications that still exist and waits behind it, and so
      // do a question and a switch change sent from a page already open.
      deleted = deleteMine(SARA, 'sara.alqahtani@example.com');
      await waiting(1);
      loaded = readMyNotifications(SARA);
      await waiting(2);
      asked = askAsMe(SARA, { requestKey: crypto.randomUUID(), text: 'Synthetic.' });
      asked.catch(() => undefined);
      await waiting(3);
      switched = setMyEmailChoice(SARA, 'asked', false);
      switched.catch(() => undefined);
      await waiting(4);
    });
    await Promise.all([deleted, loaded]);
    await expect(asked).rejects.toThrow('candidate account missing');
    await expect(switched).rejects.toThrow('candidate account missing');
    await holder.$client.end();
    for (const table of [...kept, 'notifications.candidate_inbox', 'candidate_accounts.workspace_link'])
      expect(await saraCount(table), table).toBe(0);
    expect(await rows(sql`select 1 from candidate_accounts.account where identity_user_id = ${SARA}`)).toEqual([]);
    expect(await rows(sql`select 1 from notifications.message where candidate_id = ${SARA}`)).toEqual([]);
  });
});
