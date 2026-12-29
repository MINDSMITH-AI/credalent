import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createAudit } from '@credalent/audit/composition';
import { candidateAccountsIn } from '@credalent/candidate-accounts/composition';
import {
  createDeletionQueue,
  personErasure,
  type CorrectionRequest,
  type Corrections,
} from '@credalent/candidates/composition';
import { createDb, migrateModules, MODULES, withCandidateAccount, withWorkspace, type Db } from '@credalent/db';
import { createNotifications } from '@credalent/notifications/composition';
import type { WorkspaceContext } from '@credalent/workspaces';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P5-061 against real PostgreSQL as aivera_app: "Export my data" and "Correct my data" from the candidate's request
// to the admin's "done", through apps/web's own wiring (server/candidatePrivacy.ts, server/privacyRequests.ts).
// Synthetic cast only (personas.md).

const KEY = Buffer.alloc(32, 7).toString('base64');
const PIA = '0190d4a2-0000-7000-8000-00000000b0f1'; // operator
const LAYLA = '0190d4a2-0000-7000-8000-00000000b0f2'; // Demo Hiring Co's admin
const OMAR = '0190d4a2-0000-7000-8000-00000000b0f3'; // Gulf Talent Partners' admin
const DEMO = '0190d4a2-0000-7000-8000-000000000a01';
const GULF = '0190d4a2-0000-7000-8000-000000000a02';
const SARA = '0190d4a2-0000-7000-8000-00000000c771';
const ARJUN = '0190d4a2-0000-7000-8000-00000000c019';
const EMAIL = 'sara.alqahtani@example.com';
const ARJUN_EMAIL = 'arjun.menon@example.com';
const DESCRIPTION = 'My notice period is 30 days, not 90';

const web = vi.hoisted(() => ({
  db: (): unknown => null,
  audit: (): unknown => null,
  outbound: null as unknown,
}));
vi.mock('../../../apps/web/src/server/db.ts', () => ({ getDb: () => web.db() }));
vi.mock('../../../apps/web/src/server/auth.ts', () => ({
  getIdentity: () => ({
    getUser: async (id: string) => ({
      email: id === '0190d4a2-0000-7000-8000-00000000c019' ? 'arjun.menon@example.com' : 'sara.alqahtani@example.com',
      displayName: null,
    }),
  }),
}));
vi.mock('../../../apps/web/src/server/flags.ts', () => ({ pilotMode: () => false }));
vi.mock('../../../apps/web/src/server/notifications.ts', () => ({ getNotifications: () => web.outbound }));
vi.mock('../../../apps/web/src/server/operator.ts', () => ({ getAudit: () => web.audit() }));
vi.mock('../../../apps/web/src/server/workspace.ts', () => ({ getWorkspaces: () => ({ authorize: async () => {} }) }));

// Variable paths: the app's own tsconfig checks these files, not this suite's.
const server = (name: string) => import(join(import.meta.dirname, '../../../apps/web/src/server', name));
const { requestMyData, confirmIdentity, readIdentityLink } = (await server('candidatePrivacy.ts')) as {
  requestMyData(userId: string, email: string, input: unknown): Promise<string>;
  confirmIdentity(token: string): Promise<{ state: string }>;
  readIdentityLink(token: string): Promise<{ state: string }>;
};
const { getCorrections } = (await server('privacyRequests.ts')) as { getCorrections(): Corrections };
const { eraseMyNotifications } = (await server('candidateErasure.ts')) as {
  eraseMyNotifications(tx: unknown, userId: string): Promise<void>;
};

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const rows = async (query: ReturnType<typeof sql>) => [...(await admin.execute<Record<string, unknown>>(query))];
const queue = () => createDeletionQueue(app, createAudit(app));
/** The emails queued, as they were asked for: template, address and the data they carry. */
let sent: { template: string; to: string; data: Record<string, unknown> }[] = [];
const tokenOf = (n = sent.length - 1) => String(sent[n]?.data['link']).split('/').at(-1) ?? '';

let before = new Set<unknown>();
let personSeq = 0;
/** One person in a workspace, linked to the candidate account as an application would link them. */
async function linked(accountId: string, workspaceId: string, name: string, email: string) {
  const id = `0190d4a2-0000-7000-9000-${String(++personSeq).padStart(12, '0')}`;
  await admin.execute(sql`insert into candidates.person (id, workspace_id, display_name, emails, phones, synthetic,
    created_at) values (${id}, ${workspaceId}, ${name}, array[${email}], array[]::text[], true, '2026-01-01')`);
  await admin.execute(sql`insert into candidates.person_identifier (workspace_id, type, value, person_id)
    values (${workspaceId}, 'email', ${email}, ${id})`);
  await withCandidateAccount(app, accountId, async (tx) => {
    const accounts = candidateAccountsIn(tx);
    await accounts.withAccount(accountId, async (ctx) => {
      const consent = await accounts.recordConsent(ctx, {
        purpose: 'apply_to_job',
        workspaceId,
        jobId: id,
        textVersion: 'v1',
      });
      await accounts.linkToWorkspace(ctx, {
        consentId: consent.id,
        workspaceId,
        workspaceCandidateId: id,
        reason: 'applied',
      });
    });
  });
  return id;
}

