import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import type { PlanFeatures, PlanFields } from '@credalent/billing';
import { createPlans, createSubscriptions } from '@credalent/billing/composition';
import { createDb, migrateModules, MODULES, type Db } from '@credalent/db';
import { createIdentity } from '@credalent/identity/composition';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// AIV-P5-043, AIV-P5-070: the web app's real actions behind the feature guards, through `workspaceAction` and
// `inActiveWorkspace`, against real PostgreSQL as aivera_app. Only the session and Next's request are replaced.
// Gulf Talent Partners reads a small plan; Sample Logistics LLC one with everything. Synthetic cast only.

const who = vi.hoisted(() => ({ userId: '', users: null as unknown }));
const web = vi.hoisted(() => new URL('../../../apps/web/src/', import.meta.url).pathname);
vi.mock('../../../apps/web/src/server/auth', () => ({
  getSessionUserId: async () => who.userId,
  sessionProof: async () => ({ mfaAt: Math.floor(Date.now() / 1000) }),
  getIdentity: () => who.users,
}));
vi.mock('../../../apps/web/node_modules/next/cache.js', () => ({ revalidatePath: vi.fn() }));
vi.mock('../../../apps/web/node_modules/next/headers.js', () => ({ headers: async () => new Headers() }));
const stop = vi.hoisted(() => (what: string) => () => {
  throw new Error(`NEXT_${what}`);
});
vi.mock('../../../apps/web/node_modules/next/navigation.js', () => {
  return {
    forbidden: stop('403'),
    unauthorized: stop('401'),
    notFound: stop('404'),
    redirect: stop('REDIRECT'),
    unstable_rethrow: (error: unknown) => {
      if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
    },
  };
});

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const PIA = '0190d4a2-0000-7000-8000-000000000009';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
const ids = { alex: '', zaid: '', sana: '', lina: '' };
const ws = { gulf: '', sample: '' };
let closedJob = '';
let openJob = '';
let sampleJob = '';

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
/** A file of the web app, loaded by path once the environment is set. */
const load = (path: string) => import(/* @vite-ignore */ join(web, path));
const as = (userId: string) => {
  who.userId = userId;
};
const rows = async (query: ReturnType<typeof sql>) => (await admin.execute<{ n: number }>(query))[0]?.n;
const audited = () => rows(sql`select count(*)::int as n from audit.entry`);

const invite = async (email: string) => {
  const { inviteMember } = await load('features/members/services/memberActions.ts');
  const form = new FormData();
  for (const [key, value] of Object.entries({ email, role: 'recruiter', name: '', title: '' })) form.set(key, value);
  return inviteMember({ error: null, invited: null, values: { email: '', name: '', title: '' } }, form);
};

