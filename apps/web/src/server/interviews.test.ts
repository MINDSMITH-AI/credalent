import type { WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';

// AIV-P2-006: the questions a submitted scorecard is judged on, read as the scorecard page reads them. The interviews
// composition is faked to capture what this composition root hands it; the assessment's reads are faked.
const fake = vi.hoisted(() => ({
  create: vi.fn(),
  latest: vi.fn(),
  questions: vi.fn(),
  guide: vi.fn(),
  evidence: vi.fn(async () => []),
  cancel: vi.fn(),
  code: vi.fn(async (): Promise<object[]> => []),
  outbound: true,
}));
vi.mock('@credalent/interviews/composition', () => ({
  createInterviews: fake.create,
  interviewAuditPorts: () => ({}),
}));
vi.mock('@credalent/intake/composition', () => ({ applicationStages: vi.fn(), findApplication: vi.fn() }));
vi.mock('./assessment', () => ({
  getAssessment: () => ({ getLatestAssessment: fake.latest, getSuggestedQuestions: fake.questions }),
}));
vi.mock('./evidence', () => ({
  getEvidence: () => ({ listEvidenceForCandidate: fake.evidence, listCreditedCode: fake.code }),
}));
vi.mock('./jobs', () => ({ getApprovedRubricReads: () => ({ approvedRubric: vi.fn() }), getJobs: vi.fn() }));
vi.mock('./workspace', () => ({ getWorkspaces: vi.fn() }));
vi.mock('./notifications', () => ({
  getNotifications: () => (fake.outbound ? { notifications: { cancelQueued: fake.cancel } } : null),
}));

const { getInterviews } = await import('./interviews');

const RETRIEVAL = '0190d4a2-0000-7000-9000-000000000040';
const ctx = { workspaceId: 'w1', userId: 'u1', role: 'interviewer', tx: {} } as unknown as WorkspaceContext;
const stored = {
  status: 'suggested',
  gaps: [
    {
      competencyId: RETRIEVAL,
      questions: [{ text: 'How was the 71% measured?', citations: [{ itemId: null, quote: 'Eval sets' }] }],
    },
  ],
};

describe('suggestedQuestions and cancelReminder, ports of the scorecard submit', () => {
  fake.create.mockReturnValue({ getGuide: fake.guide });
  getInterviews();
  const suggestedQuestions = fake.create.mock.calls[0]?.[5]?.suggestedQuestions as (
    ...args: [WorkspaceContext, string, string, string, string]
  ) => Promise<Map<string, string[]>>;
  const cancelReminder = fake.create.mock.calls[0]?.[5]?.cancelReminder as (
    ...args: [WorkspaceContext, string]
  ) => Promise<void>;
  const ownCode = fake.create.mock.calls[0]?.[5]?.ownCode as (
    ...args: [WorkspaceContext, string, string]
  ) => Promise<{ question: string }[]>;
  fake.questions.mockResolvedValue(stored);
  fake.guide.mockResolvedValue(null);

  it('gives the stored questions when the latest assessment is on the interview’s rubric version', async () => {
    fake.latest.mockResolvedValue({ rubricVersionId: 'v2' });
    expect(await suggestedQuestions(ctx, 'p1', 'j1', 'v2', 'i1')).toEqual(
      new Map([[RETRIEVAL, ['How was the 71% measured?']]]),
    );
  });

  // SAFETY: mutation check: passed `true` for the version gate here -> this test failed (the questions came back).
  it('gives none when the latest assessment is on another rubric version, as the page shows none', async () => {
    fake.latest.mockResolvedValue({ rubricVersionId: 'v1' });
    expect(await suggestedQuestions(ctx, 'p1', 'j1', 'v2', 'i1')).toEqual(new Map());
  });

  // AIV-P2-003: once the interview has a ready guide, its questions are the ones shown and judged.
  it("gives the interview guide's questions when the interview has a ready guide", async () => {
    fake.latest.mockResolvedValue({ rubricVersionId: 'v2' });
    fake.guide.mockResolvedValueOnce({
      status: 'ready',
      createdAt: new Date(),
      gaps: [
        {
          competencyId: RETRIEVAL,
          questions: [{ text: 'Which grading rules did you use?', citations: [{ itemId: null, quote: 'Eval sets' }] }],
        },
      ],
    });
    expect(await suggestedQuestions(ctx, 'p1', 'j1', 'v2', 'i1')).toEqual(
      new Map([[RETRIEVAL, ['Which grading rules did you use?']]]),
    );
    expect(fake.guide).toHaveBeenLastCalledWith(ctx, 'i1');
  });

  // AIV-P1-191: the page drops a question left with no citation, so the submit judges no mark on it.
  it('gives no question the page would not show: one whose cited lines are no longer listed', async () => {
    fake.latest.mockResolvedValue({ rubricVersionId: 'v2' });
    const code = [{ sourceId: 'gone', path: 'a.ts', commitSha: 'a1b2c3d', startLine: 1, endLine: 1 }];
    fake.questions.mockResolvedValueOnce({
      ...stored,
      gaps: [{ competencyId: RETRIEVAL, questions: [{ text: 'Why sleep?', citations: [], code }] }],
    });
    expect(await suggestedQuestions(ctx, 'p1', 'j1', 'v2', 'i1')).toEqual(new Map([[RETRIEVAL, []]]));
  });

  // AIV-P2-103: each of the candidate's own files comes with the question suggested for its lines, else a plain one.
  it('ownCode asks the suggested question about the lines it cites, and a plain one about the others', async () => {
    expect(await ownCode(ctx, 'p1', 'j1')).toEqual([]);
    const lines = { sourceId: 's1', path: 'eval/grader.py', commitSha: 'a1b2c3d', startLine: 40, endLine: 92 };
    fake.code.mockResolvedValueOnce([
      { ...lines, competencyId: RETRIEVAL },
      { ...lines, competencyId: RETRIEVAL, path: 'eval/run.py' },
    ]);
    fake.questions.mockResolvedValueOnce({
      ...stored,
      gaps: [
        { competencyId: RETRIEVAL, questions: [{ text: 'Why does it round here?', citations: [], code: [lines] }] },
      ],
    });
    expect((await ownCode(ctx, 'p1', 'j1')).map((f) => f.question)).toEqual([
      'Why does it round here?',
      'Walk me through this code: what does it do, and why did you write it this way?',
    ]);
    expect(fake.code).toHaveBeenLastCalledWith(ctx, 'p1', 'j1');
  });

  // SAFETY: mutation check: cancelReminder did nothing in server/interviews.ts -> this test failed
  it('cancelReminder takes back the email the interview caused, in the same transaction; nothing where email is off', async () => {
    await cancelReminder(ctx, 'i1');
    expect(fake.cancel).toHaveBeenCalledExactlyOnceWith(ctx, 'i1', 'scorecard-reminder');
    fake.outbound = false;
    await cancelReminder(ctx, 'i2');
    expect(fake.cancel).toHaveBeenCalledOnce();
  });
});
