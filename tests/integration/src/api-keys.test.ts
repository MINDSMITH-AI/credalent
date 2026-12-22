import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { ApiKeyContract } from '@credalent/identity';
import { createApiKeys, createOAuth } from '@credalent/identity/composition';
import { ForbiddenError, type WorkspaceContext, type WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P2-171: workspace API keys on PostgreSQL, connected as the non-owner aivera_app role. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');

const user = (n: number) => `0190d4a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const OMAR = user(1);
const LAYLA = user(2);
const SARA = user(3);

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let workspaces: WorkspacesContract;
let audit: AuditContract;
let keys: ApiKeyContract;
let clock = new Date('2026-12-23T09:00:00Z');
let w1: string;
let w2: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const as = <T>(userId: string, workspaceId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
  workspaces.withWorkspace({ userId, secondFactor: true }, workspaceId, fn);

const createKey = (workspaceId = w1, userId = OMAR, name = 'Careers ATS') =>
  as(userId, workspaceId, (ctx) => keys.create(ctx.workspaceId, ctx.userId, name, ctx));

const listed = (workspaceId = w1, userId = OMAR) => as(userId, workspaceId, (ctx) => keys.list(ctx.workspaceId, ctx));

const newWorkspace = async (name: string, creatorUserId: string) =>
  (
    await workspaces.createWorkspace({
      name,
      company: name,
      hiringFocus: 'sales',
      synthetic: true,
      creatorUserId,
    })
  ).id;

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  keys = createApiKeys(app, { now: () => clock });
  w1 = await newWorkspace('Gulf Talent Partners', OMAR);
  w2 = await newWorkspace('Demo Hiring Co', SARA);
  await withWorkspace(app, w1, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w1}, ${LAYLA}, 'recruiter', 'active')`,
    ),
  );
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Create and see once', () => {
  it('returns 32 random bytes once; only the hash, name, creator and time are stored', async () => {
    const { id, key } = await createKey();
    expect(Buffer.from(key, 'base64url')).toHaveLength(32);
    expect((await createKey()).key).not.toBe(key);
    const [row] = await admin.execute(sql`select * from identity.api_key where id = ${id}`);
    expect(row).toMatchObject({
      workspace_id: w1,
      name: 'Careers ATS',
      created_by: OMAR,
      token_hash: createHash('sha256').update(key).digest('base64url'),
      last_used_at: null,
      revoked_at: null,
    });
    expect(JSON.stringify(row)).not.toContain(key);
    const list = await listed();
    expect(list.find((k) => k.id === id)).toEqual({
      id,
      name: 'Careers ATS',
      createdBy: OMAR,
      createdAt: clock,
      lastUsedAt: null,
    });
  });

  it('the audit actions are accepted, and the entries hold neither the key nor its hash', async () => {
    const id = await as(OMAR, w1, async (ctx) => {
      const made = await keys.create(ctx.workspaceId, ctx.userId, 'Job board', ctx);
      for (const action of ['api_key.created', 'api_key.revoked'] as const)
        await audit.record(
          { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
          { action, subject: { type: 'api_key', id: made.id } },
        );
      return made.id;
    });
    const entries = await audit.listFor(w1, { type: 'api_key', id });
    expect(entries.map((e) => e.action)).toEqual(['api_key.created', 'api_key.revoked']);
    const [row] = await admin.execute<{ token_hash: string }>(
      sql`select token_hash from identity.api_key where id = ${id}`,
    );
    expect(JSON.stringify(entries)).not.toContain(row?.token_hash);
  });
});

describe('Scenario: Empty and error states', () => {
  it('a creation whose transaction fails, as a refused audit entry would, stores no key', async () => {
    await expect(
      as(OMAR, w1, async (ctx) => {
        await keys.create(ctx.workspaceId, ctx.userId, 'Never stored', ctx);
        throw new Error('audit down');
      }),
    ).rejects.toThrow('audit down');
    expect([...(await admin.execute(sql`select 1 from identity.api_key where name = 'Never stored'`))]).toEqual([]);
  });
});

