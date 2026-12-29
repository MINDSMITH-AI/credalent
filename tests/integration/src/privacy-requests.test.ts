import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createAudit } from '@credalent/audit/composition';
import { candidateAccountsIn } from '@credalent/candidate-accounts/composition';
import {
  createCandidates,
  createDeletionQueue,
  createErasureHandlers,
  createPrivacyLapse,
  personErasure,
  type CorrectionRequest,
  type Corrections,
} from '@credalent/candidates/composition';
import {
  createDb,
  migrateModules,
  MODULES,
  withCandidateAccount,
  withWorkspace,
  type Db,
  type Tx,
} from '@credalent/db';
import { createNotifications } from '@credalent/notifications/composition';
import { log } from '@credalent/observability';
import { ForbiddenError, type Role, type WorkspaceContext } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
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
  authorize: null as unknown,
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
vi.mock('../../../apps/web/src/server/flags.ts', () => ({ pilotMode: () => false, candidateSite: () => {} }));
vi.mock('../../../apps/web/src/server/candidateAccounts.ts', () => ({
  identityEmail: async () => 'sara.alqahtani@example.com',
}));
vi.mock('../../../apps/web/src/server/notifications.ts', () => ({ getNotifications: () => web.outbound }));
vi.mock('../../../apps/web/src/server/operator.ts', () => ({ getAudit: () => web.audit() }));
// The real permission table, not a stub: a refusal here is the app's own.
vi.mock('../../../apps/web/src/server/workspace.ts', () => ({ getWorkspaces: () => ({ authorize: web.authorize }) }));
vi.mock('../../../apps/web/src/server/candidateAuth.ts', () => ({
  getCandidateIdentity: () => ({}),
  getCandidateSessionUserId: async () => '0190d4a2-0000-7000-8000-00000000c771',
}));

// Variable paths: the app's own tsconfig checks these files, not this suite's.
const server = (name: string) => import(join(import.meta.dirname, '../../../apps/web/src/server', name));
const { requestMyData, confirmIdentity, readIdentityLink } = (await server('candidatePrivacy.ts')) as {
  requestMyData(userId: string, email: string, input: unknown): Promise<string>;
  confirmIdentity(token: string): Promise<{ state: string }>;
  readIdentityLink(token: string): Promise<{ state: string }>;
};
const { getCorrections } = (await server('privacyRequests.ts')) as { getCorrections(): Corrections };
const { correctionBell } = (await server('correctionBell.ts')) as {
  correctionBell: NonNullable<Parameters<typeof createDeletionQueue>[3]>;
};
const { requestData } = (await import(
  join(import.meta.dirname, '../../../apps/web/src/features/candidate-account/services/privacyRequest.ts')
)) as { requestData(input: unknown): Promise<string> };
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
const queue = () => createDeletionQueue(app, createAudit(app), undefined, correctionBell);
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

const asAdmin = <T>(
  workspaceId: string,
  userId: string,
  work: (ctx: WorkspaceContext) => Promise<T>,
  role: Role = 'admin',
) =>
  withWorkspace(app, workspaceId, (tx) =>
    work({ tx, workspaceId, userId, role, status: 'active' } as unknown as WorkspaceContext),
  );
const bellRows = () =>
  rows(sql`select workspace_id as w, user_id as u, subject, ref_id, closed_at from notifications.notification
    order by workspace_id, user_id`);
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

const sentCorrection = async (description = DESCRIPTION) => {
  await requestMyData(SARA, EMAIL, { kind: 'correct', description });
  await confirmIdentity(tokenOf());
  const requestId = await requestIdFor('correct');
  await queue().sendPrivacyRequest({ operatorId: PIA, requestId });
  return requestId;
};

