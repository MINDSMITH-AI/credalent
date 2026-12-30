import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { createAssessment } from '@credalent/assessment/composition';
import type { PlanFeatures, PlanFields } from '@credalent/billing';
import { createEntitlements, createPlans, createSubscriptions, createUsage } from '@credalent/billing/composition';
import { createCandidates, displayNamesInWorkspace } from '@credalent/candidates/composition';
import { createDb, migrateModules, MODULES, newEnvelope, withWorkspace, type Db } from '@credalent/db';
import type { Handler } from '@credalent/db/consumer';
import { uuidv7 } from '@credalent/db/uuidv7';
import { createDecisions } from '@credalent/decisions/composition';
import { EvidenceMappingRequestedV1 } from '@credalent/evidence';
import { createEvidence, readCheckedSinceAsSystem } from '@credalent/evidence/composition';
import { createApiKeys, createIdentity } from '@credalent/identity/composition';
import { createCandidateJobResolver, createIntake, readApplicationStageAsSystem } from '@credalent/intake/composition';
import { createApprovedRubricReads, createJobs } from '@credalent/jobs/composition';
import { createCompanyPeople, createWorkspaces, settingsAsSystem } from '@credalent/workspaces/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { gulfDay } from '@credalent/i18n/gulf-day';
import {
  createFeatureGate,
  firstEvidenceCheck,
  holdEvidenceChecks,
  type MappingRequest,
} from '../../../apps/backend/worker/src/featureGate.ts';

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
// No file storage, except where a test gives one.
const storage = vi.hoisted(() => ({ files: null as unknown }));
vi.mock('../../../apps/web/src/server/files.ts', async (original) => ({
  ...(await original<object>()),
  getFiles: () => storage.files,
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
const YARA = '0190d4a2-0000-7000-8000-00000000000a';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
const ids = { alex: '', zaid: '', sana: '', lina: '', omar: '' };
const ws = { gulf: '', sample: '', race: '' };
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

/** "Add people" with one address (AIV-P2-209), each call a send of its own: a new request key. */
const invite = async (email: string, role = 'recruiter', jobId?: string, groupId: string | null = null) => {
  const { addPeople } = await load('features/members/services/memberActions.ts');
  return addPeople({
    emails: [email],
    role,
    jobIds: jobId ? [jobId] : [],
    clientIds: [],
    groupId,
    words: '',
    requestKey: uuidv7(),
  }) as Promise<{ ok: boolean; error?: string }>;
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
  for (const name of ['alex', 'zaid', 'sana', 'lina', 'omar'] as const)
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
  // One member on a plan of two: exactly one seat left.
  ws.race = await workspace('Falcon Pay', ids.omar);
  // Gulf's three places are taken (AIV-P2-207): Alex who made it, Zaid, and an admin. Lina the interviewer uses none.
  await admin.execute(sql`insert into workspaces.member (workspace_id, user_id, role, status) values
    (${ws.gulf}, ${ids.zaid}, 'recruiter', 'active'), (${ws.gulf}, ${ids.lina}, 'interviewer', 'active'),
    (${ws.gulf}, ${YARA}, 'admin', 'active')`);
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
    seatsInUse: async () => 0,
    onSubscribed: async () => {},
  });
  for (const [n, workspaceId, fields] of [
    [1, ws.gulf, plan('Small', 3, 1, false)],
    [2, ws.sample, plan('Everything', 50, 20, true)],
    [3, ws.race, plan('Two seats', 2, 1, false)],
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
        startsOn: gulfDay(new Date()),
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

const connectorSwitches = () =>
  admin.execute(
    sql`select workspace_id, value ->> 'connectorEnabled' as connector from workspaces.settings order by workspace_id`,
  );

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
    // Gulf's member on a Sample Logistics job: not found whatever the role or either plan holds (AIV-P5-082).
    // SAFETY: mutation check: authorised before the not-found answer in exportAuditTrail -> the interviewer's 404 failed
    const before = await audited();
    for (const member of [ids.alex, ids.zaid, ids.lina]) {
      as(member);
      const answer: Response = await get(sampleJob);
      expect(answer.status).toBe(404);
      expect(await answer.text()).toBe('');
    }
    expect(await audited()).toBe(before);
    const { setConnector } = await load('features/settings/services/setConnector.ts');
    as(ids.zaid);
    await expect(setConnector({ enabled: true, reason: 'Not an admin at all' })).rejects.toThrow('NEXT_403');
  });
});

