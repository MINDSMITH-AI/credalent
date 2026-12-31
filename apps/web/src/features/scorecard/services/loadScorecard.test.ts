import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { InterviewError, JobOutOfReachError } from '@credalent/interviews';
import { ForbiddenError } from '@credalent/workspaces';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SCORECARD_LOST } from '@/features/job-header/domain/scorecardLost.ts';
import { loadScorecard, seesInterview } from './loadScorecard.ts';
import { saveScorecardDraft } from './saveDraft.ts';
import { submitScorecard } from './submitScorecard.ts';

// AIV-P2-004: the scorecard page's read and its save, with the workspace context and every module faked. Synthetic
// cast and ids only.
const ID = '0190d4a2-0000-7000-9000-000000000060';
const ctx = { userId: 'u-me', workspaceId: 'w1', role: 'recruiter', tx: {} };
const fake = vi.hoisted(() => ({
  workspace: vi.fn(),
  scorecard: vi.fn(),
  interview: vi.fn(),
  save: vi.fn(),
  submit: vi.fn(),
  rows: vi.fn(),
  latest: vi.fn(),
  questions: vi.fn(),
  guide: vi.fn(),
  consent: vi.fn(async (): Promise<unknown> => null),
  list: vi.fn(),
  rubric: vi.fn(),
  evidence: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error('NOT_FOUND');
  }),
  forbidden: vi.fn(() => {
    throw new Error('FORBIDDEN');
  }),
}));
vi.mock('next/navigation', () => ({
  notFound: fake.notFound,
  forbidden: fake.forbidden,
  // As Next's: its own signals pass through, anything else is left to the caller.
  unstable_rethrow: (error: Error) => {
    if (['NOT_FOUND', 'FORBIDDEN', 'NEXT_REDIRECT'].includes(error.message)) throw error;
  },
}));
vi.mock('@credalent/observability', () => ({ log: { warn: vi.fn() } }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: (...args: [(c: typeof ctx) => Promise<unknown>, string?]) => fake.workspace(...args),
}));
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({
    getScorecard: fake.scorecard,
    saveScorecardDraft: fake.save,
    submitScorecard: fake.submit,
    getInterview: fake.interview,
    getGuide: fake.guide,
    getConsent: fake.consent,
    listInterviews: fake.list,
    getRoundPlan: async () => ({ rounds: [{ name: 'Screen' }, { name: 'Technical' }], source: 'job' }),
  }),
}));
vi.mock('@/features/interviews', () => ({
  toInterviewRows: fake.rows,
  plansRounds: () => true,
  nextRoundOffer: async () => null,
}));
// SAFETY: the assessment fake has the two stored reads and nothing else: a call that could reach a model
// (explainRanking, suggestInterviewQuestions, previewScoreChange) would throw here.
vi.mock('@/server/assessment', () => ({
  getAssessment: () => ({ getLatestAssessment: fake.latest, getSuggestedQuestions: fake.questions }),
}));
vi.mock('@/server/jobs', () => ({ getApprovedRubricReads: () => ({ approvedRubric: fake.rubric }) }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => ({ listEvidenceForCandidate: fake.evidence }) }));
vi.mock('@/server/files', () => ({ getFiles: () => null }));

const inWorkspace = () =>
  fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => ({ value: await fn(ctx) }));

afterEach(() => vi.resetAllMocks());

const interview = {
  id: ID,
  candidateId: 'p-daniel',
  jobId: 'j-ai',
  rubricVersionId: 'v2',
  competencyIds: ['c-retrieval', 'c-cost'],
};
const row = {
  candidate: 'Daniel Novak',
  job: 'Senior AI Engineer',
  round: 1,
  roundName: 'Phone screen',
  interviewer: null,
  scheduledAt: '2026-11-18T10:00:00.000Z',
  today: true,
};
const item = (id: string, excerpt: string, provenance: string, strength: string, label: string) => ({
  id,
  excerpt,
  excerptSpan: null,
  provenance,
  strength,
  limit: 'A claim until a second source supports it.',
  source: { id: `s-${id}`, kind: 'document', label, url: null, blobFileId: null, checkedAt: null, checkMethod: null },
});