/** The candidates participant as the worker's job runs it, on an approved request for one record. */
const erase = async (personId: string) => {
  const requestId = personId.replace('-9000-', '-9100-');
  await admin.execute(sql`insert into candidates.deletion_request
    (id, workspace_id, candidate_id, requested_at, approved_at, approved_by)
    values (${requestId}, ${DEMO}, ${personId}, now(), now(), ${PIA})`);
  const [job] = createErasureHandlers({
    participants: [personErasure],
    audit: createAudit(app),
    now: () => new Date(),
  });
  const inScope = <T>(work: (tx: Tx) => Promise<T>) => withWorkspace(app, DEMO, work);
  await job?.run?.({ read: inScope, write: inScope } as never, { requestId, personId, workspaceId: DEMO }, {
    workspaceId: DEMO,
  } as never);
};
const completedEntries = async () => (await actions()).platform.filter((a) => a === 'privacy.completed');

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  app = createDb(urlFor('aivera_app'), { max: 2 });
  web.db = () => app;
  const workspaces = createWorkspaces(app, createAudit(app));
  web.authorize = workspaces.authorize.bind(workspaces);
  for (const [id, userId, name] of [
    [DEMO, LAYLA, 'Demo Hiring Co'],
    [GULF, OMAR, 'Gulf Talent Partners'],
  ]) {
    await admin.execute(sql`insert into workspaces.workspace (id, name, company, hiring_focus, synthetic)
      values (${id}, ${name}, ${name}, 'several', true)`);
    await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      values (${id}, ${userId}, 'admin', 'active')`);
  }
  // Not told: only the owner and admins are.
  await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
    values (${DEMO}, ${PIA}, 'recruiter', 'active')`);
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
    candidates.person_identifier, candidates.deletion_request, candidates.pending_correction,
    candidate_accounts.workspace_link, candidate_accounts.consent, candidate_accounts.profile,
    candidate_accounts.account, notifications.message, notifications.notification, audit.note cascade`);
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
    expect(await rows(sql`select 1 from candidates.pending_correction`)).toEqual([]);
    expect(await listed(DEMO)).toEqual([]);
    const requestId = await requestIdFor('correct');
    const due = (await operatorSees())[0]?.dueAt;

    expect(await queue().sendPrivacyRequest({ operatorId: PIA, requestId })).toBe('sent');
    const [row] = await operatorSees();
    expect(row).toMatchObject({ status: 'with_workspace', ending: '019', workspaces: 1, dueAt: due });
    // SAFETY: mutation check: added the description to listPrivacyRequests' rows -> this assertion failed
    expect(JSON.stringify(await operatorSees())).not.toContain(DESCRIPTION);
    expect(await listed(DEMO)).toMatchObject([
      { requestId, records: [{ candidateId: sara, name: 'Arjun Menon' }], description: DESCRIPTION },
    ]);
    // Its admin is told in the bell, in the transaction that sent it: ids only, no description or name.
    expect(await bellRows()).toEqual([
      { w: DEMO, u: LAYLA, subject: 'data_correction', ref_id: requestId, closed_at: null },
    ]);
    expect(JSON.stringify(await rows(sql`select * from notifications.notification`))).not.toMatch(/notice|Arjun/);

    expect(await done(DEMO, LAYLA, requestId)).toBe('done');
    expect(await done(DEMO, LAYLA, requestId)).toBe('gone');
    expect((await operatorSees())[0]?.status).toBe('done');
    expect((await bellRows())[0]?.['closed_at']).not.toBeNull();
    expect(await listed(DEMO)).toEqual([]);
    expect(sent.map((m) => m.template)).toEqual(['privacy-check', 'privacy-done']);
    expect(sent[1]?.data).toEqual({ link: 'https://credalent.example/candidates/me' });
    const audited = await actions();
    expect(audited.platform).toEqual([
      'privacy.correct_requested',
      'privacy.identity_verified',
      'privacy.sent_to_workspace',
      'privacy.completed',
    ]);
    expect(audited.workspace).toEqual([`${DEMO} privacy.sent_to_workspace`, `${DEMO} privacy.completed`]);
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

  it('a recruiter, hiring owner or interviewer can neither read a correction nor mark it done', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    const requestId = await sentCorrection();
    for (const role of ['recruiter', 'hiring_owner', 'interviewer'] as const) {
      // SAFETY: mutation check: removed `await authorize` from listCorrections -> this assertion failed
      await expect(
        asAdmin(DEMO, PIA, (ctx) => getCorrections().listCorrections(ctx), role),
        role,
      ).rejects.toThrow(ForbiddenError);
      // SAFETY: mutation check: removed `await authorize` from markCorrectionDone -> this assertion failed
      await expect(
        asAdmin(DEMO, PIA, (ctx) => getCorrections().markCorrectionDone(ctx, requestId, 'x'), role),
        role,
      ).rejects.toThrow(ForbiddenError);
    }
    expect(await listed(DEMO)).toHaveLength(1);
  });

  it('a stuck correction is closed with a reason: nothing is corrected, and the candidate is told nothing', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await linked(SARA, GULF, 'Sara Al Qahtani', EMAIL);
    const requestId = await sentCorrection();
    await done(DEMO, LAYLA, requestId);
    expect((await operatorSees())[0]?.waitingWorkspaceIds).toEqual([GULF]);
    const emails = sent.length;
    const close = () => queue().closePrivacyRequest({ operatorId: PIA, requestId, reason: 'Gulf is suspended' });
    expect(await close()).toBe('closed');
    expect(await close()).toBe('gone');
    expect((await operatorSees())[0]).toMatchObject({ status: 'closed', waitingWorkspaceIds: [] });
    expect(await rows(sql`select workspace_id as w from candidates.correction_task`)).toEqual([{ w: DEMO }]);
    expect((await bellRows()).filter((r) => r['closed_at'] === null)).toEqual([]);
    expect(sent).toHaveLength(emails);
    const audited = await actions();
    expect(audited.platform.at(-1)).toBe('privacy.closed');
    expect(audited.workspace.at(-1)).toBe(`${GULF} privacy.closed`);
    expect(JSON.stringify(await rows(sql`select * from audit.platform_entry`))).not.toContain('suspended');
  });

  it('clearing a synthetic workspace leaves no request waiting on it, and none reads done', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await sentCorrection();
    const workspaces = createWorkspaces(app, createAudit(app));
    await asAdmin(DEMO, LAYLA, (ctx) => createCandidates(workspaces, () => new Date()).purgeSyntheticPeople(ctx));
    expect((await operatorSees())[0]).toMatchObject({ status: 'closed', workspaces: 0, waitingWorkspaceIds: [] });
  });

  it('a lapsed link takes the unconfirmed text with it', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'correct', description: DESCRIPTION });
    const lapse = createPrivacyLapse({ db: app, onError: () => {} });
    expect(await lapse()).toEqual({ lapsed: 0, failed: 0 });
    expect(await rows(sql`select 1 from candidates.pending_correction`)).toHaveLength(1);
    await admin.execute(sql`update candidates.privacy_request set lapses_at = now() - interval '1 second'`);
    expect(await lapse()).toEqual({ lapsed: 1, failed: 0 });
    expect(await rows(sql`select 1 from candidates.pending_correction`)).toEqual([]);
    const [request] = await operatorSees();
    expect(request?.status).toBe('lapsed');
    expect(request?.completedAt).not.toBeNull();
  });

  it('one account whose lapse fails does not stop the others', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await linked(ARJUN, DEMO, 'Arjun Menon', ARJUN_EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'correct', description: DESCRIPTION });
    await requestMyData(ARJUN, ARJUN_EMAIL, { kind: 'correct', description: DESCRIPTION });
    await admin.execute(sql`update candidates.privacy_request set lapses_at = now() - interval '1 second'`);
    await admin.$client.unsafe(`create function candidates.test_refuse() returns trigger language plpgsql as
      $$ begin if old.account_id = '${SARA}' then raise 'refused'; end if; return old; end $$;
      create trigger test_refuse before delete on candidates.pending_correction
      for each row execute function candidates.test_refuse()`);
    const failed: string[] = [];
    try {
      const lapse = createPrivacyLapse({ db: app, onError: (requestId) => failed.push(requestId) });
      // SAFETY: mutation check: removed the per-account try -> this assertion failed
      expect(await lapse()).toEqual({ lapsed: 1, failed: 1 });
    } finally {
      await admin.$client.unsafe('drop function candidates.test_refuse() cascade');
    }
    const [left] = await rows(sql`select id from candidates.privacy_request where account_id = ${SARA}`);
    expect(failed).toEqual([left?.['id']]);
    expect(await rows(sql`select account_id from candidates.pending_correction`)).toEqual([{ account_id: SARA }]);
  });

  it('a new link lasts 14 days from when it is sent; the due date stays from the request', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'export' });
    await admin.execute(sql`update candidates.privacy_request
      set requested_at = now() - interval '13 days', lapses_at = now() + interval '1 day'`);
    const due = (await operatorSees())[0]?.dueAt;
    await requestMyData(SARA, EMAIL, { kind: 'export' });
    const [left] = await rows(sql`select lapses_at - now() > interval '13 days' as fresh
      from candidates.privacy_request`);
    expect(left?.['fresh']).toBe(true);
    expect((await operatorSees())[0]?.dueAt).toEqual(due);
  });

  it('erasing one of two records keeps the correction for the other; erasing the last ends it', async () => {
    const first = await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    const second = await linked(SARA, DEMO, 'Sara Q', 'sara.q@example.com');
    const requestId = await sentCorrection();
    expect((await listed(DEMO))[0]?.records.map((r) => r.candidateId).toSorted()).toEqual([first, second]);
    await erase(first);
    expect(await completedEntries()).toEqual([]);
    expect((await listed(DEMO))[0]?.records.map((r) => r.candidateId)).toEqual([second]);
    expect((await operatorSees())[0]?.status).toBe('with_workspace');
    await erase(second);
    // SAFETY: mutation check: removed the eraseCorrectionTasks call -> this assertion failed
    expect(await completedEntries()).toEqual(['privacy.completed']);
    expect(
      await rows(sql`select 1 from audit.platform_entry
      where action = 'privacy.completed' and subject_id = ${requestId}`),
    ).toHaveLength(1);
    expect(await rows(sql`select 1 from candidates.correction_task`)).toEqual([]);
    expect((await operatorSees())[0]).toMatchObject({ status: 'done', workspaces: 0 });
  });

  it('an erasure that starts while the identity check is writing still removes the task', async () => {
    const id = await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'correct', description: DESCRIPTION });
    // Holds the identity check open after it has written the task, before it commits.
    await admin.$client.unsafe(`create function candidates.test_wait() returns trigger language plpgsql as
      $$ begin perform pg_sleep(1); return new; end $$;
      create trigger test_wait after insert on candidates.correction_task
      for each row execute function candidates.test_wait()`);
    try {
      const confirming = confirmIdentity(tokenOf());
      await vi.waitFor(
        async () =>
          expect(await rows(sql`select 1 from pg_stat_activity where wait_event = 'PgSleep'`)).toHaveLength(1),
        { interval: 20 },
      );
      // SAFETY: mutation check: removed `.for('share')` from holdPerson -> this assertion failed
      await withWorkspace(app, DEMO, (tx) => personErasure.erase(tx, DEMO, id));
      expect((await confirming).state).toBe('ready');
    } finally {
      await admin.$client.unsafe('drop function candidates.test_wait() cascade');
    }
    expect(await rows(sql`select 1 from candidates.correction_task`)).toEqual([]);
  });

  it('"mark done" and an erasure of the same person do not deadlock', async () => {
    const id = await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    const requestId = await sentCorrection();
    // Holds the erasure after it has written the task, the moment the other order would deadlock in.
    await admin.$client.unsafe(`create function candidates.test_wait() returns trigger language plpgsql as
      $$ begin perform pg_sleep(1); return new; end $$;
      create trigger test_wait after update of candidate_ids on candidates.correction_task
      for each row execute function candidates.test_wait()`);
    try {
      const erasing = withWorkspace(app, DEMO, (tx) => personErasure.erase(tx, DEMO, id));
      await vi.waitFor(
        async () =>
          expect(await rows(sql`select 1 from pg_stat_activity where wait_event = 'PgSleep'`)).toHaveLength(1),
        { interval: 20 },
      );
      // SAFETY: mutation check: removed lockRequestsOf from eraseCorrectionTasks -> this test failed (deadlock)
      expect(await done(DEMO, LAYLA, requestId)).toBe('gone');
      await erasing;
    } finally {
      await admin.$client.unsafe('drop function candidates.test_wait() cascade');
    }
    expect((await operatorSees())[0]?.status).toBe('done');
  });

  it('a correction that cannot be saved logs no description, name or email', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    const logged: string[] = [];
    const spies = (['info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(log, level).mockImplementation((...args: unknown[]) => void logged.push(JSON.stringify(args))),
    );
    const out = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => (logged.push(String(chunk)), true));
    await admin.$client.unsafe(
      'alter table candidates.pending_correction add constraint refuse check (false) not valid',
    );
    try {
      expect(await requestData({ kind: 'correct', description: DESCRIPTION })).toBe('failed');
    } finally {
      await admin.$client.unsafe('alter table candidates.pending_correction drop constraint refuse');
      out.mockRestore();
      for (const spy of spies) spy.mockRestore();
    }
    // The failure is logged, so the check below reads something.
    expect(logged.join('')).toContain('candidate-privacy');
    // SAFETY: mutation check: logged the parsed input in `failed` -> this assertion failed
    expect(logged.join('')).not.toMatch(/notice period|Sara|@example\.com/);
    expect(await operatorSees()).toEqual([]);
  });

  it('deleting the account removes its privacy requests, tasks, description and emails', async () => {
    await linked(SARA, DEMO, 'Sara Al Qahtani', EMAIL);
    await requestMyData(SARA, EMAIL, { kind: 'correct', description: DESCRIPTION });
    await confirmIdentity(tokenOf());
    // A second one still unconfirmed, its description in the account's own row.
    await admin.execute(sql`update candidates.privacy_request set status = 'done'`);
    await requestMyData(SARA, EMAIL, { kind: 'correct', description: 'A second thing' });
    expect(await rows(sql`select 1 from candidates.pending_correction`)).toHaveLength(1);
    await withCandidateAccount(app, SARA, async (tx) => {
      await eraseMyNotifications(tx, SARA);
      const accounts = candidateAccountsIn(tx);
      await accounts.withAccount(SARA, (ctx) => accounts.eraseMyAccount(ctx));
    });
    for (const table of [
      'candidates.privacy_request',
      'candidates.correction_task',
      'candidates.pending_correction',
      'notifications.message',
    ])
      expect(await rows(sql`select 1 from ${sql.raw(table)}`), table).toEqual([]);
  });
});
