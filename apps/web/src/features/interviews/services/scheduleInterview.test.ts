import { InterviewError } from '@credalent/interviews';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rescheduleInterview, scheduleInterview } from './scheduleInterview.ts';

// AIV-P2-007: the action the Schedule dialog posts. The interviews module is replaced; its rules and role checks are
// proven against PostgreSQL in tests/integration/src/interviews.test.ts.
const INTERVIEW = '0190d4a2-0000-7000-9000-000000000060';
const LINA = '0190d4a2-0000-7000-8000-0000000011aa';
// A scheduled result runs the caller's `alongside`, as the module does; a clash or refusal never reaches it.
const interviews = {
  scheduleInterview: vi.fn(),
  rescheduleInterview: vi.fn(),
};
const scheduled = async (
  _ctx: unknown,
  input: { interviewId: string },
  alongside?: (ids: string[]) => Promise<void>,
) => {
  await alongside?.([input.interviewId]);
  return { status: 'scheduled' };
};
vi.mock('@/server/interviews', () => ({ getInterviews: () => interviews }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (ctx: object) => unknown) => ({ value: await fn({}) }),
  workspaceSteps: () => async (fn: (ctx: object) => unknown) => fn({}),
}));
const createTeamsMeeting = vi.hoisted(() => vi.fn());
vi.mock('@/server/teams', () => ({ getTeams: () => ({ createTeamsMeeting }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const interviewerEmail = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('./interviewerEmail.ts', () => ({ queueInterviewerEmail: interviewerEmail }));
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

const input = (over: Record<string, unknown> = {}) => ({
  interviewId: INTERVIEW,
  scheduledAt: '2026-11-21T07:00:00.000Z',
  interviewerUserId: LINA,
  keepClashes: [],
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe('the schedule action', () => {
  it('Scenario: No email when no time is confirmed: a clash not kept, or a refusal, queues none (AIV-P2-091)', async () => {
    interviews.scheduleInterview.mockResolvedValueOnce({
      status: 'clash',
      clashes: [{ interviewerUserId: LINA, clashAt: new Date('2026-11-21T07:30:00Z') }],
    });
    await scheduleInterview(input());
    interviews.scheduleInterview.mockRejectedValueOnce(new ForbiddenError());
    await expect(scheduleInterview(input())).rejects.toThrow('403');
    expect(interviewerEmail).not.toHaveBeenCalled();
  });

  it('passes the instant as a Date and says it is scheduled', async () => {
    interviews.scheduleInterview.mockImplementationOnce(scheduled);
    expect(await scheduleInterview(input())).toEqual({ ok: true });
    expect(interviews.scheduleInterview).toHaveBeenCalledWith(
      {},
      {
        interviewId: INTERVIEW,
        interviewerUserId: LINA,
        keepClashes: [],
        scheduledAt: new Date('2026-11-21T07:00:00.000Z'),
      },
      expect.any(Function),
    );
    // AIV-P2-091: the interviewer's email, in the same transaction.
    expect(interviewerEmail).toHaveBeenCalledWith({}, INTERVIEW);
  });

  it('returns the clash time, and maps the module refusals to the dialog messages', async () => {
    interviews.scheduleInterview.mockResolvedValueOnce({
      status: 'clash',
      clashes: [{ interviewerUserId: LINA, clashAt: new Date('2026-11-21T07:30:00.000Z') }],
    });
    expect(await scheduleInterview(input())).toEqual({
      ok: false,
      error: 'clash',
      clashes: [{ interviewerUserId: LINA, at: '2026-11-21T07:30:00.000Z' }],
    });
    interviews.scheduleInterview.mockRejectedValueOnce(new InterviewError('time_in_past'));
    expect(await scheduleInterview(input())).toEqual({ ok: false, error: 'pastTime' });
    interviews.scheduleInterview.mockRejectedValueOnce(new InterviewError('interviewer_not_on_job'));
    expect(await scheduleInterview(input())).toEqual({ ok: false, error: 'notOnJob' });
  });

  it('passes the clashes the warning showed, and nothing else, as the ones to keep (AIV-P1-313)', async () => {
    interviews.scheduleInterview.mockImplementationOnce(scheduled);
    await scheduleInterview(input({ keepClashes: [{ interviewerUserId: LINA, at: '2026-11-21T07:30:00.000Z' }] }));
    expect(interviews.scheduleInterview).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        keepClashes: [{ interviewerUserId: LINA, clashAt: new Date('2026-11-21T07:30:00.000Z') }],
      }),
      expect.any(Function),
    );
  });

  it('asks for an interviewer when none is posted, without calling the module', async () => {
    expect(await scheduleInterview(input({ interviewerUserId: '' }))).toEqual({ ok: false, error: 'noInterviewer' });
    expect(interviews.scheduleInterview).not.toHaveBeenCalled();
  });

  it('a role without interview.schedule gets the 403 page', async () => {
    interviews.scheduleInterview.mockRejectedValueOnce(new ForbiddenError());
    await expect(scheduleInterview(input())).rejects.toThrow('403');
  });
});

describe('the schedule action: meeting link (AIV-P1-197)', () => {
  it('passes a Zoom link with the time', async () => {
    interviews.scheduleInterview.mockImplementationOnce(scheduled);
    const meetingUrl = 'https://us02web.zoom.us/j/81000000000';
    expect(await scheduleInterview(input({ meetingUrl }))).toEqual({ ok: true });
    expect(interviews.scheduleInterview).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ meetingUrl }),
      expect.any(Function),
    );
  });

  it('refuses another host or an over-long link without calling the module', async () => {
    expect(await scheduleInterview(input({ meetingUrl: 'https://evilzoom.us/j/1' }))).toEqual({
      ok: false,
      error: 'linkRefused',
    });
    expect(await scheduleInterview(input({ meetingUrl: `https://zoom.us/j/${'1'.repeat(2100)}` }))).toEqual({
      ok: false,
      error: 'linkRefused',
    });
    expect(interviews.scheduleInterview).not.toHaveBeenCalled();
  });
});

