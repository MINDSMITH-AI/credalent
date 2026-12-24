import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route.ts';

// AIV-P2-133: the route and its service over replaced modules: what is asked for, in which order, and what is answered.
// The entries on PostgreSQL are tests/integration/src/audit.test.ts and audit-trail-pilot.test.ts; the real session,
// refusals and download are tests/e2e/src/j4-desk-insight.spec.ts.
const JOB = '0190d4a2-0000-7000-8000-0000000000ab';
const ctx = { userId: 'ayesha', workspaceId: 'w1', tx: {} };
// What the service did, in order.
const { calls, called } = vi.hoisted(() => {
  const order: string[] = [];
  return {
    calls: order,
    called:
      <T>(name: string, value: T) =>
      async () => {
        order.push(name);
        return value;
      },
  };
});
const entries = [
  {
    id: 'e1',
    occurredAt: new Date('2026-11-18T09:30:00.000Z'),
    actor: { type: 'user', id: 'ayesha' },
    action: 'application.stage_changed',
    subject: { type: 'application', id: 'a1' },
    note: 'Decision recorded in Round 2 shortlist',
    before: { stage: 'interview' },
    after: { stage: 'round2_shortlist', jobId: JOB },
  },
];
const getJob = vi.fn();
const authorize = vi.fn();
const listForJob = vi.fn();
const record = vi.fn();
const info = vi.fn();
let member = true;
let displayName = 'Ayesha Perera';

// The plan has every feature here; the guards have their own tests (server/features.test.ts).
vi.mock('@/server/features', () => ({
  featureLock: async () => null,
  featureState: async () => ({ lock: null }),
  linkedWorkspaceHas: async () => true,
}));
vi.mock('@credalent/observability', () => ({ log: { info: (...args: unknown[]) => info(...args) } }));
vi.mock('@credalent/audit/composition', () => ({ createAudit: () => ({ listForJob, record }) }));
vi.mock('@credalent/candidates/composition', () => ({
  displayNamesInWorkspace: called('names', [
    { id: 'arjun', displayName: 'Arjun Menon', emails: ['arjun.menon@example.com'] },
  ]),
}));
vi.mock('@credalent/intake/composition', () => ({
  applicationPeople: called('applications', [{ applicationId: 'a1', personId: 'arjun' }]),
}));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob }) }));
// The job as the system reads it, whatever the caller's job scope (AIV-P5-082): null for a job the workspace does not have.
const readJobAsSystem = vi.fn();
vi.mock('@credalent/jobs/composition', () => ({
  readJobAsSystem: (...args: unknown[]) => readJobAsSystem(...args),
}));
vi.mock('@/server/assessment', () => ({
  getAssessment: () => ({ resultIdsForJob: called('results', ['r1']) }),
}));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({
    getUser: async () => called('member', { displayName, email: 'ayesha.perera@example.com' })(),
  }),
}));
vi.mock('@/server/workspace', async () => {
  const { forbidden } = await import('next/navigation');
  return {
    getWorkspaces: () => ({ authorize }),
    workspaceTimeZone: async () => 'Asia/Dubai',
    // As server/workspace.ts: a refusal inside the work becomes the 403.
    inActiveWorkspace: async (fn: (c: typeof ctx) => unknown) => {
      if (!member) return null;
      try {
        return { value: await fn(ctx) };
      } catch (error) {
        if (error instanceof ForbiddenError) forbidden();
        throw error;
      }
    },
  };
});
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw Object.assign(new Error('403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));

const get = (jobId = JOB) =>
  GET(new Request(`https://credalent.example/app/jobs/${jobId}/audit/export`), { params: Promise.resolve({ jobId }) });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-06T10:15:00.000Z') });
  member = true;
  displayName = 'Ayesha Perera';
  calls.length = 0;
  for (const mock of [getJob, readJobAsSystem, authorize, listForJob, record, info]) mock.mockReset();
  readJobAsSystem.mockResolvedValue(null);
  getJob.mockResolvedValue({ id: JOB, clientId: 'client-1' });
  listForJob.mockImplementation(called('entries', entries));
  record.mockImplementation(called('record', undefined));
  return () => vi.useRealTimers();
});