describe('Limits are counted from stored rows and take nothing away', () => {
  // SAFETY: mutation check: made assertRoomFor return before it asks the places (addPeople, AIV-P2-209) -> this test
  // failed (an invitation was stored)
  it('at 3 of 3 places no recruiter is invited and the members keep access', async () => {
    as(ids.alex);
    expect(await invite('priya.invited@example.com')).toEqual({
      ok: false,
      error: 'quota_reached',
      feature: 'core.members',
    });
    expect(await rows(sql`select count(*)::int as n from workspaces.invitation where workspace_id = ${ws.gulf}`)).toBe(
      0,
    );
    expect(
      await rows(
        sql`select count(*)::int as n from workspaces.member where workspace_id = ${ws.gulf} and status = 'active'`,
      ),
    ).toBe(4);
    as(ids.sana);
    expect(await invite('omar.invited@example.com')).toMatchObject({ ok: true });
  });

  // SAFETY: mutation check: made assertRoomFor return before it asks the places -> this test failed (invited)
  it("at 3 of 3 places a group's leader invites no recruiter into it either (AIV-P2-216)", async () => {
    const groupId = uuidv7();
    await admin.execute(
      sql`insert into workspaces.work_group (id, workspace_id, name) values (${groupId}, ${ws.gulf}, 'Banking')`,
    );
    await admin.execute(sql`insert into workspaces.work_group_member (workspace_id, group_id, user_id, leader)
      values (${ws.gulf}, ${groupId}, ${ids.zaid}, true)`);
    as(ids.zaid);
    expect(await invite('priya.invited@example.com', 'recruiter', undefined, groupId)).toEqual({
      ok: false,
      error: 'quota_reached',
      feature: 'core.members',
    });
    expect(await rows(sql`select count(*)::int as n from workspaces.invitation where workspace_id = ${ws.gulf}`)).toBe(
      0,
    );
    await admin.execute(sql`delete from workspaces.work_group where id = ${groupId}`);
  });

  // AIV-P2-207 (ADR-029 point 12): hiring owners and interviewers are free, so they join at the limit; a role change
  // that needs a place is refused there. The free invitations are revoked after, so later tests count as before.
  // SAFETY: mutation check: removed `if (!recruits(role)) return;` from assertRoomFor, so every role asks the limit ->
  // this test failed (the interviewer was refused)
  it('at 3 of 3 places an interviewer and a hiring owner are still invited', async () => {
    as(ids.alex);
    for (const [email, role] of [
      ['lina.guest@example.com', 'interviewer'],
      ['huda.owner@example.com', 'hiring_owner'],
    ] as const)
      expect(await invite(email, role, openJob)).toMatchObject({ ok: true, people: [{ email }] });
    expect(
      await admin.execute(sql`select role from workspaces.invitation where workspace_id = ${ws.gulf} order by role`),
    ).toEqual([{ role: 'hiring_owner' }, { role: 'interviewer' }]);
    // Free people do not move the count: a recruiter is still refused at 3 of 3.
    expect(await invite('priya.invited@example.com')).toMatchObject({ ok: false, error: 'quota_reached' });
    await admin.execute(sql`delete from workspaces.invitation where workspace_id = ${ws.gulf}`);
  });

  // AIV-P2-218: "Yes" to someone who asked to join claims a place as an invitation does.
  // SAFETY: mutation check: removed the placeLock return from answerJoin -> this test failed (omar became a recruiter
  // at 3 of 3)
  it('at 3 of 3 places a person asking to join is not added as a recruiter, and their request still waits; as an interviewer they are', async () => {
    const { answerJoin } = await load('features/members/services/joinRequests.ts');
    as(ids.alex);
    const requestId = uuidv7();
    await admin.execute(sql`insert into workspaces.join_request (id, workspace_id, user_id, asked_at, expires_at)
      values (${requestId}, ${ws.gulf}, ${ids.omar}, now(), now() + interval '30 days')`);
    const before = await audited();
    const yes = { answer: 'yes', requestId, clientIds: [] };
    expect(await answerJoin({ ...yes, role: 'recruiter', jobIds: [] })).toEqual({
      ok: false,
      error: 'quota_reached',
      feature: 'core.members',
    });
    const roleOf = async () =>
      (
        await admin.execute<{ role: string }>(
          sql`select role from workspaces.member where workspace_id = ${ws.gulf} and user_id = ${ids.omar}`,
        )
      )[0]?.role;
    expect(await roleOf()).toBeUndefined();
    expect(await audited()).toBe(before);
    // Another workspace's job is no job of this one: nothing is stored either.
    expect(await answerJoin({ ...yes, role: 'interviewer', jobIds: [sampleJob] })).toEqual({
      ok: false,
      error: 'jobsRequired',
    });
    expect(await audited()).toBe(before);
    expect(await answerJoin({ ...yes, role: 'interviewer', jobIds: [openJob] })).toEqual({ ok: true });
    expect(await roleOf()).toBe('interviewer');
    // As before for the tests after this one.
    for (const table of ['job_grant', 'member', 'join_request'])
      await admin.execute(
        sql`delete from ${sql.identifier('workspaces')}.${sql.identifier(table)} where workspace_id = ${ws.gulf} and user_id = ${ids.omar}`,
      );
  });

  // SAFETY: mutation check: dropped the takesPlace callback from manageMember's changeRole call -> this test failed
  // (Lina became a recruiter at 3 of 3)
  it('at 3 of 3 places an interviewer is not made a recruiter: the role stays and nothing is audited', async () => {
    const { manageMember } = await load('features/members/services/memberActions.ts');
    as(ids.alex);
    const before = await audited();
    const change = (role: string) => {
      const form = new FormData();
      for (const [key, value] of Object.entries({ intent: 'role', userId: ids.lina, role })) form.set(key, value);
      return manageMember({ error: null, done: 0, link: null }, form);
    };
    expect(await change('recruiter')).toEqual({ error: 'quota_reached', feature: 'core.members', done: 0, link: null });
    const roleOf = async () =>
      (
        await admin.execute<{ role: string }>(
          sql`select role from workspaces.member where workspace_id = ${ws.gulf} and user_id = ${ids.lina}`,
        )
      )[0]?.role;
    expect(await roleOf()).toBe('interviewer');
    expect(await audited()).toBe(before);
    // Between two free roles no place is needed, so the change is made.
    expect(await change('hiring_owner')).toMatchObject({ error: null, done: 1 });
    expect(await roleOf()).toBe('hiring_owner');
    expect(await change('interviewer')).toMatchObject({ error: null, done: 1 });
  });

  // SAFETY: mutation check: removed the lock return from the reopen branch -> this test failed (the job reopened)
  it('at 1 of 1 live jobs a closed job stays closed and the open one stays open', async () => {
    const { closeJob } = await load('features/job-header/services/closeJob.ts');
    as(ids.alex);
    expect(await closeJob({ jobId: closedJob, reopen: true, reason: 'One more place.' })).toEqual({
      ok: false,
      error: 'quota_reached',
      feature: 'core.jobs',
    });
    // Reopening the job that is already open takes no new place, so it is not refused and changes nothing.
    const before = await audited();
    expect(await closeJob({ jobId: openJob, reopen: true, reason: 'Sent twice.' })).toEqual({ ok: true });
    expect(await audited()).toBe(before);
    expect(await stage(closedJob)).toBe('closed');
    expect(await stage(openJob)).not.toBe('closed');
  });

  it('the workspace is the session’s: naming the other workspace moves nothing to its plan', async () => {
    const { setConnector } = await load('features/settings/services/setConnector.ts');
    as(ids.alex);
    const before = [await connectorSwitches(), await audited()];
    const sent = { enabled: true, reason: 'Recruiters asked for it', workspaceId: ws.sample };
    // The input is strict: a workspace id is not something the action takes.
    await expect(setConnector(sent)).rejects.toThrow('workspaceId');
    expect([await connectorSwitches(), await audited()]).toEqual(before);
  });
});