function daniel() {
  inWorkspace();
  fake.scorecard.mockResolvedValue({ interview, canEdit: true, draft: null });
  fake.rows.mockResolvedValue([row]);
  fake.guide.mockResolvedValue(null);
  fake.rubric.mockResolvedValue({
    id: 'v2',
    competencies: [
      { id: 'c-retrieval', name: 'Retrieval and evaluation', weightPercent: 20 },
      { id: 'c-cost', name: 'Cost and reliability', weightPercent: 15 },
      { id: 'c-python', name: 'Python service engineering', weightPercent: 15 },
    ],
  });
  fake.latest.mockResolvedValue({
    rubricVersionId: 'v2',
    backedScore: 55,
    assessedAt: new Date('2026-11-12T08:00:00.000Z'),
    competencies: [
      {
        competencyId: 'c-retrieval',
        weightPercent: 20,
        proven: { level: 0, itemIds: [] },
        claimedLevel: 4,
        claimItemIds: ['e-cv'],
      },
      {
        competencyId: 'c-cost',
        weightPercent: 15,
        proven: { level: 2, itemIds: ['e-doc'] },
        claimedLevel: 2,
        claimItemIds: [],
      },
      {
        competencyId: 'c-python',
        weightPercent: 15,
        proven: { level: 0, itemIds: [] },
        claimedLevel: 0,
        claimItemIds: [],
      },
    ],
  });
  fake.evidence.mockResolvedValue([
    item('e-cv', 'raised answer accuracy from 71% to 88%', 'claim', 'supporting', 'CV'),
    item('e-doc', 'rolled back the index change', 'submitted', 'medium', 'Incident review, March (PDF)'),
  ]);
  fake.questions.mockResolvedValue({
    status: 'suggested',
    resultId: 'r1',
    stale: false,
    suggestedAt: new Date('2026-11-15T08:00:00.000Z'),
    gaps: [
      {
        competencyId: 'c-retrieval',
        questions: [
          {
            text: 'How was the 71% measured?',
            strongAnswer: 'Names the set.',
            weakAnswer: 'No detail.',
            citations: [{ itemId: 'e-cv', quote: 'from 71% to 88%' }],
          },
        ],
      },
    ],
  });
}

const done = (candidateId: string, jobId: string, round: number) => ({ candidateId, jobId, round });