const stage = async (id: string) =>
  (await admin.execute<{ stage: string }>(sql`select stage from jobs.job where id = ${id}`))[0]?.stage;

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const features = (on: boolean): PlanFeatures => {
  const value = { kind: on ? ('on' as const) : ('off' as const) };
  return {
    'intake.email': value,
    'intake.outlook': value,
    'intake.cvs': { kind: 'number', value: 200 },
    'evidence.checks': { kind: 'number', value: 500 },
    'evidence.authorship': value,
    'interviews.calendar': value,
    'interviews.live': value,
    'lang.arabic': value,
    'brand.workspace': value,
    'packs.client': value,
    'brand.domain': value,
    'auth.sso': value,
    'export.audit': value,
    'api.access': value,
    'api.connector': value,
  };
};
const plan = (name: string, members: number, liveJobs: number, on: boolean): PlanFields => ({
  audience: 'workspace',
  name,
  description: 'Synthetic.',
  pricing: 'list',
  price: aed(100),
  yearlyPrice: null,
  period: 'monthly',
  vat: 'excluded',
  trialDays: 0,
  membersIncluded: members,
  liveJobs,
  extraMember: aed(100),
  eligibility: null,
  endsAfterMonths: null,
  onSaleFrom: null,
  visibility: 'public',
  features: features(on),
});

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  vi.stubEnv('APP_ENV', 'local');
  vi.stubEnv('DATABASE_URL', urlFor('aivera_app'));
  vi.stubEnv('PILOT_MODE', 'off');
  app = createDb(urlFor('aivera_app'), { max: 2 });
  const audit = createAudit(app);
  const workspaces = createWorkspaces(app, audit);
  const jobs = createJobs(workspaces, audit);
  const identity = createIdentity(app, { trustedIssuer: 'https://tenant.credalent.example' });
  who.users = identity;
  for (const name of ['alex', 'zaid', 'sana', 'lina'] as const)
    ids[name] = (
      await identity.upsertUserFromIdToken({
        issuer: 'https://tenant.credalent.example',
        subject: name,
        email: `${name}@example.com`,
        emailVerified: true,
        displayName: `${name} synthetic`,
      })
    ).id;
  const workspace = async (name: string, creatorUserId: string) =>
    (await workspaces.createWorkspace({ name, company: name, hiringFocus: 'AI', synthetic: true, creatorUserId })).id;
  ws.gulf = await workspace('Gulf Talent Partners', ids.alex);
  ws.sample = await workspace('Sample Logistics LLC', ids.sana);
  await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
    (${ws.gulf}, ${ids.zaid}, 'recruiter', 'active'), (${ws.gulf}, ${ids.lina}, 'interviewer', 'active')`);
  const job = (workspaceId: string, userId: string, title: string) =>
    workspaces.withWorkspace({ userId }, workspaceId, async (ctx) =>
      jobs.createJob(ctx, { title, jobType: 'software_engineering', description: 'Synthetic.', synthetic: true }),
    );
  // Gulf had two jobs before the small plan's limit of one applied; one of them has since been closed.
  openJob = (await job(ws.gulf, ids.alex, 'Data Engineer')).id;
  closedJob = (await job(ws.gulf, ids.alex, 'QA Engineer')).id;
  await workspaces.withWorkspace({ userId: ids.alex }, ws.gulf, (ctx) => jobs.closeJob(ctx, closedJob, 'Filled.'));
  sampleJob = (await job(ws.sample, ids.sana, 'Senior Backend Engineer')).id;

  const plans = createPlans(app, audit);
  const subscriptions = createSubscriptions(app, audit, {
    workspaceExists: async () => true,
    accountExists: async () => true,
  });
  for (const [n, workspaceId, fields] of [
    [1, ws.gulf, plan('Small', 3, 1, false)],
    [2, ws.sample, plan('Everything', 50, 20, true)],
  ] as const) {
    const planId = await plans.createPlan({ operatorId: PIA, fields });
    await plans.putOnSale({ operatorId: PIA, planId, reason: 'Goes on sale for the test' });
    await subscriptions.createWorkspaceSubscription({
      operatorId: PIA,
      requestKey: `0190d4a2-0000-7000-8000-0000000000c${n}`,
      fields: {
        workspaceId,
        planId,
        members: fields.membersIncluded as number,
        period: 'monthly',
        startsOn: new Date().toISOString().slice(0, 10),
        payment: 'invoice',
        addOns: [],
        overrides: [],
        reason: 'Pilot agreement',
      },
    });
  }
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('A call without the feature answers with the reason and the key, and writes nothing', () => {
  // SAFETY: mutation check: removed the featureLock call from setConnector -> this test failed (turned on)
  it('the connector switch: 403 to turn on; turning it off always works', async () => {
    const { setConnector } = await load('features/settings/services/setConnector.ts');
    as(ids.alex);
    const before = await audited();
    expect(await setConnector({ enabled: true, reason: 'Recruiters asked for it' })).toEqual({
      error: 'feature_not_in_plan',
      feature: 'api.connector',
    });
    expect(await audited()).toBe(before);
    expect(await setConnector({ enabled: false, reason: 'Keep it off for now' })).toBe(false);
    as(ids.sana);
    expect(await setConnector({ enabled: true, reason: 'Recruiters asked for it' })).toBe(true);
  });

  it('saving branding and creating an API key', async () => {
    const { saveBranding } = await load('features/branding/services/saveBranding.ts');
    const { createApiKey } = await load('features/settings/services/apiKeys.ts');
    as(ids.alex);
    const before = await audited();
    expect(
      await saveBranding({ name: 'Gulf Talent Partners', accent: 'teal', logoFileId: null, brandColor: null }),
    ).toEqual({ error: 'feature_not_in_plan', feature: 'brand.workspace' });
    expect(await createApiKey({ name: 'Careers site' })).toEqual({
      error: 'feature_not_in_plan',
      feature: 'api.access',
    });
    expect(await audited()).toBe(before);
    expect(await rows(sql`select count(*)::int as n from identity.api_key`)).toBe(0);
  });

  // SAFETY: mutation check: ran featureLock before authorize in exportAuditTrail -> the authorisation-first test failed
  it('the audit export answers 403 with the body; the trail itself is kept', async () => {
    const { GET } = await load('app/(recruiter)/app/jobs/(job)/[jobId]/audit/export/route.ts');
    as(ids.alex);
    const before = await audited();
    const refused: Response = await GET(new Request('https://x.credalent.example'), {
      params: Promise.resolve({ jobId: openJob }),
    });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'feature_not_in_plan', feature: 'export.audit' });
    expect(await audited()).toBe(before);
  });

  it('authorisation comes first: an interviewer and another workspace’s job never reach the feature check', async () => {
    const { GET } = await load('app/(recruiter)/app/jobs/(job)/[jobId]/audit/export/route.ts');
    const get = (jobId: string) =>
      GET(new Request('https://x.credalent.example'), { params: Promise.resolve({ jobId }) });
    as(ids.lina);
    await expect(get(openJob)).rejects.toThrow('NEXT_403');
    // Gulf's member on a Sample Logistics job: not found, whatever either plan holds.
    as(ids.alex);
    expect((await get(sampleJob)).status).toBe(404);
    const { setConnector } = await load('features/settings/services/setConnector.ts');
    as(ids.zaid);
    await expect(setConnector({ enabled: true, reason: 'Not an admin at all' })).rejects.toThrow('NEXT_403');
  });
});

describe('Limits are counted from stored rows and take nothing away', () => {
  // SAFETY: mutation check: removed the featureLock call from inviteMember -> this test failed (an invitation was stored)
  it('at 3 of 3 members nobody is invited and the members keep access', async () => {
    as(ids.alex);
    expect(await invite('priya.invited@example.com')).toMatchObject({ error: 'limit', invited: null });
    expect(await rows(sql`select count(*)::int as n from workspaces.invitation where workspace_id = ${ws.gulf}`)).toBe(
      0,
    );
    expect(
      await rows(
        sql`select count(*)::int as n from workspaces.member where workspace_id = ${ws.gulf} and status = 'active'`,
      ),
    ).toBe(3);
    as(ids.sana);
    expect(await invite('omar.invited@example.com')).toMatchObject({ error: null });
  });

  // SAFETY: mutation check: closed every other open job in the reopen branch -> this test failed (no job left open)
  it('at 1 of 1 live jobs a closed job stays closed and the open one stays open', async () => {
    const { closeJob } = await load('features/job-header/services/closeJob.ts');
    as(ids.alex);
    expect(await closeJob({ jobId: closedJob, reopen: true, reason: 'One more place.' })).toEqual({
      ok: false,
      error: 'limit',
    });
    expect(await stage(closedJob)).toBe('closed');
    expect(await stage(openJob)).not.toBe('closed');
  });

  it('the workspace is the session’s: nothing a client sends moves a call to the other plan', async () => {
    const { setConnector } = await load('features/settings/services/setConnector.ts');
    as(ids.alex);
    const sent = { enabled: true, reason: 'Recruiters asked for it', workspaceId: ws.sample };
    const answer = await setConnector(sent).then(
      (result: unknown) => result,
      () => 'refused',
    );
    expect(['refused', { error: 'feature_not_in_plan', feature: 'api.connector' }]).toContainEqual(answer);
  });
});