const invitations = () =>
  rows(sql`select count(*)::int as n from workspaces.invitation where workspace_id = ${ws.race}`);

/** How many of the web app's connections are waiting on a lock. */
const waiting = () =>
  rows(sql`select count(*)::int as n from pg_stat_activity
    where datname = current_database() and usename = 'aivera_app' and wait_event_type = 'Lock'`);

describe('two invitations at the last seat, and a new link for an expired one (AIV-P5-070)', () => {
  // SAFETY: mutation check: dropped `{ claim: true }` from assertRoomFor's featureState call (addPeople) -> this test
  // failed (both invitations were made)
  it('exactly one of two invitations sent at once is made', async () => {
    as(ids.omar);
    // Inserts are held until both calls are waiting on the database, so neither can finish before the other counts.
    const gate = createDb(container.getConnectionUri(), { max: 1 });
    let sent: Promise<{ ok: boolean; error?: string }[]> | undefined;
    try {
      await gate.transaction(async (tx) => {
        await tx.execute(sql`lock table workspaces.invitation in exclusive mode`);
        sent = Promise.all([invite('noura.invited@example.com'), invite('yusuf.invited@example.com')]);
        await vi.waitFor(async () => expect(await waiting()).toBe(2), { timeout: 10_000, interval: 50 });
      });
    } finally {
      await gate.$client.end();
    }
    expect((await sent)?.map((a) => (a.ok ? 'made' : a.error)).toSorted()).toEqual(['made', 'quota_reached']);
    expect(await invitations()).toBe(1);
  });

  // SAFETY: mutation check: removed the lock return from the reissue in manageMember -> this test failed
  it('an expired invitation cannot be given a new link once its seat is taken', async () => {
    const { manageMember } = await load('features/members/services/memberActions.ts');
    as(ids.omar);
    await admin.execute(
      sql`update workspaces.invitation set expires_at = now() - interval '1 day' where workspace_id = ${ws.race}`,
    );
    const [expired] = await admin.execute<{ id: string; token_hash: string }>(
      sql`select id, token_hash from workspaces.invitation where workspace_id = ${ws.race}`,
    );
    expect(await invite('maya.invited@example.com')).toMatchObject({ ok: true });
    const before = await audited();
    const form = new FormData();
    form.set('intent', 'reissue');
    form.set('invitationId', expired?.id ?? '');
    expect(await manageMember({ error: null, done: 0, link: null }, form)).toEqual({
      error: 'quota_reached',
      feature: 'core.members',
      done: 0,
      link: null,
    });
    expect(await audited()).toBe(before);
    expect(
      await rows(sql`select count(*)::int as n from workspaces.invitation
      where id = ${expired?.id} and token_hash = ${expired?.token_hash} and expires_at < now()`),
    ).toBe(1);
  });

  // AIV-P2-204: an operator's "Send again" claims the same limit, in the workspace's own transaction.
  // SAFETY: mutation check: made `membersLock` answer null without asking `featureLock` -> this test failed (the ended invitation got a new link at 2 of 2 places)
  it('an operator cannot send an expired invitation again once its seat is taken either', async () => {
    const { membersLock } = await load('server/features.ts');
    const [expired] = await admin.execute<{ id: string; token_hash: string }>(
      sql`select id, token_hash from workspaces.invitation where workspace_id = ${ws.race} and expires_at < now()`,
    );
    const before = await audited();
    const sent: string[] = [];
    const result = await createCompanyPeople(app, createAudit(app)).resendInvitation(
      { operatorId: PIA, workspaceId: ws.race, invitationId: expired?.id ?? '' },
      async (_tx, invitation) => void sent.push(invitation.id),
      async (tx) => (await membersLock({ tx, workspaceId: ws.race })) !== null,
    );
    expect(result).toBe('places_full');
    expect(sent).toEqual([]);
    expect(await audited()).toBe(before);
    expect(
      await rows(sql`select count(*)::int as n from workspaces.invitation
      where id = ${expired?.id} and token_hash = ${expired?.token_hash} and expires_at < now()`),
    ).toBe(1);
  });
});