/** What the action gave the module to store. */
const stored = () => interviews.scheduleInterview.mock.calls[0]?.[1];

describe('Create a Teams meeting (AIV-P1-198)', () => {
  const JOIN = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';

  it('asks Microsoft before the scheduling transaction and saves the join link with the time', async () => {
    const order: string[] = [];
    createTeamsMeeting.mockImplementationOnce(async () => {
      order.push('meeting');
      return { joinUrl: JOIN };
    });
    interviews.scheduleInterview.mockImplementationOnce(async (...args: Parameters<typeof scheduled>) => {
      order.push('schedule');
      return scheduled(...args);
    });
    expect(await scheduleInterview(input({ createMeeting: true }))).toEqual({ ok: true });
    expect(order).toEqual(['meeting', 'schedule']);
    expect(createTeamsMeeting).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ interviewId: INTERVIEW, interviewerUserId: LINA, keepClashes: [] }),
    );
    expect(stored()).toMatchObject({ meetingUrl: JOIN });
    expect(stored()).not.toHaveProperty('createMeeting');
  });

  it.each(['not_created', 'reconnect'])('%s: scheduled all the same without a link, and says so', async (problem) => {
    createTeamsMeeting.mockResolvedValueOnce({ problem });
    interviews.scheduleInterview.mockImplementationOnce(scheduled);
    expect(await scheduleInterview(input({ createMeeting: true }))).toEqual({ ok: true, teams: problem });
    expect(stored()).not.toHaveProperty('meetingUrl');
  });

  it('a pasted link, or an unticked box, asks for no meeting', async () => {
    interviews.scheduleInterview.mockImplementation(scheduled);
    await scheduleInterview(input({ createMeeting: true, meetingUrl: 'https://us02web.zoom.us/j/81000000000' }));
    await scheduleInterview(input());
    interviews.scheduleInterview.mockReset();
    expect(createTeamsMeeting).not.toHaveBeenCalled();
  });

  it('a refusal met before the meeting is the refusal scheduling gives, and nothing is saved', async () => {
    createTeamsMeeting.mockRejectedValueOnce(new InterviewError('interviewer_not_on_job'));
    expect(await scheduleInterview(input({ createMeeting: true }))).toEqual({ ok: false, error: 'notOnJob' });
    createTeamsMeeting.mockRejectedValueOnce(new ForbiddenError());
    await expect(scheduleInterview(input({ createMeeting: true }))).rejects.toThrow('403');
    expect(interviews.scheduleInterview).not.toHaveBeenCalled();
  });
});