describe('loadScorecard', () => {
  it("counts an earlier round as done only from this person's completed interview for this job (AIV-P1-787)", async () => {
    daniel();
    fake.rows.mockResolvedValue([{ ...row, round: 3 }]);
    fake.list.mockResolvedValue([
      done('p-daniel', 'j-ai', 1),
      done('p-other', 'j-ai', 2),
      done('p-daniel', 'j-other', 2),
      done('p-daniel', 'j-ai', 3),
    ]);
    const data = await loadScorecard(ID);
    expect(data !== 'notFound' && data?.doneRounds).toEqual([1]);
    expect(fake.list).toHaveBeenCalledWith(ctx, 'completed');
  });

  it("gives the candidate's consent in force through the contract, with a withdrawal's time; none counts as no answer (AIV-P1-200)", async () => {
    daniel();
    const none = await loadScorecard(ID);
    expect(none !== 'notFound' && none?.consent).toBeNull();
    fake.consent.mockResolvedValueOnce({
      transcription: false,
      challenges: true,
      extraTime: true,
      wordingVersion: 'interview-consent@1',
      answeredAt: new Date('2026-11-18T10:20:00.000Z'),
      withdrawnAt: new Date('2026-11-18T10:20:00.000Z'),
    });
    const data = await loadScorecard(ID);
    expect(data !== 'notFound' && data?.consent).toEqual({
      transcription: false,
      challenges: true,
      extraTime: true,
      wordingVersion: 'interview-consent@1',
      withdrawnAt: '2026-11-18T10:20:00.000Z',
    });
    expect(fake.consent).toHaveBeenLastCalledWith(ctx, ID);
  });

  // SAFETY: mutation check: mapped an undefined answer to null (`toConsentView(answer)` alone) -> this test failed (a hiring owner saw "Notes only")
  it('a member who may not see the answers (the contract says undefined) gets no consent at all, not a "no"', async () => {
    daniel();
    fake.consent.mockResolvedValueOnce(undefined);
    const data = await loadScorecard(ID);
    expect(data !== 'notFound' && data?.consent).toBeUndefined();
  });

  it('gives the interview, each competency it tests with its evidence and stored questions, and a starting draft', async () => {
    daniel();
    const data = await loadScorecard(ID);
    if (!data || data === 'notFound') throw new Error('no scorecard');
    expect(data).toMatchObject({
      interviewId: ID,
      ...row,
      profileHref: '/app/candidates/p-daniel?job=j-ai',
      assessed: { at: '2026-11-12T08:00:00.000Z', backedScore: 55 },
      canEdit: true,
      // The job's plan names the rounds; this interview keeps the name it was planned with (AIV-P2-095).
      plan: ['Phone screen', 'Technical'],
    });
    // The interview's competencies first, in its order, then the rest of the scoring guide as "Other competencies in
    // this job" (AIV-P1-473): Python service engineering was not planned for this round, and can still be rated.
    expect(
      data.competencies.map((c) => [c.name, c.weightPercent, c.evidence?.lead, c.questions.length, c.other]),
    ).toEqual([
      ['Retrieval and evaluation', 20, { strength: 'supporting', provenance: 'claim' }, 1, false],
      ['Cost and reliability', 15, { strength: 'medium', provenance: 'submitted' }, 0, false],
      ['Python service engineering', 15, null, 0, true],
    ]);
    // SAFETY: the CV line is a claim, so it is not highlighted; the submitted document is (AGENTS.md 1.6).
    expect(data.competencies.map((c) => c.evidence?.items.map((i) => i.highlighted))).toEqual([[false], [true], []]);
    expect(data.competencies[1]?.evidence?.sources).toEqual([
      { key: 's-e-doc:', kind: 'text', text: 'Incident review, March (PDF)' },
    ]);
    expect(data.draft.competencies.map((c) => c.questions)).toEqual([
      [{ text: 'How was the 71% measured?', mark: null }],
      [{ text: '', mark: null }],
      [{ text: '', mark: null }],
    ]);
    // The rows are named only for the interview the contract returned for this context.
    expect(fake.rows).toHaveBeenCalledWith(ctx, [interview], expect.any(Date));
  });

  it("Scenario: a ready guide's questions, description and live task replace the suggested questions (AIV-P2-003)", async () => {
    daniel();
    const question = {
      text: 'How was the 71% measured, on which questions, and who built that set?',
      strongAnswer: 'Names the set.',
      weakAnswer: 'Cannot say.',
      citations: [{ itemId: 'e-cv', quote: 'raised answer accuracy from 71% to 88%' }],
    };
    fake.guide.mockResolvedValue({
      status: 'ready',
      createdAt: new Date('2026-11-15T08:00:00.000Z'),
      gaps: [
        {
          competencyId: 'c-retrieval',
          description: 'In this part you will walk us through how you measured answer quality.',
          questions: [question, { ...question, text: 'Which grading rules did you use?' }],
          liveTask: {
            scenario: 'Design how you would grade 200 made-up answers.',
            minutes: 15,
            aiPolicy: 'not_allowed',
            citations: [{ itemId: 'e-cv', quote: 'raised answer accuracy from 71% to 88%' }],
          },
          probe: null,
        },
      ],
    });
    const data = await loadScorecard(ID);
    if (!data || data === 'notFound') throw new Error('no scorecard');
    expect(data.guide).toEqual({ status: 'ready', gaps: 1 });
    expect(data.competencies[0]?.questions.map((q) => q.text)).toEqual([
      question.text,
      'Which grading rules did you use?',
    ]);
    expect(data.competencies[0]?.description).toMatch(/^In this part/);
    expect(data.competencies[0]?.liveTask).toEqual({
      scenario: 'Design how you would grade 200 made-up answers.',
      minutes: 15,
      aiPolicy: 'not_allowed',
      quotes: ['raised answer accuracy from 71% to 88%'],
    });
    // "Cost and reliability" is not in the guide: no description and no live task.
    expect(data.competencies[1]).toMatchObject({ description: null, liveTask: null, questions: [] });
  });

  // AIV-P1-191: scheduling an interview writes a guide, and the interviewer still reads the code questions.
  it('beside a ready guide, gives the suggested questions that cite the candidate’s code, apart from its own', async () => {
    daniel();
    const stored = await fake.questions();
    const why = {
      text: 'Why does the recall test sleep first?',
      strongAnswer: 'Names what it waits for.',
      weakAnswer: 'Cannot say.',
      citations: [],
      code: [{ sourceId: 's-e-doc', path: 'tests/test_recall.py', commitSha: 'a1b2c3d', startLine: 41, endLine: 41 }],
    };
    fake.questions.mockResolvedValue({
      ...stored,
      gaps: [{ competencyId: 'c-retrieval', questions: [...stored.gaps[0].questions, why] }],
    });
    fake.evidence.mockResolvedValue([
      item('e-cv', 'raised answer accuracy from 71% to 88%', 'claim', 'supporting', 'CV'),
      {
        ...item('e-doc', 'rolled back the index change', 'submitted', 'medium', 'assistant'),
        sourceId: 's-e-doc',
        source: {
          id: 's-e-doc',
          kind: 'repository',
          label: 'assistant',
          url: 'https://github.com/daniel-demo/assistant',
        },
      },
    ]);
    const guided = {
      ...why,
      text: 'Which grading rules did you use?',
      citations: [{ itemId: 'e-cv', quote: 'from 71% to 88%' }],
      code: [],
    };
    fake.guide.mockResolvedValue({
      status: 'ready',
      createdAt: new Date('2026-11-15T08:00:00.000Z'),
      gaps: [{ competencyId: 'c-retrieval', description: 'This part.', questions: [guided], liveTask: null }],
    });
    const data = await loadScorecard(ID);
    if (!data || data === 'notFound') throw new Error('no scorecard');
    const [retrieval] = data.competencies;
    expect(retrieval?.questions.map((q) => q.text)).toEqual(['Which grading rules did you use?']);
    expect(retrieval?.codeQuestions?.map((q) => [q.text, q.code?.[0]?.href])).toEqual([
      [
        'Why does the recall test sleep first?',
        'https://github.com/daniel-demo/assistant/blob/a1b2c3d/tests/test_recall.py#L41-L41',
      ],
    ]);
    // Never in the draft: no mark is taken on them.
    expect(data.draft.competencies[0]?.questions).toEqual([{ text: 'Which grading rules did you use?', mark: null }]);
  });

  it('with no result on the interview’s rubric version: no evidence or questions are read, and no score is shown', async () => {
    daniel();
    fake.latest.mockResolvedValue({ rubricVersionId: 'v1', backedScore: 40, assessedAt: new Date(), competencies: [] });
    const data = await loadScorecard(ID);
    if (!data || data === 'notFound') throw new Error('no scorecard');
    expect(data.assessed).toBeNull();
    expect(data.competencies.map((c) => [c.evidence, c.questions])).toEqual([
      [null, []],
      [null, []],
      [null, []],
    ]);
    expect(fake.evidence).not.toHaveBeenCalled();
    expect(fake.questions).not.toHaveBeenCalled();
  });

  it('is not found for a malformed id or an interview the contract does not return; null with no workspace', async () => {
    expect(await loadScorecard('daniel')).toBe('notFound');
    expect(fake.workspace).not.toHaveBeenCalled();
    inWorkspace();
    fake.scorecard.mockResolvedValue(null);
    expect(await loadScorecard(ID)).toBe('notFound');
    expect(fake.latest).not.toHaveBeenCalled();
    fake.workspace.mockResolvedValue(null);
    expect(await loadScorecard(ID)).toBeNull();
  });
});

