import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { IdentityContract } from '@credalent/identity';
import { createIdentity } from '@credalent/identity/composition';
import type { Role, WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P1-382: "Save" on Your account against real PostgreSQL, as the non-owner aivera_app role. The server action
// (apps/web/src/features/account/services/saveDisplayName.ts) runs these steps in the request's workspace transaction:
// the session's user is renamed, then `member.display_name_changed` is audited last. Its input gate is the unit test beside it.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const ISSUER = 'https://tenant.ciamlogin.credalent.example/v2.0';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let identity: IdentityContract;
let audit: AuditContract;
let workspaces: WorkspacesContract;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const newUser = (n: number, displayName: string) =>
  identity
    .upsertUserFromIdToken({
      issuer: ISSUER,
      subject: `s-${n}`,
      email: `user${n}@example.com`,
      emailVerified: true,
      displayName,
    })
    .then((u) => u.id);

const addMember = (workspaceId: string, userId: string, role: Role) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute(
      sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${workspaceId}, ${userId}, ${role}, 'active')`,
    ),
  );

/** The action's steps, with an injectable audit so a failing one can be tried. */
const save = (
  userId: string,
  workspaceId: string,
  displayName: string,
  recorder: Pick<AuditContract, 'record'> = audit,
  engine: WorkspacesContract = workspaces,
) =>
  engine.withWorkspace({ userId }, workspaceId, async (ctx: WorkspaceContext) => {
    await identity.setDisplayName(ctx.userId, displayName, { tx: ctx.tx });
    await recorder.record(
      { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
      {
        action: 'member.display_name_changed',
        subject: { type: 'member', id: ctx.userId },
        after: { field: 'displayName' },
      },
    );
  });

const nameOf = async (userId: string) => (await identity.getUser(userId))?.displayName;
const trail = (workspaceId: string, userId: string) => audit.listFor(workspaceId, { type: 'member', id: userId });

let a: string;
let b: string;
let ayesha: string;
let zaid: string;

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  identity = createIdentity(app, { trustedIssuer: ISSUER });
  audit = createAudit(app);
  workspaces = createWorkspaces(app, audit);
  ayesha = await newUser(1, 'Ayesha Recruiter');
  zaid = await newUser(2, 'Zaid Recruiter');
  const make = (name: string) =>
    workspaces.createWorkspace({
      name,
      company: name,
      hiringFocus: 'AI and LLM engineering',
      synthetic: true,
      creatorUserId: ayesha,
    });
  a = (await make('Names A P1-382')).id;
  b = (await make('Names B P1-382')).id;
  await addMember(a, zaid, 'recruiter');
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Feature: Your account profile (AIV-P1-382)', () => {
  // SAFETY: mutation check: renamed zaid instead of ctx.userId -> this test and the next two failed (wrong person renamed)
  it("Scenario: Saving changes my name only, audited with my id and no name; another member's name is untouched", async () => {
    await save(ayesha, a, '  Ayesha R.  ');
    expect(await nameOf(ayesha)).toBe('Ayesha R.');
    expect(await nameOf(zaid)).toBe('Zaid Recruiter');
    const [entry, ...rest] = await trail(a, ayesha);
    expect(rest).toEqual([]);
    expect([entry?.action, entry?.actor, entry?.after]).toEqual([
      'member.display_name_changed',
      { type: 'user', id: ayesha },
      { field: 'displayName' },
    ]);
    expect(entry?.occurredAt).toBeInstanceOf(Date);
    expect(JSON.stringify(entry)).not.toContain('Ayesha R.');
    expect(await trail(a, zaid)).toEqual([]);
  });

  // SAFETY: mutation check: swallowed the audit failure (.catch) -> this test failed (the name changed with nothing on record)
  it('the audit write is last: when it fails, the name stays as it was', async () => {
    const failing = { record: async () => Promise.reject(new Error('audit down')) };
    await expect(save(zaid, a, 'Zaid Changed', failing)).rejects.toThrow('audit down');
    expect(await nameOf(zaid)).toBe('Zaid Recruiter');
    expect(await trail(a, zaid)).toEqual([]);
  });

  it('an empty or too long name is refused and nothing is saved or audited', async () => {
    await expect(save(zaid, a, '   ')).rejects.toThrow();
    await expect(save(zaid, a, 'x'.repeat(121))).rejects.toThrow();
    expect(await nameOf(zaid)).toBe('Zaid Recruiter');
    expect(await trail(a, zaid)).toEqual([]);
  });

  // SAFETY: the policy's own mutation checks (USING (true); NO FORCE) are in audit.test.ts; this shows the new action's entry is covered by them.
  it('Scenario: Another workspace cannot read the entry, with no repository filter', async () => {
    const rows = await withWorkspace(app, b, (tx) =>
      tx.execute<{ workspace_id: string; action: string }>(sql`select workspace_id, action from audit.entry`),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.workspace_id === b && r.action !== 'member.display_name_changed')).toBe(true);
    expect([...(await app.execute(sql`select * from audit.entry`))]).toEqual([]);
  });
});