describe('the reschedule action (AIV-P1-310)', () => {
  const move = {
    interviewId: INTERVIEW,
    from: '2026-11-20T10:00:00.000Z',
    scheduledAt: '2026-11-23T07:00:00.000Z',
    keepClashes: [],
  };

  it('passes both times, and emails each interviewer of the round their updated calendar file', async () => {
    interviews.rescheduleInterview.mockImplementationOnce(
      async (_ctx: unknown, _input: unknown, alongside: (ids: string[]) => Promise<void>) => {
        await alongside([INTERVIEW, 'i-panel']);
        return { status: 'scheduled' };
      },
    );
    expect(await rescheduleInterview(move)).toEqual({ ok: true });
    expect(interviews.rescheduleInterview).toHaveBeenCalledWith(
      {},
      { ...move, from: new Date(move.from), scheduledAt: new Date(move.scheduledAt) },
      expect.any(Function),
    );
    expect(interviewerEmail.mock.calls).toEqual([
      [{}, INTERVIEW],
      [{}, 'i-panel'],
    ]);
  });

  it.each([
    ['not_schedulable', 'started'],
    ['status_move', 'movedMeanwhile'],
    ['time_in_past', 'pastTime'],
    ['same_time', 'sameTime'],
    ['interviewer_not_on_job', 'notOnJob'],
  ] as const)('says why it was refused: %s -> %s, and emails nobody', async (code, error) => {
    interviews.rescheduleInterview.mockRejectedValueOnce(new InterviewError(code));
    expect(await rescheduleInterview(move)).toEqual({ ok: false, error });
    expect(interviewerEmail).not.toHaveBeenCalled();
  });

  it('says which interviewer is not on the job, and every interviewer who has a clash', async () => {
    interviews.rescheduleInterview
      .mockRejectedValueOnce(new InterviewError('interviewer_not_on_job', LINA))
      .mockResolvedValueOnce({
        status: 'clash',
        clashes: [
          { interviewerUserId: LINA, clashAt: new Date('2026-11-23T07:00:00Z') },
          { interviewerUserId: 'u-ayesha', clashAt: new Date('2026-11-23T07:30:00Z') },
        ],
      });
    expect(await rescheduleInterview(move)).toEqual({ ok: false, error: 'notOnJob', interviewerUserId: LINA });
    expect(await rescheduleInterview(move)).toEqual({
      ok: false,
      error: 'clash',
      clashes: [
        { interviewerUserId: LINA, at: '2026-11-23T07:00:00.000Z' },
        { interviewerUserId: 'u-ayesha', at: '2026-11-23T07:30:00.000Z' },
      ],
    });
  });

  it('Scenario: Only recruiters and admins of the job: anyone else gets the 403 page', async () => {
    interviews.rescheduleInterview.mockRejectedValueOnce(new ForbiddenError());
    await expect(rescheduleInterview(move)).rejects.toThrow('403');
  });

  it('refuses a malformed post without calling the module', async () => {
    expect(await rescheduleInterview({ ...move, from: 'yesterday' })).toMatchObject({ ok: false });
    expect(interviews.rescheduleInterview).not.toHaveBeenCalled();
  });
});