describe('seesInterview', () => {
  it('is what the interviews contract says, false for a malformed id, null with no workspace', async () => {
    expect(await seesInterview('daniel')).toBe(false);
    expect(fake.workspace).not.toHaveBeenCalled();
    inWorkspace();
    fake.interview.mockResolvedValueOnce({ id: ID }).mockResolvedValueOnce(null);
    expect(await seesInterview(ID)).toBe(true);
    expect(await seesInterview(ID)).toBe(false);
    fake.workspace.mockResolvedValue(null);
    expect(await seesInterview(ID)).toBeNull();
  });
});

describe('saveScorecardDraft', () => {
  const draft = { competencies: [], recommendation: null };

  it('saves the checked draft in the member’s workspace', async () => {
    inWorkspace();
    expect(await saveScorecardDraft({ interviewId: ID, draft, interviewerUserId: ID })).toBe(true);
    expect(fake.save).toHaveBeenCalledWith(ctx, ID, draft, ID);
  });

  it('an interview handed over since the page was opened answers "newInterviewer" to a save and a submit', async () => {
    inWorkspace();
    fake.save.mockRejectedValue(new InterviewError('interviewer_changed'));
    fake.submit.mockRejectedValue(new InterviewError('interviewer_changed'));
    expect(await saveScorecardDraft({ interviewId: ID, draft, interviewerUserId: ID })).toBe('newInterviewer');
    expect(await submitScorecard({ interviewId: ID, previewId: null, interviewerUserId: ID })).toBe('newInterviewer');
  });

  it('a closed job sends a save and a submit to its page, which says so, not "try again" (AIV-P1-766)', async () => {
    // As inActiveWorkspace answers a JobClosedError (workspace.test.ts).
    fake.workspace.mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(saveScorecardDraft({ interviewId: ID, draft, interviewerUserId: ID })).rejects.toThrow(
      'NEXT_REDIRECT',
    );
    await expect(submitScorecard({ interviewId: ID, previewId: null, interviewerUserId: ID })).rejects.toThrow(
      'NEXT_REDIRECT',
    );
    // The page that also says the changes were not saved.
    expect(fake.workspace.mock.calls.map(([, page]) => page)).toEqual([SCORECARD_LOST, SCORECARD_LOST]);
  });

  it('refuses a malformed input before anything is read: an unknown field, a bad id', async () => {
    for (const input of [
      { interviewId: ID, draft: { ...draft, overallScore: 4 }, interviewerUserId: ID },
      { interviewId: 'x', draft, interviewerUserId: ID },
      // Whose scorecard the page showed is never left out (AIV-P2-213).
      { interviewId: ID, draft },
      null,
    ])
      await expect(saveScorecardDraft(input)).rejects.toThrow('NOT_FOUND');
    expect(fake.workspace).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: saveScorecardDraft answered 'gone' for any ForbiddenError -> this test failed (the replaced
  // interviewer got 'gone', not the 403)
  it("answers 'gone' when the interviewer no longer reaches the job (AIV-P1-710); any other refusal keeps the 403", async () => {
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => {
      try {
        return { value: await fn(ctx) };
      } catch (error) {
        if (error instanceof ForbiddenError) fake.forbidden();
        throw error;
      }
    });
    fake.save.mockRejectedValueOnce(new JobOutOfReachError());
    expect(await saveScorecardDraft({ interviewId: ID, draft, interviewerUserId: ID })).toBe('gone');
    // A replaced interviewer who still has the job: it is not the job that is gone.
    fake.save.mockRejectedValueOnce(new ForbiddenError());
    await expect(saveScorecardDraft({ interviewId: ID, draft, interviewerUserId: ID })).rejects.toThrow('FORBIDDEN');
  });

  it('a refusal is the 403 page, with no workspace too; a closed interview or a failure answers false', async () => {
    // As inActiveWorkspace does for the module's ForbiddenError.
    fake.workspace.mockImplementation(async (fn: (c: typeof ctx) => Promise<unknown>) => {
      try {
        return { value: await fn(ctx) };
      } catch (error) {
        if (error instanceof ForbiddenError) fake.forbidden();
        throw error;
      }
    });
    fake.save.mockRejectedValue(new ForbiddenError());
    await expect(saveScorecardDraft({ interviewId: ID, draft, interviewerUserId: ID })).rejects.toThrow('FORBIDDEN');
    fake.save.mockRejectedValue(new Error('connection lost'));
    expect(await saveScorecardDraft({ interviewId: ID, draft, interviewerUserId: ID })).toBe(false);
    fake.workspace.mockResolvedValue(null);
    await expect(saveScorecardDraft({ interviewId: ID, draft, interviewerUserId: ID })).rejects.toThrow('FORBIDDEN');
  });
});

describe('Scenario: No AI or overall judgement of the person', () => {
  it('nothing in the scorecard feature, its page or the interviews module imports the AI platform', () => {
    const root = join(import.meta.dirname, '../../../../../..');
    const files = [
      'apps/web/src/features/scorecard/**/*.{ts,tsx}',
      'apps/web/src/app/(recruiter)/app/interviews/\\[interviewId\\]/*.tsx',
      'modules/interviews/src/**/*.ts',
    ].flatMap((pattern) => globSync(pattern, { cwd: root }));
    expect(files.length).toBeGreaterThan(10);
    const importsAi = files.filter(
      (file) =>
        !file.endsWith('.test.ts') &&
        /from '(@credalent\/ai|@\/server\/ai)['/]/.test(readFileSync(join(root, file), 'utf8')),
    );
    // AIV-P1-115: the module's one model call is the meeting-summary analysis, wired in its composition for the worker.
    // It rates no person: it proposes a change per competency, which a person confirms. Nothing of the scorecard (its
    // feature, its page, the module's domain, use cases and store) may import the AI platform, and no other file may.
    expect(importsAi).toEqual(['modules/interviews/src/composition.ts']);
  });
});