const asAdmin = <T>(workspaceId: string, userId: string, work: (ctx: WorkspaceContext) => Promise<T>) =>
  withWorkspace(app, workspaceId, (tx) => work({ tx, workspaceId, userId } as unknown as WorkspaceContext));
const listed = (workspaceId: string, userId = LAYLA): Promise<CorrectionRequest[]> =>
  asAdmin(workspaceId, userId, (ctx) => getCorrections().listCorrections(ctx));
const done = (workspaceId: string, userId: string, requestId: string) =>
  asAdmin(workspaceId, userId, (ctx) =>
    getCorrections().markCorrectionDone(ctx, requestId, 'Updated the notice period'),
  );
const operatorSees = () => queue().listPrivacyRequests();
const requestIdFor = async (kind: string) =>
  (await operatorSees()).find((r) => r.kind === kind && r.status !== 'done')?.requestId ?? '';
const written = async (query: ReturnType<typeof sql>) => (await rows(query)).filter((r) => !before.has(r['id']));
const actions = async () => ({
  platform: (
    await written(
      sql`select id, action from audit.platform_entry where action like 'privacy.%' order by occurred_at, id`,
    )
  ).map((r) => r['action']),
  workspace: (
    await written(sql`select id, workspace_id as w, action from audit.entry where action like 'privacy.%' order by seq`)
  ).map((r) => `${String(r['w'])} ${String(r['action'])}`),
});

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 2 });
  web.db = () => app;
  web.audit = () => createAudit(app);
  const notifications = createNotifications({
    encryptionKey: KEY,
    origin: 'https://credalent.example',
    synthetic: true,
  });
  web.outbound = {
    origin: 'https://credalent.example',
    notifications: {
      queueEmail: (ctx: never, input: { template: string; to: string; data: Record<string, unknown> }) => {
        sent.push(input);
        return notifications.queueEmail(ctx, input as never);
      },
    },
  };
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  sent = [];
  await admin.$client.unsafe(`truncate candidates.privacy_request, candidates.correction_task, candidates.person,
    candidates.person_identifier, candidates.deletion_request, candidate_accounts.data_request,
    candidate_accounts.workspace_link, candidate_accounts.consent, candidate_accounts.profile,
    candidate_accounts.account, notifications.message, audit.note cascade`);
  // The audit log refuses truncation: each test reads only what was written after it started.
  before = new Set(
    (await rows(sql`select id from audit.entry union all select id from audit.platform_entry`)).map((r) => r['id']),
  );
});