const stored = async () =>
  (
    await admin.execute(sql`select
      (select count(*) from audit.entry)::int as audit,
      (select count(*) from decisions.pack)::int as packs,
      (select count(*) from decisions.pack_share)::int as shares,
      (select count(*) from decisions.pack_share where last_opened_at is not null or responded_at is not null)::int as used,
      (select string_agg(token_hash, ',' order by id) from decisions.pack_share) as tokens,
      (select count(*) from jobs.job)::int as jobs,
      (select count(*) from workspaces.invitation)::int as invitations,
      (select count(*) from evidence.outbox)::int as requests`)
  )[0];

/** An approved guide, one assessed applicant, a pack and one client link, made through the modules themselves. */
async function packFor(workspaceId: string, userId: string, jobId: string) {
  const audit = createAudit(app);
  const workspaces = createWorkspaces(app, audit);
  const jobs = createJobs(workspaces, audit);
  const intake = createIntake(workspaces, createCandidates(workspaces), jobs, displayNamesInWorkspace, audit);
  const evidence = createEvidence(
    workspaces,
    audit,
    undefined,
    createCandidateJobResolver(jobs),
    undefined,
    undefined,
    createApprovedRubricReads().approvedRubric,
  );
  const assessment = createAssessment(workspaces, audit, jobs);
  const decisions = createDecisions(workspaces, jobs, assessment, audit);
  const inside = <T>(fn: Parameters<typeof workspaces.withWorkspace<T>>[2]) =>
    workspaces.withWorkspace({ userId }, workspaceId, fn);
  await inside(async (ctx) => {
    const saved = await jobs.saveRubric(ctx, jobId, {
      successStatement: 'Ships reliable services.',
      competencies: [
        {
          name: 'Services in production',
          evidenceExpected: 'A repository',
          weightPercent: 100,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        },
      ],
    });
    const sent = await jobs.submitRubric(ctx, saved.id);
    await jobs.approveRubric(ctx, sent.id, 'Synthetic: approved for the test.', { revision: sent.revision });
  });
  const rubric = await withWorkspace(app, workspaceId, (tx) =>
    createApprovedRubricReads().approvedRubric(tx, workspaceId, jobId),
  );
  if (!rubric) throw new Error('No approved rubric');
  const apply = (displayName: string, email: string) =>
    inside((ctx) =>
      intake.receiveApplication(ctx, {
        jobId,
        person: { displayName, identifiers: [{ type: 'email', value: email }], synthetic: true },
        source: 'careers_page',
      }),
    );
  const { personId } = await apply('Sara Al Qahtani', 'sara.alqahtani@example.com');
  await inside(async (ctx) => {
    await evidence.recordEvidence(ctx, {
      candidateId: personId,
      source: {
        kind: 'document',
        label: 'Write-up',
        url: null,
        blobFileId: null,
        capturedAt: new Date(),
        checkedAt: new Date(),
        checkMethod: 'Reference call',
      },
      items: [
        {
          excerpt: 'Synthetic work sample',
          excerptSpan: null,
          provenance: 'corroborated',
          strength: 'strong',
          limit: 'Synthetic.',
          competencies: [{ jobId, competencyId: rubric.competencies[0]?.id ?? '', level: 4 }],
        },
      ],
      synthetic: true,
    });
    await assessment.assessCandidate(ctx, {
      candidateId: personId,
      jobId,
      rubric: { versionId: rubric.id, competencies: rubric.competencies },
      evidence: await evidence.listEvidenceForCandidate(ctx, personId, jobId),
    });
  });
  const { packId } = await inside((ctx) =>
    decisions.createPack(ctx, {
      reason: 'Shortlist for the decision',
      jobId,
      name: 'Shortlist',
      members: [{ candidateId: personId }],
    }),
  );
  const [link] = (
    await inside((ctx) =>
      decisions.sharePack(ctx, {
        packId,
        reason: 'Client review',
        recipients: [
          {
            name: 'Huda Client',
            email: 'huda@example.com',
            view: {
              workspace: 'Gulf Talent Partners',
              name: 'Shortlist',
              job: 'Engineer',
              preparedAt: new Date().toISOString(),
              counts: { asOf: new Date().toISOString() },
              decided: null,
              members: [{ candidateId: personId, name: 'Sara Al Qahtani' }],
            },
          },
        ],
      }),
    )
  ).links;
  if (!link) throw new Error('No link was made');
  return { jobId, packId, personId, shareId: link.shareId, token: link.token, apply };
}

