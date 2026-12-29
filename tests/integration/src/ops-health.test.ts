import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createDb, withWorkspace, type Db } from '@credalent/db';
import type { BacklogWindow } from '@credalent/evidence';
import { createEvidenceBacklog } from '@credalent/evidence/composition';
import { createEmailDeliveryCounts } from '@credalent/notifications/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Feature: System health (AIV-P5-023), against real PostgreSQL as the non-owner aivera_app role: each workspace's work
// and email counts read inside its own withWorkspace, as server/operator.ts reads them. Synthetic data only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const id = (n: number) => `0190d4a2-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
let next = 0x100;
const fresh = () => id(next++);

const NOW = new Date('2026-12-01T09:00:00.000Z');
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const WINDOW: BacklogWindow = {
  now: NOW,
  since: new Date('2026-11-24T09:00:00.000Z'),
  recentSince: new Date('2026-12-01T08:45:00.000Z'),
  dayStart: new Date('2026-11-30T20:00:00.000Z'),
  dayEnd: new Date('2026-12-01T20:00:00.000Z'),
};
// Planted in every text column the reads could reach: none of it may come back.
const SECRET = 'Youssef Aziz youssef.aziz@example.com';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let gulf: string;
let retail: string;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

async function source(workspaceId: string, kind: 'cv' | 'document') {
  const sourceId = fresh();
  const candidateId = fresh();
  await withWorkspace(app, workspaceId, (tx) =>
    tx.execute(sql`insert into evidence.source (id, workspace_id, candidate_id, kind, label, captured_at, synthetic, created_at)
      values (${sourceId}, ${workspaceId}, ${candidateId}, ${kind}, ${SECRET}, ${ago(60)}, true, ${ago(60)})`),
  );
  return { sourceId, candidateId };
}

async function cv(workspaceId: string, status: string, requestedMinutesAgo: number, itemMinutesAgo?: number) {
  const { sourceId, candidateId } = await source(workspaceId, 'cv');
  await withWorkspace(app, workspaceId, async (tx) => {
    await tx.execute(sql`insert into evidence.cv_parse (workspace_id, source_id, candidate_id, status, requested_at)
      values (${workspaceId}, ${sourceId}, ${candidateId}, ${status}, ${ago(requestedMinutesAgo)})`);
    if (itemMinutesAgo !== undefined)
      await tx.execute(sql`insert into evidence.item (id, workspace_id, source_id, candidate_id, excerpt, provenance,
          strength, limit_statement, synthetic, created_at)
        values (${fresh()}, ${workspaceId}, ${sourceId}, ${candidateId}, ${SECRET}, 'claim', 'claim', 'A claim.', true,
          ${ago(itemMinutesAgo)})`);
  });
}

async function documentRead(workspaceId: string, status: string) {
  const { sourceId, candidateId } = await source(workspaceId, 'document');
  await withWorkspace(app, workspaceId, (tx) =>
    tx.execute(sql`insert into evidence.document_read (workspace_id, source_id, candidate_id, status)
      values (${workspaceId}, ${sourceId}, ${candidateId}, ${status})`),
  );
}

