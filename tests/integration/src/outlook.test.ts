import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import { createIntake, createOutlook } from '@credalent/intake/composition';
import {
  ForbiddenError,
  type InWorkspace,
  type WorkspaceContext,
  type WorkspacesContract,
} from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-173 on real PostgreSQL, as the non-owner aivera_app role (ADR-005): a recruiter's Outlook connection, with
// Microsoft's token endpoint stubbed at `fetch`. Synthetic cast only (docs/00-product/personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const LAYLA = '0190d4a2-0000-7000-8000-0000000a1e5a'; // connects her Outlook; creator of both workspaces
const ZAID = '0190d4a2-0000-7000-8000-00000000a1d0'; // another recruiter
const HANA = '0190d4a2-0000-7000-8000-00000000c0de'; // hiring owner
const CLIENT = '0190d4a2-0000-7000-8000-00000000c1d0';
const NOW = new Date('2026-12-30T05:00:00.000Z');

/** The connection only: folders are outlook-import.test.ts. */
const noFolders = { jobs: { getJob: async () => null }, intake: { setChannel: async () => {} } };

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let outlook: ReturnType<typeof createOutlook>;
let w1: string;
let w2: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId }, workspaceId, fn);
const steps =
  (userId: string, workspaceId = w1): InWorkspace =>
  (work) =>
    as(userId, workspaceId, work);
const inTx =
  (workspaceId = w1) =>
  <T>(work: Parameters<typeof withWorkspace<T>>[2]) =>
    withWorkspace(app, workspaceId, work);

/** Microsoft, answering as set; `tokenRequests` holds each form it was sent. */
const tokenRequests: URLSearchParams[] = [];
let refresh: () => Response;
let issued = 0;
const granted = () => ({ access_token: 'access-token-value', refresh_token: `refresh-token-value-${++issued}` });
const microsoft: typeof fetch = async (url, init) => {
  if (!String(url).startsWith('https://login.microsoftonline.com/')) throw new Error('unexpected call');
  const form = new URLSearchParams(init?.body as URLSearchParams);
  tokenRequests.push(form);
  return form.get('grant_type') === 'refresh_token' ? refresh() : Response.json(granted());
};

/** No WHERE clause: row-level security alone decides. */
const rows = (workspaceId = w1) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute<{ user_id: string; sealed_refresh_token: string | null }>(
      sql`select user_id, sealed_refresh_token from intake.outlook_connections order by user_id`,
    ),
  );
const entries = async () => [
  ...(await admin.execute<{ action: string; actor_id: string; note: string | null }>(sql`
    select action, actor_id, note from audit.entry where action like 'intake.outlook%' order by seq`)),
];