const openPlan = async (userId: string) => {
  const { inActiveWorkspace } = await load('server/workspace.ts');
  const { loadPlanUsage } = await load('features/plan-usage/services/loadPlanUsage.ts');
  as(userId);
  return (await inActiveWorkspace(loadPlanUsage)).value;
};
const planGate = async () =>
  (await load('app/(recruiter)/app/settings/(plan)/plan/layout.tsx')).default({ children: 'the page' });

// AIV-P5-080: Gulf is on "Small" (3 members, 1 live job), Sample on "Everything" (50 and 20).
describe('Plan and usage is the owner’s alone, and only of their own workspace', () => {
  const month = sql`to_char(now() at time zone 'Asia/Dubai', 'YYYY-MM')`;
  type Row = { id: string; used: number | null; limit: number | null; state: string };
  const figures = (view: { rows: Row[] }) => view.rows.map((r) => [r.id, r.used, r.limit, r.state]);

  beforeAll(async () => {
    await admin.execute(sql`insert into billing.usage_meter
      (workspace_id, feature_key, month, used, overage_units, overage_amount_minor, updated_at) values
      (${ws.gulf}, 'evidence.checks', ${month}, 480, 0, 0, now()),
      (${ws.sample}, 'evidence.checks', ${month}, 7, 0, 0, now())`);
  });
  afterAll(() => admin.execute(sql`delete from billing.usage_meter`));

  // SAFETY: mutation check: removed the workspace filter from the meter's `find` and row-level security from its table ->
  // this test failed (Sample's owner did not read their own 7)
  it('each owner reads their own plan, and the counts the limits enforce', async () => {
    const gulf = await openPlan(ids.alex);
    expect(gulf).toMatchObject({ name: 'Small', subscribed: true, workspaceId: ws.gulf });
    expect(figures(gulf)).toEqual([
      ['members', 3, 3, 'up'],
      ['jobs', 1, 1, 'up'],
      ['checks', 480, 500, 'near'],
      ['cvs', null, null, 'unavailable'],
    ]);
    // Everything the page is given: no price of the plan is in it.
    expect(JSON.stringify(gulf)).not.toMatch(/AED|amountMinor|price/i);
    const sample = await openPlan(ids.sana);
    expect(sample).toMatchObject({ name: 'Everything', workspaceId: ws.sample });
    expect(figures(sample)).toContainEqual(['checks', 7, 500, 'within']);
  });

  // SAFETY: mutation check: disabled row-level security on usage_meter -> this test failed (both workspaces' rows)
  it('with no workspace filter, row-level security still hides another workspace’s usage', async () => {
    expect(
      await withWorkspace(app, ws.gulf, (tx) => tx.execute(sql`select workspace_id, used from billing.usage_meter`)),
    ).toEqual([{ workspace_id: ws.gulf, used: 480 }]);
  });

  // SAFETY: mutation check: removed the authorize call from loadPlanUsage -> this test failed (Zaid read the plan)
  // SAFETY: mutation check: gave the layout no gate -> this test failed (the page was rendered)
  it('an admin, a recruiter and an interviewer get 403 from the page and from its layout', async () => {
    for (const userId of [ids.zaid, ids.lina, YARA]) {
      await expect(openPlan(userId)).rejects.toThrow('NEXT_403');
      await expect(planGate()).rejects.toThrow('NEXT_403');
    }
    await admin.execute(sql`update workspaces.member set role = 'hiring_owner'
      where workspace_id = ${ws.gulf} and user_id = ${ids.lina}`);
    await expect(openPlan(ids.lina)).rejects.toThrow('NEXT_403');
    await admin.execute(sql`update workspaces.member set role = 'interviewer'
      where workspace_id = ${ws.gulf} and user_id = ${ids.lina}`);
    as(ids.alex);
    expect(await planGate()).toBe('the page');
  });
});

