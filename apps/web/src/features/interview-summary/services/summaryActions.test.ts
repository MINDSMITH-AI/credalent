import { InterviewError } from '@credalent/interviews';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SCORECARD_LOST } from '@/features/job-header/domain/scorecardLost.ts';
import { fetchTranscript, fillScorecard, followTranscript, nameCandidate } from './summaryActions.ts';

// AIV-P1-115, AIV-P2-097: the fill action with the workspace context and the interviews module faked; the use case is tested in
// modules/interviews and against PostgreSQL in tests/integration. Synthetic ids only.
const ctx = { userId: 'u1', workspaceId: '0190d4a2-0000-7000-8000-000000000001', role: 'recruiter', tx: {} };
const INTERVIEW = '0190d4a2-0000-7000-9000-000000000060';
const SUMMARY = '0190d4a2-0000-7000-9000-000000000070';
const RETRIEVAL = '0190d4a2-0000-7000-9000-000000000040';
const fake = vi.hoisted(() => ({
  fill: vi.fn(),
  closedPage: vi.fn(),
  panel: vi.fn(),
  analyse: vi.fn(),
  teams: {
    available: true,
    requestTeamsTranscript: vi.fn(),
    followTeamsTranscript: vi.fn(),
    nameTranscriptCandidate: vi.fn(),
  },
}));
vi.mock('@/server/teams', () => ({ getTeams: () => fake.teams }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: typeof ctx) => Promise<unknown>, page?: string) => {
    fake.closedPage(page);
    return { value: await fn(ctx) };
  },
}));
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({ fillScorecardFromSummary: fake.fill, submitTranscriptSummary: fake.analyse }),
}));
vi.mock('./loadSummary.ts', () => ({ panelOf: fake.panel }));
vi.mock('@credalent/observability', () => ({ log: { warn: vi.fn() } }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

const filled = { interviewId: INTERVIEW, summary: { summaryId: SUMMARY, status: 'filled' } };
const input = { interviewId: INTERVIEW, summaryId: SUMMARY, competencyIds: [RETRIEVAL], interviewerUserId: SUMMARY };
const draft = { competencies: [], recommendation: null };

beforeEach(() => {
  vi.resetAllMocks();
  fake.panel.mockResolvedValue(filled);
});

describe('fillScorecard', () => {
  it('answers the stored draft with the panel', async () => {
    fake.fill.mockResolvedValue(draft);
    await expect(fillScorecard(input)).resolves.toEqual({ panel: filled, draft });
    expect(fake.fill).toHaveBeenCalledWith(ctx, SUMMARY, [RETRIEVAL], SUMMARY);
  });

  it('a summary already decided (a fill in another tab) shows the stored panel and no draft, not "That did not go through"', async () => {
    fake.fill.mockRejectedValue(new InterviewError('summary_decided'));
    await expect(fillScorecard(input)).resolves.toEqual({ panel: filled, draft: null });
  });

  it('a closed job goes on to its page, which says so, not "That did not go through" (AIV-P1-766)', async () => {
    // As inActiveWorkspace answers a JobClosedError (workspace.test.ts).
    fake.fill.mockRejectedValue(new Error('NEXT_REDIRECT;/app/jobs/x'));
    await expect(fillScorecard(input)).rejects.toThrow('NEXT_REDIRECT;/app/jobs/x');
    expect(fake.closedPage).toHaveBeenCalledWith(SCORECARD_LOST);
  });

  it('any other refusal still says so', async () => {
    fake.fill.mockRejectedValue(new InterviewError('scorecard_submitted'));
    await expect(fillScorecard(input)).resolves.toEqual({ error: 'scorecard_submitted' });
  });
});

describe('the Teams transcript actions (AIV-P2-100)', () => {
  it('asks for it, and says so when the candidate did not agree', async () => {
    await expect(fetchTranscript(INTERVIEW)).resolves.toEqual({ panel: filled });
    expect(fake.teams.requestTeamsTranscript).toHaveBeenCalledWith(ctx, INTERVIEW);
    fake.teams.requestTeamsTranscript.mockRejectedValue(new InterviewError('no_transcription_consent'));
    await expect(fetchTranscript(INTERVIEW)).resolves.toEqual({ error: 'no_transcription_consent' });
  });

  it('naming the candidate has the transcript analysed in the same transaction', async () => {
    await nameCandidate({ interviewId: INTERVIEW, speaker: 2 });
    expect(fake.teams.nameTranscriptCandidate).toHaveBeenCalledWith(ctx, INTERVIEW, 2);
    expect(fake.analyse).toHaveBeenCalledWith(ctx, INTERVIEW, 'teams');
  });

  it('ending an interview asks nothing where Teams is not set up', async () => {
    fake.teams.available = false;
    await followTranscript(INTERVIEW);
    fake.teams.available = true;
    expect(fake.teams.followTeamsTranscript).not.toHaveBeenCalled();
    await followTranscript(INTERVIEW);
    expect(fake.teams.followTeamsTranscript).toHaveBeenCalledWith(ctx, INTERVIEW);
  });
});
