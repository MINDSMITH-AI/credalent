import { InterviewError } from '@credalent/interviews';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changePanel } from './changePanel.ts';

// AIV-P1-281: "Add interviewer" and "Not taking part". The interviews module is replaced; its rules, role checks and
// audit entries are proven against PostgreSQL in tests/integration/src/interviews.test.ts. Synthetic cast.
const INTERVIEW = '0190d4a2-0000-7000-9000-000000000060';
const DANIEL = '0190d4a2-0000-7000-8000-00000000da11';
const interviews = { addInterviewer: vi.fn(), withdrawInterviewer: vi.fn(), removePendingInterviewer: vi.fn() };
vi.mock('@/server/interviews', () => ({ getInterviews: () => interviews }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: object) => unknown) => ({ value: await fn({}) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const interviewerEmail = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('./interviewerEmail.ts', () => ({ queueInterviewerEmail: interviewerEmail }));
const logged = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }));
vi.mock('@credalent/observability', () => ({ log: logged }));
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

beforeEach(() => {
  vi.clearAllMocks();
  interviews.withdrawInterviewer.mockResolvedValue(undefined);
});

describe('changePanel', () => {
  it('adds an interviewer with the reason and queues their email in the same call', async () => {
    interviews.addInterviewer.mockImplementation(
      async (_ctx: unknown, _id: string, _input: unknown, alongside: (id: string) => Promise<void>) => {
        await alongside('added-1');
        return { interviewId: 'added-1' };
      },
    );
    const reason = 'Client engineer on the panel';
    expect(await changePanel({ interviewId: INTERVIEW, interviewerUserId: DANIEL, reason })).toEqual({ ok: true });
    expect(interviews.addInterviewer).toHaveBeenCalledWith(
      {},
      INTERVIEW,
      { interviewerUserId: DANIEL, reason },
      expect.any(Function),
    );
    expect(interviewerEmail).toHaveBeenCalledWith({}, 'added-1');
  });

  // AIV-P1-E19: a guest who has not accepted is taken off the round, not "not taking part".
  it('removes a waiting guest with the reason, and maps a guest no longer waiting to the reload message', async () => {
    const removeInvitationId = '0190d4a2-0000-7000-8000-00000000da12';
    interviews.removePendingInterviewer.mockResolvedValueOnce(undefined);
    expect(await changePanel({ interviewId: INTERVIEW, removeInvitationId, reason: 'Wrong person' })).toEqual({
      ok: true,
    });
    expect(interviews.removePendingInterviewer).toHaveBeenCalledWith({}, INTERVIEW, removeInvitationId, 'Wrong person');
    expect(interviews.withdrawInterviewer).not.toHaveBeenCalled();
    interviews.removePendingInterviewer.mockRejectedValueOnce(new InterviewError('pending_not_found'));
    expect(await changePanel({ interviewId: INTERVIEW, removeInvitationId, reason: 'Again' })).toEqual({
      ok: false,
      error: 'changed',
    });
  });

  it('marks the interviewer not taking part when no one is named', async () => {
    expect(await changePanel({ interviewId: INTERVIEW, reason: 'Travelling that day' })).toEqual({ ok: true });
    expect(interviews.withdrawInterviewer).toHaveBeenCalledWith({}, INTERVIEW, 'Travelling that day');
  });

  it.each([
    ['already_on_panel', 'onPanel'],
    ['interviewer_not_on_job', 'notOnJob'],
    ['not_schedulable', 'changed'],
    ['time_in_past', 'changed'],
    ['panel_last', 'panelLast'],
  ] as const)('a refusal %s reads %s, logged at info with its code only', async (code, error) => {
    interviews.withdrawInterviewer.mockRejectedValueOnce(new InterviewError(code));
    expect(await changePanel({ interviewId: INTERVIEW, reason: 'Busy' })).toEqual({ ok: false, error });
    expect(logged.info).toHaveBeenCalledWith({ area: 'interviews', 'error.code': code }, 'panel change refused');
    expect(logged.error).not.toHaveBeenCalled();
  });

  it('refuses a missing reason before anything is called, and a 403 renders the 403 page', async () => {
    expect(await changePanel({ interviewId: INTERVIEW, reason: ' ' })).toEqual({ ok: false, error: 'failed' });
    expect(interviews.withdrawInterviewer).not.toHaveBeenCalled();
    interviews.withdrawInterviewer.mockRejectedValueOnce(new ForbiddenError());
    await expect(changePanel({ interviewId: INTERVIEW, reason: 'Busy' })).rejects.toThrow('403');
  });
});