describe('GET /app/jobs/[jobId]/audit/export', () => {
  it('answers a CSV download that is never stored, named by the job id and the day, with no contact details', async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toEqual({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="audit-${JOB}-2026-12-06.csv"`,
      'cache-control': 'no-store',
    });
    const body = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await response.arrayBuffer());
    expect(body.startsWith('﻿"Time (UTC)"')).toBe(true);
    expect(body).toContain('"Ayesha Perera","user","","Arjun Menon","Decision recorded in Round 2 shortlist"');
    expect(body).not.toContain('@');
  });

  // SAFETY: mutation check: dropped the "@" check on the display name -> this test failed (the email in Made by)
  it('a member whose sign-in name is an email address reads as a member with no name', async () => {
    displayName = 'ayesha.perera@example.com';
    const body = await (await get()).text();
    expect(body).toContain('"Member with no name (ayesha)","user","","Arjun Menon"');
    expect(body).toContain(' (Gulf time) by Member with no name (ayesha).');
    expect(body).not.toContain('@');
  });

  // SAFETY: mutation check: moved audit.record before the name reads -> this test failed (record not last)
  it('audits the export last, with the job and the row count', async () => {
    await get();
    expect(calls.at(-1)).toBe('record');
    expect(record).toHaveBeenCalledExactlyOnceWith(
      { tx: ctx.tx, workspaceId: 'w1', actor: { type: 'user', id: 'ayesha' } },
      { action: 'audit_trail.exported', subject: { type: 'job', id: JOB }, after: { rows: 1 } },
    );
  });

  it('logs the job id and the row count only', async () => {
    await get();
    expect(info.mock.calls).toEqual([
      [{ area: 'audit', jobId: JOB, 'credalent.audit.exported': 1 }, 'audit trail exported'],
    ]);
  });

  // SAFETY: mutation check: removed the authorize call from exportAuditTrail -> this test failed (a file was returned)
  it('a refused member is sent to the 403 page: nothing is read and no export is audited', async () => {
    authorize.mockRejectedValue(new ForbiddenError());
    await expect(get()).rejects.toThrow('NEXT_REDIRECT;/no-access');
    expect(authorize).toHaveBeenCalledWith(ctx, 'audit.export', { jobId: JOB, clientId: 'client-1' });
    expect(calls).toEqual([]);
  });

  it('a member with no workspace is sent to the 403 page', async () => {
    member = false;
    await expect(get()).rejects.toThrow('NEXT_REDIRECT;/no-access');
  });

  it("another workspace's job and a malformed id are not found, and no export is audited", async () => {
    getJob.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
    expect((await get('not-an-id')).status).toBe(404);
    expect(calls).toEqual([]);
    // Not found before the role is asked: a job-scoped role is not refused where a recruiter is told 404.
    expect(authorize).not.toHaveBeenCalled();
  });

  // AIV-P5-082: `getJob` is also null for a job of this workspace a job-scoped role is not granted.
  // SAFETY: mutation check: removed the readJobAsSystem fallback from exportAuditTrail -> this test failed (404, no refusal)
  it("the workspace's own job that the member's job scope does not reach is refused, not told 404", async () => {
    getJob.mockResolvedValue(null);
    readJobAsSystem.mockResolvedValue({ clientId: 'client-1' });
    authorize.mockRejectedValue(new ForbiddenError());
    await expect(get()).rejects.toThrow('NEXT_REDIRECT;/no-access');
    expect(authorize).toHaveBeenCalledWith(ctx, 'audit.export', { jobId: JOB, clientId: 'client-1' });
    expect(calls).toEqual([]);
  });

  // SAFETY: mutation check: read with the address's id instead of the stored one -> this test failed
  it('reads the trail by the stored job id, however the address spells it', async () => {
    await get(JOB.toUpperCase());
    expect(listForJob).toHaveBeenCalledWith('w1', { jobId: JOB, resultIds: ['r1'] }, ctx);
  });
});