describe('refusals write nothing, and the quota takes nothing away (AIV-P5-043, AIV-P5-045)', () => {
  let gulf: Awaited<ReturnType<typeof packFor>>;
  let sample: Awaited<ReturnType<typeof packFor>>;
  const recipients = [{ name: 'Huda Client', email: 'huda@example.com' }];

  beforeAll(async () => {
    gulf = await packFor(ws.gulf, ids.alex, openJob);
    sample = await packFor(ws.sample, ids.sana, sampleJob);
  });

  // SAFETY: mutation check: removed the featureLock call from shareWithClient, sendShortlist and reissueClientLink, one at a time -> this test failed each time
  it('share, send and a new client link answer the lock', async () => {
    const { shareWithClient, reissueClientLink } = await load('features/decision-pack/services/clientShare.ts');
    const { sendShortlist } = await load('features/decision-pack/services/sendShortlist.ts');
    const { answerByChoices } = await load('features/decision-pack/domain/send.ts');
    as(ids.alex);
    const before = await stored();
    const lock = { error: 'feature_not_in_plan', feature: 'packs.client' };
    const { jobId, packId, shareId, personId } = gulf;
    expect(await shareWithClient({ jobId, packId, recipients, reason: 'Client review' })).toEqual(lock);
    expect(
      await sendShortlist({
        jobId,
        candidateIds: [personId],
        recipients,
        answerBy: answerByChoices(new Date(), 'Asia/Dubai')[0],
        remind: false,
        note: '',
        reason: 'Client review',
      }),
    ).toEqual(lock);
    expect(await reissueClientLink({ jobId, packId, shareId, reason: 'Sent to the wrong person' })).toEqual(lock);
    expect(await stored()).toEqual(before);
  });

  // SAFETY: mutation check: removed the feature check from sendClientDecisions -> this test failed
  it('the client’s link shows nothing, is not marked opened and takes no reply', async () => {
    const { loadClientShare } = await load('features/decision-pack/services/loadClientShare.ts');
    const { sendClientDecisions } = await load('features/decision-pack/services/clientDecisions.ts');
    const before = await stored();
    expect(await loadClientShare(gulf.token)).toEqual({ status: 'locked' });
    expect(
      await sendClientDecisions({
        token: gulf.token,
        responses: [{ candidateId: gulf.personId, choice: 'interview' }],
      }),
    ).toEqual({ status: 'gone', error: 'feature_not_in_plan', feature: 'packs.client' });
    expect(await stored()).toEqual(before);
  });

  it('another workspace’s plan has no effect: Sample Logistics shares and its link opens', async () => {
    const { shareWithClient } = await load('features/decision-pack/services/clientShare.ts');
    const { loadClientShare } = await load('features/decision-pack/services/loadClientShare.ts');
    as(ids.sana);
    const { jobId, packId, token } = sample;
    const shared = await shareWithClient({ jobId, packId, recipients, reason: 'Client review' });
    expect(shared).not.toHaveProperty('feature');
    expect(shared).not.toHaveProperty('error');
    expect(await loadClientShare(token)).toMatchObject({ status: 'open' });
  });

  // AIV-P2-207: a job's hiring owner uses no place, so the members limit no longer refuses that invitation.
  it('adding a job answers the lock; inviting its hiring owner does not, at 3 of 3 places', async () => {
    const { addJob } = await load('features/job-new/services/addJob.ts');
    const { inviteToJob } = await load('features/members/services/memberActions.ts');
    as(ids.alex);
    const before = await stored();
    const form = new FormData();
    for (const [key, value] of Object.entries({
      jobType: 'software_engineering',
      title: 'Platform Engineer',
      description: 'Synthetic.',
      requestId: '0190d4a2-0000-7000-8000-00000000000f',
      rubric: JSON.stringify([
        {
          name: 'Services in production',
          evidenceExpected: 'A repository',
          weightPercent: 100,
          levelNeeded: 3,
          type: 'mandatory',
          origin: 'from_description',
        },
      ]),
    }))
      form.set(key, value);
    const values = { title: '', jobType: '', description: '' };
    expect(await addJob({ errors: {}, error: null, saved: false, values }, form)).toMatchObject({
      saved: false,
      error: 'quota_reached',
      feature: 'core.jobs',
    });
    expect(
      await inviteToJob({
        jobId: openJob,
        role: 'hiring_owner',
        name: 'Huda Client',
        email: 'huda@example.com',
        reason: 'Signs off the hire',
      }),
    ).toMatchObject({ ok: true });
    expect(await stored()).toEqual({
      ...before,
      audit: Number(before?.audit) + 1,
      invitations: Number(before?.invitations) + 1,
    });
    await admin.execute(sql`delete from workspaces.invitation where workspace_id = ${ws.gulf}`);
  });

  // SAFETY: mutation check: removed the lock from retryCv -> this test failed
  // SAFETY: mutation check: made holdEvidenceChecks wrap nothing -> this test failed
  // SAFETY: mutation check: held re-runs of counted applications too -> this test failed
  // SAFETY: mutation check: emptied the ranking at the quota in loadRanking -> this test failed
  // SAFETY: mutation check: made the mapping-run read find nothing -> this test failed ("Re-assess" refused)
  it('at the quota only a first check waits; scores, ranks and a person’s decision are untouched', async () => {
    const { loadRanking } = await load('features/ranking/services/loadRanking.ts');
    const { retryCv } = await load('features/evidence-profile/services/retryCv.ts');
    const { recordDecisions } = await load('features/decision-pack/services/recordDecisions.ts');
    const { lockResponse } = await load('server/features.ts');
    as(ids.alex);
    const month = sql`to_char(now() at time zone 'Asia/Dubai', 'YYYY-MM')`;
    const { personId: maya } = await gulf.apply('Maya Haddad', 'maya.haddad@example.com');
    const applicationOf = (workspaceId: string, candidateId: string, jobId: string) =>
      withWorkspace(app, workspaceId, (tx) => readApplicationStageAsSystem(tx, workspaceId, candidateId, jobId));
    const cvState = async (personId: string) =>
      (await loadRanking(openJob)).rows.find((r: { personId: string }) => r.personId === personId)?.cv?.state;
    // Sara was checked before the meter existed: her stored mapping run and no counted item. Maya, who applied just now,
    // has a CV read and no run.
    await admin.execute(sql`insert into evidence.mapping
      (id, workspace_id, candidate_id, job_id, rubric_version_id, prompt_version, model, changes, created_at)
      values (gen_random_uuid(), ${ws.gulf}, ${gulf.personId}, ${openJob}, gen_random_uuid(), 'v0', 'synthetic', '[]', now())`);
    const [cv] = await admin.execute<{ id: string }>(sql`insert into evidence.source
      (id, workspace_id, candidate_id, kind, label, captured_at, synthetic, created_at)
      values (gen_random_uuid(), ${ws.gulf}, ${maya}, 'cv', 'CV', now(), true, now()) returning id`);
    await admin.execute(sql`insert into evidence.cv_parse (workspace_id, source_id, candidate_id, status)
      values (${ws.gulf}, ${cv?.id}, ${maya}, 'parsed')`);
    const standing = async () => ({
      results: await admin.execute(sql`select * from assessment.result order by id`),
      ranking: (await loadRanking(openJob)).rows.map((r: { personId: string; score?: unknown }) => [
        r.personId,
        r.score,
      ]),
    });
    const before = await standing();
    await admin.execute(sql`insert into billing.usage_meter
      (workspace_id, feature_key, month, used, overage_units, overage_amount_minor, updated_at)
      values (${ws.gulf}, 'evidence.checks', ${month}, 500, 0, 0, now())`);

    // SAFETY: a check waiting at the quota says so, and nothing says it is running.
    expect(await cvState(maya)).toBe('notInspected');
    // "Re-assess" on Sara, checked before the meter existed, is not refused.
    expect(await retryCv({ kind: 'reassess', candidateId: gulf.personId, jobId: openJob })).toEqual({ ok: true });

    // The web app: the refusal is a 429 body with the key alone, and only for the check never made.
    const queued = (await stored())?.['requests'];
    const answer = await retryCv({ kind: 'reassess', candidateId: maya, jobId: openJob });
    expect(answer).toEqual({ ok: false, error: 'quota_reached', feature: 'evidence.checks' });
    expect(lockResponse({ error: 'quota_reached', feature: 'evidence.checks' }).status).toBe(429);
    expect((await stored())?.['requests']).toBe(queued);

    // The worker: the same gate and reads main.ts wires.
    const usage = createUsage(app, {
      pilot: false,
      timeZoneOf: async (tx, workspaceId) => (await settingsAsSystem(tx, workspaceId)).timeZone,
    });
    const firstCheck = firstEvidenceCheck({
      applicationOf,
      checkedSince: (workspaceId, candidateId, jobId, since) =>
        withWorkspace(app, workspaceId, (tx) => readCheckedSinceAsSystem(tx, workspaceId, candidateId, jobId, since)),
      counted: (workspaceId, id) => usage.counted(workspaceId, 'evidence.checks', id),
    });
    const deliver = async (payload: MappingRequest, pilot = false) => {
      const ran = vi.fn(async () => {});
      const later = vi.fn(async () => '1');
      const gate = createFeatureGate({
        entitlements: createEntitlements(app, { pilot }),
        used: { 'evidence.checks': (id) => usage.usedThisMonth(id, 'evidence.checks') },
        later,
        now: () => new Date(),
      });
      const real = { event: EvidenceMappingRequestedV1, inbox: {}, consumer: 'evidence.mapping', run: ran };
      const [held] = holdEvidenceChecks(gate, [real as unknown as Handler<unknown>], {
        uses: (workspaceId, p) => firstCheck(workspaceId, p as MappingRequest),
      });
      const envelope = newEnvelope(EvidenceMappingRequestedV1, {
        workspaceId: ws.gulf,
        payload,
        occurredAt: new Date(),
      });
      await held?.run?.({} as never, payload, envelope);
      return { ran: ran.mock.calls.length, held: later.mock.calls.length };
    };
    expect(await deliver({ candidateId: maya, jobId: openJob })).toEqual({ ran: 0, held: 1 });
    expect(await deliver({ candidateId: gulf.personId, jobId: openJob })).toEqual({ ran: 1, held: 0 });
    expect(await deliver({ candidateId: maya, jobId: openJob, match: true })).toEqual({ ran: 1, held: 0 });
    expect(await deliver({ candidateId: maya, jobId: openJob }, true)).toEqual({ ran: 1, held: 0 });

    const after = await standing();
    expect(after).toEqual(before);
    expect(after.ranking.map(([id]: unknown[]) => id)).toContain(maya);
    expect(
      await recordDecisions({
        packId: gulf.packId,
        decisions: [{ candidateId: gulf.personId, decision: 'advance', reason: 'Strong repository work.' }],
      }),
    ).toMatchObject({ ok: true });
  });
});