const email = (workspaceId: string, template: string, status: string, createdMinutesAgo = 60) =>
  withWorkspace(app, workspaceId, (tx) =>
    tx.execute(sql`insert into notifications.message (id, workspace_id, template, recipient_hash, sealed, status, caused_by, created_at)
      values (${fresh()}, ${workspaceId}, ${template}, ${SECRET}, ${SECRET}, ${status}, ${fresh()}, ${ago(createdMinutesAgo)})`),
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  const workspaces = createWorkspaces(
    app,
    createAudit(app, () => NOW),
  );
  const workspace = (name: string, creatorUserId: string) =>
    workspaces
      .createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })
      .then((w) => w.id);
  gulf = await workspace('Gulf Talent Partners', id(0xa1));
  retail = await workspace('Example Retail Group', id(0xa2));

  // CVs: two waiting (one of them for the AI budget), one stuck (reads as failed), one parsed just now, one parsed long ago.
  await cv(gulf, 'pending', 2);
  await cv(gulf, 'waiting', 600);
  await cv(gulf, 'pending', 45);
  await cv(gulf, 'parsed', 10, 5);
  await cv(gulf, 'parsed', 20_000, 19_000);
  await documentRead(gulf, 'pending');
  await documentRead(gulf, 'read');
  await withWorkspace(app, gulf, async (tx) => {
    await tx.execute(sql`insert into evidence.mapping (id, workspace_id, candidate_id, job_id, rubric_version_id,
        prompt_version, model, changes, created_at)
      values (${fresh()}, ${gulf}, ${fresh()}, ${fresh()}, ${fresh()}, 'p@1', 'gpt-main', '[]'::jsonb, ${ago(60)})`);
    for (const reason of ['failed', 'budget'])
      await tx.execute(sql`insert into evidence.mapping_failure (workspace_id, candidate_id, job_id, failed_at, reason)
        values (${gulf}, ${fresh()}, ${fresh()}, ${ago(60)}, ${reason})`);
    // Sent two days ago and reminded every two days: one reminder falls due today; the answered one never does.
    for (const status of ['sent', 'answered'])
      await tx.execute(sql`insert into evidence.request (id, workspace_id, candidate_id, job_id, requested_by, message, status, sent_at, created_at)
        values (${fresh()}, ${gulf}, ${fresh()}, ${fresh()}, ${fresh()}, ${SECRET}, ${status}, ${ago(2 * 1440)}, ${ago(2 * 1440)})`);
  });

  for (const status of ['sent', 'sent', 'bounced', 'queued']) await email(gulf, 'evidence-request', status);
  await email(gulf, 'evidence-request', 'sent', 8 * 1440);
  await email(retail, 'member-invitation', 'failed');
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Scenario: Background work, counted per workspace', () => {
  it('counts what waits, what finished and failed, the recent rate and the reminders due today', async () => {
    expect(await createEvidenceBacklog(app).countsFor(gulf, WINDOW)).toEqual({
      cvs: { waiting: 2, done: 1, failed: 1, recent: 1 },
      checks: { waiting: 1, done: 1, failed: 1, recent: 0 },
      remindersToday: 1,
    });
  });

  it('reads another workspace as its own zeros: RLS unchanged', async () => {
    expect(await createEvidenceBacklog(app).countsFor(retail, WINDOW)).toEqual({
      cvs: { waiting: 0, done: 0, failed: 0, recent: 0 },
      checks: { waiting: 0, done: 0, failed: 0, recent: 0 },
      remindersToday: 0,
    });
  });
});

describe('Scenario: Email delivery and Counts only', () => {
  it('counts the last 7 days by template and status, per workspace', async () => {
    const counts = await createEmailDeliveryCounts(app).countsFor(gulf, WINDOW.since);
    expect(counts.toSorted((a, b) => a.status.localeCompare(b.status))).toEqual([
      { template: 'evidence-request', status: 'bounced', count: 1 },
      { template: 'evidence-request', status: 'queued', count: 1 },
      { template: 'evidence-request', status: 'sent', count: 2 },
    ]);
  });

  // SAFETY: mutation check: added `sealed: message.sealed` to the email counts' select and group -> this test failed
  it('returns no recipient, subject, candidate name or other text', async () => {
    const emails = createEmailDeliveryCounts(app);
    const all = [
      await createEvidenceBacklog(app).countsFor(gulf, WINDOW),
      await emails.countsFor(gulf, WINDOW.since),
      await emails.countsFor(retail, WINDOW.since),
      await emails.countsForCredalent(WINDOW.since),
    ];
    const text = JSON.stringify(all);
    expect(text).not.toContain('Youssef');
    expect(text).not.toContain('example.com');
    expect(text).not.toMatch(/0190d4a2/);
  });
});