describe('Scenario: Revoke', () => {
  // SAFETY: mutation check: removed `isNull(apiKey.revokedAt)` from `live` -> this test failed (the revoked key resolved)
  it('a key resolves to its workspace and is marked used; once revoked the next use is refused', async () => {
    const { id, key } = await createKey();
    clock = new Date('2026-12-23T10:00:00Z');
    expect(await keys.resolve(key)).toEqual({ keyId: id, workspaceId: w1 });
    expect((await listed()).find((k) => k.id === id)?.lastUsedAt).toEqual(clock);
    expect(await as(OMAR, w1, (ctx) => keys.revoke(ctx.workspaceId, id, ctx))).toBe(true);
    expect(await keys.resolve(key)).toBeNull();
    expect((await listed()).map((k) => k.id)).not.toContain(id);
    expect(await as(OMAR, w1, (ctx) => keys.revoke(ctx.workspaceId, id, ctx))).toBe(false);
  });

  it('an unknown key resolves to nothing', async () => {
    expect(await keys.resolve('not-a-key')).toBeNull();
    expect(await keys.resolve('')).toBeNull();
  });

  it('keeps working when its creator leaves the workspace', async () => {
    await withWorkspace(app, w1, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${w1}, ${user(4)}, 'admin', 'active')`,
      ),
    );
    const { id, key } = await createKey(w1, user(4));
    await withWorkspace(app, w1, (tx) =>
      tx.execute(sql`update workspaces.member set status = 'removed' where user_id = ${user(4)}`),
    );
    expect(await keys.resolve(key)).toEqual({ keyId: id, workspaceId: w1 });
  });
});

describe('Scenario: A recruiter cannot manage keys', () => {
  it('may see the list, but `workspace.settings` (create, revoke) is refused', async () => {
    await as(LAYLA, w1, async (ctx) => {
      await workspaces.authorize(ctx, 'api_key.view');
      await expect(workspaces.authorize(ctx, 'workspace.settings')).rejects.toBeInstanceOf(ForbiddenError);
    });
  });
});

describe('row-level security, with the repository filter removed', () => {
  // SAFETY: mutation check: added a permissive policy USING (true) on identity.api_key -> these tests and tenancy.test.ts failed
  it("another workspace reads and changes none of W1's keys", async () => {
    await createKey();
    const seen = await withWorkspace(app, w2, async (tx) => ({
      read: (await tx.execute(sql`select * from identity.api_key`)).length,
      changed: (await tx.execute(sql`update identity.api_key set revoked_at = now()`)).count,
    }));
    expect(seen).toEqual({ read: 0, changed: 0 });
    expect(await app.execute(sql`select * from identity.api_key`)).toHaveLength(0);
  });

  it('the lookup setting shows the one row with that hash, and allows no write', async () => {
    const { id, key } = await createKey();
    const hash = createHash('sha256').update(key).digest('base64url');
    await app.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.api_key_hash', ${hash}, true)`);
      expect([...(await tx.execute(sql`select id from identity.api_key`))]).toEqual([{ id }]);
      expect((await tx.execute(sql`update identity.api_key set name = 'x'`)).count).toBe(0);
    });
  });

  it("another workspace's admin cannot revoke it through the module", async () => {
    const { id, key } = await createKey();
    expect(await as(SARA, w2, (ctx) => keys.revoke(ctx.workspaceId, id, ctx))).toBe(false);
    expect(await keys.resolve(key)).toEqual({ keyId: id, workspaceId: w1 });
  });
});

describe('Scenario: A key reads nothing', () => {
  it('is not an MCP access token', async () => {
    const { key } = await createKey();
    expect(await createOAuth(app).findAccessToken(key, 'https://app.credalent.example/api/mcp')).toBeNull();
  });
});