const inbound = async () =>
  (
    await admin.execute(sql`select
      (select count(*) from intake.channel_arrivals)::int as arrivals,
      (select count(*) from audit.entry)::int as audit`)
  )[0];
const apiKeyFor = (workspaceId: string, userId: string) =>
  createWorkspaces(app, createAudit(app)).withWorkspace({ userId }, workspaceId, (ctx) =>
    createApiKeys(app).create(workspaceId, userId, 'Careers site', ctx),
  );
const sendCv = async (key: string, jobId: string) => {
  const { POST } = await load('app/api/v1/jobs/[jobId]/applications/route.ts');
  const form = new FormData();
  form.append('file', new File(['%PDF-1.7 synthetic'], 'cv.pdf', { type: 'application/pdf' }));
  const request = new Request(`https://app.credalent.example/api/v1/jobs/${jobId}/applications`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'idempotency-key': 'a1' },
    body: form,
  });
  const response: Response = await POST(request, { params: Promise.resolve({ jobId }) });
  return { status: response.status, body: await response.json() };
};

describe('the inbound API follows `api.access` (AIV-P5-043)', () => {
  // SAFETY: mutation check: removed the api.access check from apiKeyEndpoint -> this test failed
  // SAFETY: mutation check: asked the api.access gate after the handler -> this test failed (an arrival was stored)
  it('a valid key of a plan without it is refused with the key only, and nothing is stored', async () => {
    const { key } = await apiKeyFor(ws.gulf, ids.alex);
    // Everything a call past the gate needs to store the CV: the job's channel on, and storage.
    const { getIntake } = await load('server/intake.ts');
    await createWorkspaces(app, createAudit(app)).withWorkspace({ userId: ids.alex }, ws.gulf, (ctx) =>
      getIntake().setChannel(ctx, {
        jobId: openJob,
        channel: 'api',
        enabled: true,
        rightToProcessConfirmed: true,
        wordingKey: 'channels.rightToProcess.v1',
      }),
    );
    // Storage that keeps the file's row, scan pending, so intake takes the CV.
    const storeUpload = async (ctx: { workspaceId: string; userId: string }) => {
      const id = uuidv7();
      await admin.execute(sql`insert into files.file
        (id, workspace_id, purpose, content_type, size_bytes, status, blob_path, uploaded_by, created_at)
        values (${id}, ${ctx.workspaceId}, 'cv', 'application/pdf', 1, 'pending', ${id}, ${ids.alex}, now())`);
      return id;
    };
    storage.files = { files: { storeUpload, discardUploads: async () => {} } };
    try {
      const before = await inbound();
      expect(await sendCv(key, openJob)).toEqual({
        status: 403,
        body: { error: 'feature_not_in_plan', feature: 'api.access' },
      });
      expect(await inbound()).toEqual(before);
      // The key is checked first: a wrong one learns nothing about the plan.
      expect((await sendCv('not-a-key', openJob)).status).toBe(401);
    } finally {
      storage.files = null;
    }
  });

  // SAFETY: mutation check: removed the lock return from turnOnApiChannel -> this test failed
  it('the job’s API switch cannot be turned on without it, and can always be turned off', async () => {
    const { turnOnApiChannel, turnOffApiChannel } = await load('features/channels/services/channels.ts');
    as(ids.alex);
    const before = await audited();
    expect(await turnOnApiChannel({ jobId: openJob, rightToProcessConfirmed: true })).toEqual({
      error: 'feature_not_in_plan',
      feature: 'api.access',
    });
    expect(await audited()).toBe(before);
    // The call before turned it on through the module.
    await turnOffApiChannel({ jobId: openJob });
    expect(await audited()).toBe((before ?? 0) + 1);
  });

  it('a plan with it is not refused, and revoking a key stays allowed without it', async () => {
    const { key } = await apiKeyFor(ws.sample, ids.sana);
    // No file storage here, so the call ends just past the gate.
    expect(await sendCv(key, sampleJob)).toEqual({ status: 503, body: { error: 'unavailable' } });
    const { revokeApiKey } = await load('features/settings/services/apiKeys.ts');
    const { id } = await apiKeyFor(ws.gulf, ids.alex);
    as(ids.alex);
    await revokeApiKey({ keyId: id });
    expect(
      await rows(sql`select count(*)::int as n from identity.api_key where id = ${id} and revoked_at is not null`),
    ).toBe(1);
  });
});