const started = async (userId: string, workspaceId = w1) => {
  const answer = await as(userId, workspaceId, (ctx) => outlook.startOutlookConnect(ctx));
  if (!answer) throw new Error('not started');
  return { ...answer, state: new URL(answer.url).searchParams.get('state') ?? '' };
};
const connect = async (userId: string, workspaceId = w1) => {
  const { state, verifier } = await started(userId, workspaceId);
  return outlook.finishOutlookConnect(steps(userId, workspaceId), { state, verifier, code: 'code-value' });
};

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 3 });
  const audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  outlook = createOutlook({
    workspaces,
    audit,
    ...noFolders,
    settings: {
      clientId: CLIENT,
      clientSecret: 'client-secret-value',
      callback: 'https://app.credalent.example/api/outlook/callback',
      encryptionKey: Buffer.alloc(32, 9).toString('base64'),
    },
    now: () => NOW,
  });
  const newWorkspace = async (name: string) =>
    (
      await workspaces.createWorkspace({
        name,
        company: name,
        hiringFocus: 'AI',
        synthetic: true,
        creatorUserId: LAYLA,
      })
    ).id;
  w1 = await newWorkspace('Meridian Talent');
  w2 = await newWorkspace('Gulf Talent Partners');
  await withWorkspace(app, w1, (tx) =>
    tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
      values (${w1}, ${ZAID}, 'recruiter', 'active'), (${w1}, ${HANA}, 'hiring_owner', 'active')`),
  );
});

beforeEach(() => {
  vi.stubGlobal('fetch', microsoft);
  refresh = () => Response.json(granted());
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Connect', () => {
  it('asks for read access only, stores the token sealed and audits it', async () => {
    const { url, state, verifier } = await started(LAYLA);
    expect(new URL(url).searchParams.get('scope')).toBe('offline_access https://graph.microsoft.com/Mail.Read');
    expect(await outlook.finishOutlookConnect(steps(LAYLA), { state, verifier, code: 'code-value' })).toBe('connected');
    expect(tokenRequests.at(-1)?.get('scope')).toBe('offline_access https://graph.microsoft.com/Mail.Read');
    expect(await as(LAYLA, w1, (ctx) => outlook.getOutlookStatus(ctx))).toBe('connected');
    const [row] = await rows();
    // SAFETY: mutation check: saved the refresh token unsealed -> this assertion failed
    expect(row?.sealed_refresh_token).toMatch(/^v1\./);
    expect(row?.sealed_refresh_token).not.toContain('refresh-token-value');
    expect(await entries()).toEqual([{ action: 'intake.outlook_connected', actor_id: LAYLA, note: null }]);
  });
});

/** Zaid's stored connections. */
const none = async () => (await rows()).filter((r) => r.user_id === ZAID);

describe('Scenario Outline: Consent does not complete', () => {
  it.each([
    ['she cancels at Microsoft', { error: 'access_denied' }, 'failed'],
    ['her organisation needs an admin', { error: 'access_denied', description: 'AADSTS90094: no' }, 'admin_consent'],
    ['an admin has to consent', { error: 'access_denied', description: 'AADSTS90095: no' }, 'admin_consent'],
  ])('%s', async (_name, answer, outcome) => {
    const { state, verifier } = await started(ZAID);
    expect(await outlook.finishOutlookConnect(steps(ZAID), { state, verifier, ...answer })).toBe(outcome);
    expect(await none()).toEqual([]);
  });

  // SAFETY: mutation check: dropped each of the state's member, verifier and expiry conditions -> the case for it failed
  it('the returned state does not match: changed, another member, another browser or too late', async () => {
    const mine = await started(ZAID);
    const hers = await started(LAYLA);
    const answers = [
      { state: `${mine.state}x`, verifier: mine.verifier },
      { state: hers.state, verifier: hers.verifier },
      { state: mine.state, verifier: hers.verifier },
    ];
    for (const answer of answers)
      expect(await outlook.finishOutlookConnect(steps(ZAID), { ...answer, code: 'code-value' })).toBe('failed');
    const late = createOutlook({
      workspaces,
      audit: createAudit(app),
      ...noFolders,
      settings: {
        clientId: CLIENT,
        clientSecret: 'client-secret-value',
        callback: 'https://app.credalent.example/api/outlook/callback',
        encryptionKey: Buffer.alloc(32, 9).toString('base64'),
      },
      now: () => new Date(NOW.getTime() + 11 * 60_000),
    });
    expect(
      await late.finishOutlookConnect(steps(ZAID), { state: mine.state, verifier: mine.verifier, code: 'code-value' }),
    ).toBe('failed');
    expect(await none()).toEqual([]);
  });
});

describe('Scenario: Access withdrawn at Microsoft', () => {
  it('a refused refresh deletes the token and reads "Reconnect Outlook"', async () => {
    refresh = () => Response.json({ error: 'invalid_grant' }, { status: 400 });
    expect(await outlook.outlookAccess(inTx(), w1, LAYLA)).toBe('reconnect');
    expect((await rows()).find((r) => r.user_id === LAYLA)?.sealed_refresh_token).toBeNull();
    expect(await as(LAYLA, w1, (ctx) => outlook.getOutlookStatus(ctx))).toBe('reconnect');
    // Nothing more is asked of Microsoft until she connects again.
    const calls = tokenRequests.length;
    expect(await outlook.outlookAccess(inTx(), w1, LAYLA)).toBe('reconnect');
    expect(tokenRequests).toHaveLength(calls);
    expect(await connect(LAYLA)).toBe('connected');
  });

  it('an unreachable Microsoft keeps the token, and a refresh stores the rotated one', async () => {
    const before = (await rows()).find((r) => r.user_id === LAYLA)?.sealed_refresh_token;
    refresh = () => Response.json({ error: 'temporarily_unavailable' }, { status: 503 });
    expect(await outlook.outlookAccess(inTx(), w1, LAYLA)).toBe('failed');
    expect((await rows()).find((r) => r.user_id === LAYLA)?.sealed_refresh_token).toBe(before);
    refresh = () => Response.json(granted());
    expect(await outlook.outlookAccess(inTx(), w1, LAYLA)).toEqual({ token: 'access-token-value' });
    expect((await rows()).find((r) => r.user_id === LAYLA)?.sealed_refresh_token).not.toBe(before);
  });
});

describe("Scenario: A connection is its owner's", () => {
  it('another member and another workspace neither see nor use it', async () => {
    expect(await as(ZAID, w1, (ctx) => outlook.getOutlookStatus(ctx))).toBe('none');
    expect(await as(LAYLA, w2, (ctx) => outlook.getOutlookStatus(ctx))).toBe('none');
    expect(await outlook.outlookAccess(inTx(), w1, ZAID)).toBe('none');
    // SAFETY: mutation check: disabled row-level security in migration 0027 -> this test failed
    expect(await rows(w2)).toEqual([]);
    expect(await rows()).toHaveLength(1);
    // His disconnect deletes only his own, which is none.
    await as(ZAID, w1, (ctx) => outlook.disconnectOutlook(ctx));
    expect(await rows()).toHaveLength(1);
  });

  it('a recruiter in a group connects their own mailbox', async () => {
    const NADIA = '0190d4a2-0000-7000-8000-00000000ba5e';
    await withWorkspace(app, w2, (tx) =>
      tx.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status)
        values (${w2}, ${NADIA}, 'recruiter', 'active')`),
    );
    await workspaces.withWorkspace({ userId: LAYLA, secondFactor: true }, w2, (ctx) =>
      workspaces.createGroup(ctx, { name: 'Falcon Pay desk', leaderUserId: NADIA }),
    );
    expect(await connect(NADIA, w2)).toBe('connected');
    await as(NADIA, w2, (ctx) => outlook.disconnectOutlook(ctx));
  });

  it('a hiring owner connects and reads nothing', async () => {
    await expect(as(HANA, w1, (ctx) => outlook.startOutlookConnect(ctx))).rejects.toThrow(ForbiddenError);
    await expect(as(HANA, w1, (ctx) => outlook.getOutlookStatus(ctx))).rejects.toThrow(ForbiddenError);
  });

  it('row-level security is forced on the table', async () => {
    const [flags] = await admin.execute<{ forced: boolean }>(sql`
      select relforcerowsecurity as forced from pg_class where oid = 'intake.outlook_connections'::regclass`);
    expect(flags?.forced).toBe(true);
  });

  it("a removed member's tokens are deleted", async () => {
    expect(await connect(ZAID)).toBe('connected');
    await as(LAYLA, w1, (ctx) => outlook.endOutlookConnection(ctx, ZAID, 'membership_ended'));
    expect((await rows()).map((r) => r.user_id)).toEqual([LAYLA]);
    expect((await entries()).at(-1)).toEqual({
      action: 'intake.outlook_disconnected',
      actor_id: LAYLA,
      note: 'membership_ended',
    });
  });
});

describe('Scenario: Disconnect', () => {
  it('deletes her stored tokens and writes an entry, once', async () => {
    await as(LAYLA, w1, (ctx) => outlook.disconnectOutlook(ctx));
    expect(await rows()).toEqual([]);
    expect((await entries()).at(-1)).toEqual({ action: 'intake.outlook_disconnected', actor_id: LAYLA, note: null });
    const written = (await entries()).length;
    await as(LAYLA, w1, (ctx) => outlook.disconnectOutlook(ctx));
    expect(await entries()).toHaveLength(written);
  });
});

describe('the demo seed reset', () => {
  it('a purge of the synthetic workspace leaves no stored token', async () => {
    expect(await connect(LAYLA)).toBe('connected');
    // The purge asks only for the right to reset and whether the workspace is synthetic.
    const intake = createIntake(workspaces, {} as never, {} as never, {} as never, createAudit(app));
    await as(LAYLA, w1, (ctx) => intake.purgeSyntheticApplications(ctx));
    // SAFETY: mutation check: dropped the connections delete from `deleteAll` -> this test failed
    expect(await rows()).toEqual([]);
  });
});
