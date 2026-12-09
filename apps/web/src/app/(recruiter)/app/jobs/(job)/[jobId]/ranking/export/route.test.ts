import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route.ts';

// AIV-P1-209: the route and its service over replaced modules: what is asked for, in which order, and what is answered.
// The role and job scope on PostgreSQL are tests/integration/src/audit-trail-pilot.test.ts; the real session and
// download are tests/e2e/src/ranking-export.spec.ts.
const JOB = '0190d4a2-0000-7000-8000-0000000000ab';
const ctx = { userId: 'ayesha', workspaceId: 'w1', tx: {} };
// What the service did, in order.
const calls: string[] = [];
const called =
  <T>(name: string, value: T) =>
  async () => {
    calls.push(name);
    return value;
  };
const at = new Date('2026-11-18T09:30:00.000Z');
const applicant = (n: number, displayName: string, stage = 'new') => ({
  applicationId: `a${n}`,
  personId: `p${n}`,
  displayName,
  stage,
  receivedAt: at,
  source: 'email',
});
const ranked = {
  candidateId: 'p1',
  rank: 1,
  backedScore: 62,
  upperBound: 78,
  verifiedScore: null,
  skills: [],
  meetsNeed: 4,
  competencyCount: 6,
  confidence: 'High',
  missingCritical: ['c5', 'c6'],
  gaps: [],
  cited: null,
  band: null,
  assessedAt: at,
};
const getJob = vi.fn();
const authorize = vi.fn();
const record = vi.fn();
const info = vi.fn();
let member = true;

vi.mock('@credalent/observability', () => ({ log: { info: (...args: unknown[]) => info(...args) } }));
vi.mock('@credalent/audit/composition', () => ({ createAudit: () => ({ record }) }));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({
    getJob,
    listRubricVersions: called('guide', [{ id: 'v2', version: 2 }]),
  }),
}));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    // Intake lists newest first: Omar has no score yet.
    listApplicationsForJob: called('applicants', [
      applicant(2, 'Omar Al Suwaidi'),
      applicant(1, 'Sara Al Qahtani', 'interview'),
    ]),
  }),
}));
vi.mock('@/server/assessment', () => ({
  getAssessment: () => ({
    listRanking: called('ranking', { status: 'ranked', rubricVersionId: 'v2', rows: [ranked] }),
  }),
}));
vi.mock('@/server/workspace', async () => {
  const { forbidden } = await import('next/navigation');
  return {
    getWorkspaces: () => ({ authorize }),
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
  GET(new Request(`https://credalent.example/app/jobs/${jobId}/ranking/export`), {
    params: Promise.resolve({ jobId }),
  });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-06T10:15:00.000Z') });
  member = true;
  calls.length = 0;
  for (const mock of [getJob, authorize, record, info]) mock.mockReset();
  getJob.mockResolvedValue({ id: JOB, clientId: 'client-1' });
  record.mockImplementation(called('record', undefined));
  return () => vi.useRealTimers();
});

describe('GET /app/jobs/[jobId]/ranking/export', () => {
  it('answers a CSV download that is never stored, named by the job id and the day, in ranking order', async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toEqual({
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="ranking-${JOB}-2026-12-06.csv"`,
      'cache-control': 'no-store',
    });
    const body = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await response.arrayBuffer());
    expect(body.startsWith('﻿"Rank","Candidate"')).toBe(true);
    const rows = body.split('\r\n').slice(2, -1);
    expect(rows).toEqual([
      '"1","Sara Al Qahtani","62","78","4 of 6","2","Chosen for interview","2","2026-12-06T10:15:00.000Z"',
      '"Not yet available","Omar Al Suwaidi","Not yet available","Not yet available","Not yet available","Not yet available","New","2","2026-12-06T10:15:00.000Z"',
    ]);
  });

  // SAFETY: mutation check: moved audit.record before the ranking read -> this test failed (record not last)
  it('audits the export last, with the job and the row count only', async () => {
    await get();
    expect(calls.at(-1)).toBe('record');
    expect(record).toHaveBeenCalledExactlyOnceWith(
      { tx: ctx.tx, workspaceId: 'w1', actor: { type: 'user', id: 'ayesha' } },
      { action: 'ranking.exported', subject: { type: 'job', id: JOB }, after: { rows: 2 } },
    );
  });

  it('logs the job id and the row count only', async () => {
    await get();
    expect(info.mock.calls).toEqual([
      [{ area: 'ranking', jobId: JOB, 'credalent.ranking.exported': 2 }, 'ranking exported'],
    ]);
  });

  // SAFETY: mutation check: removed the authorize call from exportRanking -> this test failed (a file was returned)
  it('a refused member is sent to the 403 page: nothing is read and no export is audited', async () => {
    authorize.mockRejectedValue(new ForbiddenError());
    await expect(get()).rejects.toThrow('NEXT_REDIRECT;/no-access');
    expect(authorize).toHaveBeenCalledWith(ctx, 'ranking.export', { jobId: JOB, clientId: 'client-1' });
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
  });
});