describe('Feature: Export and correct requests with an identity check (AIV-P5-061)', () => {
  it('Scenario: A request waits for the identity check: held by 2 workspaces, due in 30 days', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await linked(SARA, GULF, 'Sara Al Qahtani', EMAIL);
    expect(await requestMyData(SARA, EMAIL, { kind: 'export' })).toBe('sent');
    const [request] = await operatorSees();
    expect(request).toMatchObject({ kind: 'export', ending: '771', workspaces: 2, status: 'waiting' });
    expect((request?.dueAt.getTime() ?? 0) - (request?.requestedAt.getTime() ?? 0)).toBe(30 * 24 * 60 * 60_000);
    // The email is the link alone, to the verified address: no name, workspace or count.
    expect(sent.map(({ template, to, data }) => ({ template, to, keys: Object.keys(data) }))).toEqual([
      { template: 'privacy-check', to: EMAIL, keys: ['link'] },
    ]);
    expect(sent[0]?.data['link']).toMatch(/^https:\/\/credalent\.example\/candidates\/data-request\/[\w-]{43}$/);
    // Only a hash of the token is stored.
    expect(JSON.stringify(await rows(sql`select * from candidates.privacy_request`))).not.toContain(tokenOf());
    expect((await actions()).platform).toEqual(['privacy.export_requested']);
    // The actor is the request, never the account: the console would name an account id (ADR-012 point 7).
    expect(await rows(sql`select 1 from audit.platform_entry where actor_id = ${SARA}`)).toEqual([]);
  });

  it('asking again while one is open sends a new link, keeps one request, and the old link stops working', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'export' });
    expect(await requestMyData(SARA, EMAIL, { kind: 'export' })).toBe('sent');
    expect(await operatorSees()).toHaveLength(1);
    expect((await readIdentityLink(tokenOf(0))).state).toBe('invalid');
    expect((await readIdentityLink(tokenOf(1))).state).toBe('ready');
    await confirmIdentity(tokenOf(1));
    expect(await requestMyData(SARA, EMAIL, { kind: 'export' })).toBe('already');
    expect(sent).toHaveLength(2);
  });

  it('nothing is recorded or sent when no workspace holds the candidate, or email is off', async () => {
    // Signed up, and applied nowhere.
    await withCandidateAccount(app, SARA, (tx) => candidateAccountsIn(tx).withAccount(SARA, async () => {}));
    expect(await requestMyData(SARA, EMAIL, { kind: 'export' })).toBe('nothing_held');
    const outbound = web.outbound;
    web.outbound = null;
    expect(await requestMyData(SARA, EMAIL, { kind: 'export' })).toBe('unavailable');
    web.outbound = outbound;
    expect(await operatorSees()).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('Scenario: The identity check verifies the request once', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'export' });
    // A mail scanner's GET reads and changes nothing.
    expect((await readIdentityLink(tokenOf())).state).toBe('ready');
    expect((await operatorSees())[0]?.status).toBe('waiting');
    // Two presses at once: one confirms.
    const both = await Promise.all([confirmIdentity(tokenOf()), confirmIdentity(tokenOf())]);
    expect(both.map((r) => r.state).toSorted()).toEqual(['ready', 'used']);
    expect((await operatorSees())[0]?.status).toBe('verified');
    expect((await confirmIdentity(tokenOf())).state).toBe('used');
    expect((await actions()).platform).toEqual(['privacy.export_requested', 'privacy.identity_verified']);
  });

  it('an unconfirmed link lapses after 14 days: it confirms nothing, and a new request takes its place', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'export' });
    await admin.execute(sql`update candidates.privacy_request set lapses_at = now() - interval '1 second'`);
    expect((await confirmIdentity(tokenOf())).state).toBe('lapsed');
    expect((await operatorSees())[0]?.status).toBe('lapsed');
    expect(await requestMyData(SARA, EMAIL, { kind: 'export' })).toBe('sent');
    expect((await operatorSees()).map((r) => r.status).toSorted()).toEqual(['lapsed', 'waiting']);
    expect((await confirmIdentity('x'.repeat(43))).state).toBe('invalid');
  });

  it('"Prepare export" reads Preparing, once, and sends nothing', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'export' });
    const requestId = await requestIdFor('export');
    // Not before the identity check.
    expect(await queue().preparePrivacyExport({ operatorId: PIA, requestId })).toBe('gone');
    await confirmIdentity(tokenOf());
    expect(await queue().sendPrivacyRequest({ operatorId: PIA, requestId })).toBe('gone');
    expect(await queue().preparePrivacyExport({ operatorId: PIA, requestId })).toBe('preparing');
    expect(await queue().preparePrivacyExport({ operatorId: PIA, requestId })).toBe('gone');
    expect((await operatorSees())[0]?.status).toBe('preparing');
    expect(sent).toHaveLength(1);
    expect((await actions()).platform.at(-1)).toBe('privacy.export_preparing');
  });

  it('Scenario: A correction goes to the workspace, the operator never sees it, and it completes', async () => {
    const sara = await linked(ARJUN, DEMO, 'Arjun Menon', ARJUN_EMAIL);
    expect(await requestMyData(ARJUN, ARJUN_EMAIL, { kind: 'correct', description: DESCRIPTION })).toBe('sent');
    // In the account's own row until the identity check: no workspace holds it yet.
    expect(await rows(sql`select 1 from candidates.correction_task`)).toEqual([]);
    await confirmIdentity(tokenOf());
    expect(await rows(sql`select 1 from candidate_accounts.data_request`)).toEqual([]);
    expect(await listed(DEMO)).toEqual([]);
    const requestId = await requestIdFor('correct');
    const due = (await operatorSees())[0]?.dueAt;

    expect(await queue().sendPrivacyRequest({ operatorId: PIA, requestId })).toBe('sent');
    const [row] = await operatorSees();
    expect(row).toMatchObject({ status: 'with_workspace', ending: '019', workspaces: 1, dueAt: due });
    // SAFETY: mutation check: added the description to listPrivacyRequests' rows -> this assertion failed
    expect(JSON.stringify(await operatorSees())).not.toContain(DESCRIPTION);
    expect(await listed(DEMO)).toMatchObject([
      { requestId, candidateId: sara, candidateName: 'Arjun Menon', description: DESCRIPTION },
    ]);

    expect(await done(DEMO, LAYLA, requestId)).toBe('done');
    expect(await done(DEMO, LAYLA, requestId)).toBe('gone');
    expect((await operatorSees())[0]?.status).toBe('done');
    expect(await listed(DEMO)).toEqual([]);
    expect(sent.map((m) => m.template)).toEqual(['privacy-check', 'privacy-done']);
    expect(sent[1]?.data).toEqual({ link: 'https://credalent.example/candidates/me' });
    const log = await actions();
    expect(log.platform).toEqual([
      'privacy.correct_requested',
      'privacy.identity_verified',
      'privacy.sent_to_workspace',
      'privacy.completed',
    ]);
    expect(log.workspace).toEqual([`${DEMO} privacy.sent_to_workspace`, `${DEMO} privacy.completed`]);
    // The note is the admin's, deletable (ADR-025); the description is in no audit row at all.
    expect(await rows(sql`select text from audit.note`)).toEqual([{ text: 'Updated the notice period' }]);
    const audit = await rows(sql`select e::text as t from audit.entry e union all
      select p::text from audit.platform_entry p`);
    expect(JSON.stringify(audit)).not.toContain(DESCRIPTION);
    expect(JSON.stringify(audit)).not.toContain('notice period');
  });

  it('completes only when every workspace is done', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await linked(SARA, GULF, 'Sara Al Qahtani', EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'correct', description: DESCRIPTION });
    await confirmIdentity(tokenOf());
    const requestId = await requestIdFor('correct');
    await queue().sendPrivacyRequest({ operatorId: PIA, requestId });
    await done(DEMO, LAYLA, requestId);
    expect((await operatorSees())[0]?.status).toBe('with_workspace');
    expect(sent).toHaveLength(1);
    await done(GULF, OMAR, requestId);
    expect((await operatorSees())[0]?.status).toBe('done');
    expect(sent.map((m) => m.template)).toEqual(['privacy-check', 'privacy-done']);
    expect((await actions()).platform.filter((a) => a === 'privacy.completed')).toHaveLength(1);
  });

  it('Scenario: Another workspace cannot read the correction, with or without the repository filter', async () => {
    await linked(ARJUN, DEMO, 'Arjun Menon', ARJUN_EMAIL);
    await requestMyData(ARJUN, ARJUN_EMAIL, { kind: 'correct', description: DESCRIPTION });
    await confirmIdentity(tokenOf());
    const requestId = await requestIdFor('correct');
    await queue().sendPrivacyRequest({ operatorId: PIA, requestId });
    expect(await listed(GULF, OMAR)).toEqual([]);
    expect(await done(GULF, OMAR, requestId)).toBe('gone');
    // No filter at all: row-level security alone.
    // SAFETY: mutation check: disabled row-level security on candidates.correction_task -> this assertion failed
    const unfiltered = await withWorkspace(app, GULF, async (tx) => [
      ...(await tx.execute(sql`select description from candidates.correction_task`)),
    ]);
    expect(unfiltered).toEqual([]);
  });

  it('erasing the person removes the correction task, and a request waiting only on them is done', async () => {
    const id = await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'correct', description: DESCRIPTION });
    await confirmIdentity(tokenOf());
    await queue().sendPrivacyRequest({ operatorId: PIA, requestId: await requestIdFor('correct') });
    await withWorkspace(app, DEMO, (tx) => personErasure.erase(tx, DEMO, id));
    expect(await rows(sql`select 1 from candidates.correction_task`)).toEqual([]);
    expect((await operatorSees())[0]).toMatchObject({ status: 'done', workspaces: 0 });
  });

  it('deleting the account removes its privacy requests, tasks, description and emails', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'correct', description: DESCRIPTION });
    await confirmIdentity(tokenOf());
    // A second one still unconfirmed, its description in the account's own row.
    await admin.execute(sql`update candidates.privacy_request set status = 'done'`);
    await requestMyData(SARA, EMAIL, { kind: 'correct', description: 'A second thing' });
    expect(await rows(sql`select 1 from candidate_accounts.data_request`)).toHaveLength(1);
    await withCandidateAccount(app, SARA, async (tx) => {
      await eraseMyNotifications(tx, SARA);
      const accounts = candidateAccountsIn(tx);
      await accounts.withAccount(SARA, (ctx) => accounts.eraseMyAccount(ctx));
    });
    for (const table of [
      'candidates.privacy_request',
      'candidates.correction_task',
      'candidate_accounts.data_request',
      'notifications.message',
    ])
      expect(await rows(sql`select 1 from ${sql.raw(table)}`), table).toEqual([]);
  });
});
