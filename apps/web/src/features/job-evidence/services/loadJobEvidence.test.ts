import { ForbiddenError } from '@credalent/workspaces';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadJobEvidence } from './loadJobEvidence.ts';

// AIV-P1-105: the Evidence page's read, with the workspace context, jobs, intake, assessment and evidence faked; the
// read model runs on PostgreSQL in tests/integration/src/job-evidence.test.ts and the page in
// components/EvidenceMatrix.test.tsx. Synthetic cast and ids only.
const JOB = '0190d4a2-0000-7000-9000-000000001051';
const VERSION = '0190d4a2-0000-7000-9000-000000000002';
const ctx = { userId: 'u1', workspaceId: '0190d4a2-0000-7000-8000-000000000001', role: 'recruiter', tx: {} };
const fake = vi.hoisted(() => ({
  job: vi.fn(),
  matrix: vi.fn(),
  ranking: vi.fn(),
  rubric: vi.fn(),
  list: vi.fn(),
  requests: vi.fn(),
  cvs: vi.fn(),
  skills: vi.fn(async () => [] as unknown[]),
}));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }),
}));
vi.mock('@/server/jobs', () => ({
  getJobs: () => ({ getJob: fake.job }),
  getApprovedRubricReads: () => ({ approvedRubric: fake.rubric }),
}));
vi.mock('@/server/assessment', () => ({
  getAssessment: () => ({ evidenceByCompetency: fake.matrix, listRanking: fake.ranking, listSkillScores: fake.skills }),
}));
vi.mock('@/server/evidence', () => ({
  getEvidence: () => ({
    listOpenRequests: fake.requests,
    listCvStatuses: fake.cvs,
  }),
}));
vi.mock('@/server/intake', () => ({ getIntake: () => ({ listApplicationsForJob: fake.list }) }));

const ready = () => {
  fake.job.mockResolvedValue({ id: JOB, title: 'Senior AI Engineer' });
  // AIV-P1-278: Sara has backed work, but a mandatory competency is still below its need.
  fake.ranking.mockResolvedValue({
    status: 'ranked',
    rubricVersionId: VERSION,
    rows: [{ candidateId: 'sara', backedScore: 40, missingCritical: ['arabic'] }],
  });
  fake.matrix.mockResolvedValue({
    status: 'ranked',
    rubricVersionId: VERSION,
    rows: [
      {
        candidateId: 'sara',
        rank: 1,
        cells: [
          { competencyId: 'arabic', strength: 'claim' },
          { competencyId: 'llm', strength: 'strong' },
        ],
      },
    ],
  });
  fake.rubric.mockResolvedValue({
    id: VERSION,
    competencies: [
      { id: 'arabic', name: 'Arabic and bilingual NLP', weightPercent: 10, levelNeeded: 2 },
      { id: 'llm', name: 'LLM systems in production', weightPercent: 25, levelNeeded: 4 },
    ],
  });
  fake.list.mockResolvedValue([{ personId: 'sara', displayName: 'Sara Al Qahtani' }]);
  fake.requests.mockResolvedValue([
    {
      id: 'q1',
      candidateId: 'sara',
      status: 'sent',
      sentAt: new Date('2026-11-18T06:00:00.000Z'),
      state: 'sentByEmail',
    },
  ]);
  fake.cvs.mockResolvedValue([]);
};

const cv = (status: string) => ({ sourceId: 's', fileId: null, status });

afterEach(() => {
  vi.resetAllMocks();
  ctx.role = 'recruiter';
});

describe('loadJobEvidence', () => {
  it("gives a recruiter the rows in ranking order, the rubric's columns heaviest first, and the request lines", async () => {
    ready();
    expect(await loadJobEvidence(JOB)).toEqual({
      status: 'ready',
      jobId: JOB,
      jobTitle: 'Senior AI Engineer',
      requests: true,
      gaps: 'ask',
      read: { count: 1, total: 1, unread: 0, all: 'yes' },
      columns: [
        { competencyId: 'llm', name: 'LLM systems in production', needed: 4, weightPercent: 25 },
        { competencyId: 'arabic', name: 'Arabic and bilingual NLP', needed: 2, weightPercent: 10 },
      ],
      rows: [
        {
          personId: 'sara',
          name: 'Sara Al Qahtani',
          cells: { arabic: 'claim', llm: 'strong' },
          nothingBacked: false,
          needsMet: false,
          request: { status: 'sent', sentAt: '2026-11-18T06:00:00.000Z', state: 'sentByEmail' },
        },
      ],
    });
  });

  it('carries the request status chip the evidence module derived: Not delivered, Expired (AIV-P2-163)', async () => {
    ready();
    for (const state of ['notDelivered', 'expired'] as const) {
      fake.requests.mockResolvedValue([{ id: 'q1', candidateId: 'sara', status: 'sent', sentAt: null, state }]);
      const data = await loadJobEvidence(JOB);
      expect(data !== null && data !== 'notFound' && data.status === 'ready' && data.rows[0]?.request).toEqual({
        status: 'sent',
        sentAt: null,
        state,
      });
    }
  });

  // AIV-P1-468: the job never says every CV was read when one gave nothing to read.
  it('Scenario: The job does not claim every CV was read: 3 of 4 read, 1 could not be read', async () => {
    ready();
    const people = ['sara', 'omar', 'arjun', 'hala'];
    fake.list.mockResolvedValue(people.map((personId) => ({ personId, displayName: personId, cvReceived: true })));
    fake.ranking.mockResolvedValue({
      status: 'ranked',
      rubricVersionId: VERSION,
      rows: ['sara', 'omar', 'arjun'].map((candidateId) => ({ candidateId, backedScore: 0, missingCritical: [] })),
    });
    fake.cvs.mockResolvedValue(
      people.map((candidateId) => ({
        candidateId,
        cv: cv(candidateId === 'hala' ? 'unreadable' : 'parsed'),
        mappingFailed: null,
        nothingFound: false,
      })),
    );
    expect(await loadJobEvidence(JOB)).toMatchObject({ read: { count: 3, total: 4, unread: 1, all: 'no' } });
  });

  it("leaves the request column out when evidence refuses the member's request read, and shows no columns from another rubric version", async () => {
    ready();
    ctx.role = 'hiring_owner';
    fake.requests.mockRejectedValue(new ForbiddenError());
    fake.rubric.mockResolvedValue({ id: 'another-version', competencies: [] });
    const data = await loadJobEvidence(JOB);
    expect(data).toMatchObject({ requests: false, columns: [] });
    expect(data !== null && data !== 'notFound' && data.status === 'ready' && data.rows[0]).not.toHaveProperty(
      'request',
    );
  });

  // AIV-P1-278: with no mandatory competency `missingCritical` is empty for anyone; nothing backed is never "Not needed".
  // SAFETY: mutation check: dropped the backedScore > 0 test from needsMet -> this test failed (needsMet true).
  it('reads nothing backed as needs unmet, even on a rubric with no mandatory competency', async () => {
    ready();
    fake.ranking.mockResolvedValue({
      status: 'ranked',
      rubricVersionId: VERSION,
      rows: [{ candidateId: 'sara', backedScore: 0, missingCritical: [] }],
    });
    const page = await loadJobEvidence(JOB);
    expect(page !== null && page !== 'notFound' && page.status === 'ready' && page.rows[0]).toMatchObject({
      nothingBacked: true,
      needsMet: false,
    });
  });

  it('finds someone to ask through a mandatory skill alone, and nobody when everything is met (AIV-P2-119)', async () => {
    ready();
    fake.ranking.mockResolvedValue({
      status: 'ranked',
      rubricVersionId: VERSION,
      rows: [{ candidateId: 'sara', backedScore: 80, missingCritical: [] }],
    });
    expect(await loadJobEvidence(JOB)).toMatchObject({ gaps: 'met' });
    // A disputed skill at the needed level is still a gap, as the preview lists it.
    fake.skills.mockResolvedValueOnce([
      { candidateId: 'sara', rows: [{ mandatory: true, level: 4, required: 4, contradicted: true }] },
    ]);
    expect(await loadJobEvidence(JOB)).toMatchObject({ gaps: 'ask' });
  });

  it('never says everyone meets the bar when nobody is assessed', async () => {
    ready();
    fake.ranking.mockResolvedValue({ status: 'ranked', rubricVersionId: VERSION, rows: [] });
    expect(await loadJobEvidence(JOB)).toMatchObject({ gaps: 'unassessed' });
  });

  it('does not swallow any other failure of the request read', async () => {
    ready();
    fake.requests.mockRejectedValue(new Error('database down'));
    await expect(loadJobEvidence(JOB)).rejects.toThrow('database down');
  });

  it('is awaiting the scoring guide before a version is approved, and reads nothing more', async () => {
    fake.job.mockResolvedValue({ id: JOB });
    fake.matrix.mockResolvedValue({ status: 'awaiting_rubric' });
    expect(await loadJobEvidence(JOB)).toEqual({ status: 'awaitingRubric', jobId: JOB });
    expect(fake.list).not.toHaveBeenCalled();
  });

  it("is not found for a malformed id or a job the recruiter's workspace does not have", async () => {
    expect(await loadJobEvidence('not-a-job')).toBe('notFound');
    fake.job.mockResolvedValue(null);
    expect(await loadJobEvidence(JOB)).toBe('notFound');
    expect(fake.matrix).not.toHaveBeenCalled();
  });

  it("passes assessment's refusal of an interviewer on to the 403 page", async () => {
    ctx.role = 'interviewer';
    fake.job.mockResolvedValue({ id: JOB });
    fake.matrix.mockRejectedValue(new ForbiddenError());
    await expect(loadJobEvidence(JOB)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
