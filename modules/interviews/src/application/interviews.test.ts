import { JobClosedError } from '@credalent/jobs';
import { ForbiddenError, type Role, type WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { InterviewError, JobOutOfReachError, type Interview } from '../domain/interview.ts';
import type { ScorecardDraft } from '../domain/scorecard.ts';
import { interviewUseCases, type InterviewStore, type Ports } from './interviews.ts';

// AIV-P2-001: the interview use cases over faked ports; the database scenarios are in
// tests/integration/src/interviews.test.ts. Synthetic cast and opaque ids only.
const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const AYESHA = id(1); // recruiter
const LINA = id(2); // interviewer on the job
const JOB = { jobId: id(10), clientId: null };
const APPLICATION = id(20);
const DANIEL = id(30);
const RETRIEVAL = id(40);
const COST = id(41);
const RUBRIC = { id: id(50), competencies: [{ id: RETRIEVAL }, { id: COST }] };
const NOW = new Date('2026-11-18T05:00:00.000Z');
const ctxAs = (role: Role, userId = AYESHA) => ({ workspaceId: 'w1', userId, role, tx: {} }) as WorkspaceContext;

const stored = (over: Partial<Interview> = {}): Interview => ({
  id: id(60),
  workspaceId: 'w1',
  applicationId: APPLICATION,
  jobId: JOB.jobId,
  candidateId: DANIEL,
  round: 1,
  roundName: null,
  roundFormat: null,
  interviewerUserId: LINA,
  scheduledAt: new Date('2026-11-18T10:00:00.000Z'),
  status: 'scheduled',
  rubricVersionId: RUBRIC.id,
  competencyIds: [RETRIEVAL],
  meetingUrl: null,
  timesMoved: 0,
  createdBy: AYESHA,
  createdAt: NOW,
  ...over,
});

const RATED: ScorecardDraft['competencies'][number] = {
  competencyId: RETRIEVAL,
  rating: 'clearly_shown',
  note: 'Walked through the set',
  questions: [],
};
const DRAFT: ScorecardDraft = { competencies: [RATED], recommendation: null };

function setup(over: Partial<Ports> = {}, rows: Interview[] = [stored()]) {
  const store = {
    insert: vi.fn<InterviewStore['insert']>(async () => undefined),
    find: vi.fn<InterviewStore['find']>(async (_w, interviewId) => rows.find((r) => r.id === interviewId) ?? null),
    othersOnLink: vi.fn(async (): Promise<Date[]> => []),
    moveStatus: vi.fn<InterviewStore['moveStatus']>(async () => true),
    schedule: vi.fn<InterviewStore['schedule']>(async () => true),
    list: vi.fn<InterviewStore['list']>(async () => rows),
    bookings: vi.fn<InterviewStore['bookings']>(async (_workspaceId, interviewerUserId) =>
      rows.filter((r) => !interviewerUserId || r.interviewerUserId === interviewerUserId),
    ),
    findDraft: vi.fn<InterviewStore['findDraft']>(async () => DRAFT),
    listDrafts: vi.fn<InterviewStore['listDrafts']>(async () => new Map()),
    saveDraft: vi.fn<InterviewStore['saveDraft']>(async () => undefined),
    deleteDraft: vi.fn<InterviewStore['deleteDraft']>(async () => false),
    deleteAll: vi.fn<InterviewStore['deleteAll']>(async () => undefined),
    findPlan: vi.fn<InterviewStore['findPlan']>(async () => null),
    savePlan: vi.fn<InterviewStore['savePlan']>(async () => undefined),
    highestRound: vi.fn<InterviewStore['highestRound']>(async () => 0),
    forApplication: vi.fn<InterviewStore['forApplication']>(async () => rows),
    setMeetingUrl: vi.fn<InterviewStore['setMeetingUrl']>(async () => true),
    setInterviewer: vi.fn<InterviewStore['setInterviewer']>(async () => true),
    move: vi.fn<InterviewStore['move']>(async () => true),
    lockInterviewers: vi.fn<InterviewStore['lockInterviewers']>(async () => undefined),
    lockRound: vi.fn<InterviewStore['lockRound']>(async () => undefined),
    addPending: vi.fn<InterviewStore['addPending']>(async () => undefined),
    pendingOf: vi.fn<InterviewStore['pendingOf']>(async () => []),
    deletePending: vi.fn<InterviewStore['deletePending']>(async () => undefined),
    closeLinks: vi.fn<InterviewStore['closeLinks']>(async () => undefined),
    moveLinks: vi.fn<InterviewStore['moveLinks']>(async () => undefined),
    submittedRecommendations: vi.fn<InterviewStore['submittedRecommendations']>(async () => [
      { interviewId: id(70), round: 1, recommendation: 'shortlist', scheduledAt: null },
    ]),
  };
  const ports: Ports = {
    storeFor: () => store,
    publishInterviewScheduled: vi.fn(async () => undefined),
    authorize: vi.fn(async () => undefined),
    jobResource: async (_ctx, jobId) => (jobId === JOB.jobId ? JOB : null),
    jobsFor: async () => new Map([[JOB.jobId, { ...JOB, stage: 'round_1' }]]),
    findApplication: async (_tx, _w, applicationId) =>
      applicationId === APPLICATION ? { personId: DANIEL, jobId: JOB.jobId, stage: 'interview' } : null,
    approvedRubric: async () => RUBRIC,
    canInterview: async (_ctx, userId) => userId === LINA || userId === AYESHA,
    isSyntheticWorkspace: async () => false,
    jobOpen: async () => undefined,
    holdOpen: async () => undefined,
    jobIsOpen: async () => true,
    newId: () => id(61),
    now: () => NOW,
    ...over,
  };
  return { useCases: interviewUseCases(ports), store, ports };
}

const round1 = (over: Record<string, unknown> = {}) => ({
  applicationId: APPLICATION,
  round: 1,
  interviewerUserId: AYESHA,
  scheduledAt: new Date('2026-11-18T10:00:00.000Z'),
  competencyIds: [RETRIEVAL, COST],
  ...over,
});

describe('scheduleInterview (AIV-P2-007)', () => {
  const unscheduled = stored({ scheduledAt: null, status: 'to_schedule' });
  const at = new Date('2026-11-21T07:00:00.000Z');
  const input = (over: Record<string, unknown> = {}) => ({
    interviewId: unscheduled.id,
    scheduledAt: at,
    interviewerUserId: LINA,
    ...over,
  });

  it('gives a "to_schedule" interview its time and interviewer, and announces it without contacting anyone', async () => {
    const { useCases, store, ports } = setup({}, [unscheduled]);
    store.bookings.mockResolvedValue([]);
    expect(await useCases.scheduleInterview(ctxAs('recruiter'), input())).toEqual({ status: 'scheduled' });
    expect(ports.authorize).toHaveBeenCalledWith(ctxAs('recruiter'), 'interview.schedule', JOB);
    expect(store.schedule).toHaveBeenCalledWith('w1', unscheduled.id, 'to_schedule', at, LINA);
    expect(ports.publishInterviewScheduled).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ id: unscheduled.id, scheduledAt: at, status: 'scheduled' }),
    );
  });

  // SAFETY: mutation check: dropped the auditScheduled call -> this test failed (no booking entry)
  it('audits the booking last with its job and candidate, so the job’s audit trail finds it (AIV-P1-476)', async () => {
    const auditScheduled = vi.fn(async () => undefined);
    const { useCases, store } = setup({ auditScheduled }, [{ ...unscheduled, roundName: 'Round 1' }]);
    store.bookings.mockResolvedValue([]);
    await useCases.scheduleInterview(ctxAs('recruiter'), input());
    expect(auditScheduled).toHaveBeenCalledWith(ctxAs('recruiter'), {
      interviewId: unscheduled.id,
      jobId: JOB.jobId,
      candidateId: DANIEL,
      interviewerUserId: LINA,
      scheduledAt: at,
      roundName: 'Round 1',
    });
  });

  // SAFETY: mutation check: dropped the `scheduledAt <= now()` check -> this test failed (a past time was stored)
  it('refuses a time that is not in the future, and writes nothing', async () => {
    const { useCases, store } = setup({}, [unscheduled]);
    await expect(useCases.scheduleInterview(ctxAs('recruiter'), input({ scheduledAt: NOW }))).rejects.toMatchObject({
      code: 'time_in_past',
    });
    expect(store.schedule).not.toHaveBeenCalled();
  });

  it("warns of the interviewer's other interview within the hour, writes nothing, and keeps the time when asked", async () => {
    const other = stored({ id: id(62), scheduledAt: new Date(at.getTime() + 30 * 60_000) });
    const { useCases, store } = setup({}, [unscheduled]);
    store.bookings.mockResolvedValue([other, unscheduled]);
    expect(await useCases.scheduleInterview(ctxAs('recruiter'), input())).toEqual({
      status: 'clash',
      clashes: [{ interviewerUserId: LINA, clashAt: other.scheduledAt }],
    });
    expect(store.schedule).not.toHaveBeenCalled();
    expect(
      await useCases.scheduleInterview(
        ctxAs('recruiter'),
        input({ keepClashes: [{ interviewerUserId: LINA, clashAt: other.scheduledAt }] }),
      ),
    ).toEqual({
      status: 'scheduled',
    });
    expect(store.bookings).toHaveBeenCalledWith('w1', LINA);
  });

  it('refuses an interviewer who cannot see the job, and an interview already held', async () => {
    const { useCases } = setup({}, [unscheduled, stored({ id: id(63), status: 'in_progress' })]);
    await expect(
      useCases.scheduleInterview(ctxAs('recruiter'), input({ interviewerUserId: id(99) })),
    ).rejects.toMatchObject({ code: 'interviewer_not_on_job' });
    await expect(useCases.scheduleInterview(ctxAs('recruiter'), input({ interviewId: id(63) }))).rejects.toMatchObject({
      code: 'not_schedulable',
    });
  });

  // SAFETY: mutation check: dropped the interviewer_has_draft check -> this test failed (Ayesha took Lina's draft)
  it("never hands the current interviewer's scorecard draft to a new interviewer", async () => {
    const { useCases, store } = setup({}, [unscheduled]);
    store.bookings.mockResolvedValue([]);
    await expect(
      useCases.scheduleInterview(ctxAs('recruiter'), input({ interviewerUserId: AYESHA })),
    ).rejects.toMatchObject({ code: 'interviewer_has_draft' });
    expect(store.schedule).not.toHaveBeenCalled();
    // The same interviewer keeps their draft; with no draft anyone may take the interview.
    expect(await useCases.scheduleInterview(ctxAs('recruiter'), input())).toEqual({ status: 'scheduled' });
    store.findDraft.mockResolvedValueOnce(null);
    expect(await useCases.scheduleInterview(ctxAs('recruiter'), input({ interviewerUserId: AYESHA }))).toEqual({
      status: 'scheduled',
    });
  });

  // SAFETY: mutation check: removed authorize(ctx, 'interview.schedule', job) from scheduleInterview -> this test failed (the promise resolved)
  it('is refused for a role without interview.schedule', async () => {
    const { useCases, store } = setup(
      {
        authorize: async () => {
          throw new ForbiddenError();
        },
      },
      [unscheduled],
    );
    await expect(useCases.scheduleInterview(ctxAs('interviewer', LINA), input())).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(store.schedule).not.toHaveBeenCalled();
  });
});

describe('rescheduleInterview (AIV-P1-310)', () => {
  const from = new Date('2026-11-18T10:00:00.000Z');
  const to = new Date('2026-11-23T07:00:00.000Z');
  const input = { interviewId: id(60), from, scheduledAt: to };

  it.each(['in_progress', 'scorecard_due', 'completed'] as const)(
    'refuses the round when one of its interviewers is %s, and moves nobody',
    async (status) => {
      const auditRescheduled = vi.fn(async () => undefined);
      const rows = [stored(), stored({ id: id(62), interviewerUserId: AYESHA, status })];
      const { useCases, store } = setup({ auditRescheduled }, rows);
      await expect(useCases.rescheduleInterview(ctxAs('recruiter'), input)).rejects.toMatchObject({
        code: 'not_schedulable',
      });
      expect(store.move).not.toHaveBeenCalled();
      expect(auditRescheduled).not.toHaveBeenCalled();
    },
  );

  it('moves the others when one of the round is "not taking part" (cancelled), who keeps the old time', async () => {
    const rows = [stored(), stored({ id: id(62), interviewerUserId: AYESHA, status: 'cancelled' })];
    const { useCases, store, ports } = setup({ auditRescheduled: vi.fn(async () => undefined) }, rows);
    store.bookings.mockResolvedValue([]);
    expect(await useCases.rescheduleInterview(ctxAs('recruiter'), input)).toEqual({ status: 'scheduled' });
    expect(store.move.mock.calls).toEqual([['w1', id(60), from, to]]);
    expect(ports.auditRescheduled).toHaveBeenCalledWith(ctxAs('recruiter'), {
      interviewId: id(60),
      jobId: JOB.jobId,
      candidateId: DANIEL,
      from,
      to,
    });
  });

  // SAFETY: mutation check: removed authorize from rescheduleInterview -> this test failed (the interview moved)
  it('authorises interview.schedule on the job before it says anything else', async () => {
    const { useCases, store } = setup(
      {
        auditRescheduled: vi.fn(async () => undefined),
        authorize: async () => {
          throw new ForbiddenError();
        },
      },
      [stored({ status: 'completed' })],
    );
    await expect(useCases.rescheduleInterview(ctxAs('interviewer', LINA), input)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(store.move).not.toHaveBeenCalled();
  });
});

describe('createInterview', () => {
  // SAFETY: mutation check: removed `await ports.jobOpen(ctx, job.jobId)` from createInterview -> this test failed (the interview was written)
  it('Scenario: a closed job refuses the invite to interview, and nothing is written (AIV-P1-478)', async () => {
    const closed = Object.assign(new Error('This job is closed. Reopen it to make changes.'), {
      name: 'JobClosedError',
    });
    const { useCases, store, ports } = setup({
      jobOpen: async () => {
        throw closed;
      },
    });
    await expect(useCases.createInterview(ctxAs('recruiter'), round1())).rejects.toBe(closed);
    expect(store.insert).not.toHaveBeenCalled();
    expect(ports.publishInterviewScheduled).not.toHaveBeenCalled();
  });

  it('a timed interview is scheduled, from the stored application, and announced', async () => {
    const { useCases, store, ports } = setup();
    expect(await useCases.createInterview(ctxAs('recruiter'), round1())).toEqual({ interviewId: id(61) });
    const written = store.insert.mock.calls[0]?.[0];
    expect(written).toMatchObject({
      jobId: JOB.jobId,
      candidateId: DANIEL,
      status: 'scheduled',
      rubricVersionId: RUBRIC.id,
      competencyIds: [RETRIEVAL, COST],
      createdBy: AYESHA,
    });
    expect(ports.authorize).toHaveBeenCalledWith(ctxAs('recruiter'), 'interview.schedule', JOB);
    expect(ports.publishInterviewScheduled).toHaveBeenCalledWith({}, written);
  });

  it('with no time it is "to_schedule" and announces nothing (owner decision, 24 Nov 2026)', async () => {
    const { useCases, store, ports } = setup();
    await useCases.createInterview(ctxAs('recruiter'), round1({ scheduledAt: undefined, competencyIds: [COST, COST] }));
    expect(store.insert.mock.calls[0]?.[0]).toMatchObject({
      status: 'to_schedule',
      scheduledAt: null,
      competencyIds: [COST],
    });
    expect(ports.publishInterviewScheduled).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the competency check from createInterview -> this test failed (interview stored)
  it('a competency not in the approved version is refused and nothing is stored', async () => {
    const { useCases, store } = setup();
    await expect(
      useCases.createInterview(ctxAs('recruiter'), round1({ competencyIds: [RETRIEVAL, id(99)] })),
    ).rejects.toThrow("This competency is not in the job's approved rubric");
    expect(store.insert).not.toHaveBeenCalled();
  });

  it.each([
    ['no approved rubric', { approvedRubric: async () => null }, round1(), 'rubric_not_approved'],
    ['an unknown application', {}, round1({ applicationId: id(98) }), 'application_not_found'],
    ['a job the context cannot see', { jobResource: async () => null }, round1(), 'application_not_found'],
    ['an interviewer who cannot see the job', {}, round1({ interviewerUserId: id(97) }), 'interviewer_not_on_job'],
  ] as const)('%s: refused (%s) and nothing is stored', async (_label, over, input, code) => {
    const { useCases, store, ports } = setup(over);
    await expect(useCases.createInterview(ctxAs('recruiter'), input)).rejects.toMatchObject({ code });
    expect(store.insert).not.toHaveBeenCalled();
    expect(ports.publishInterviewScheduled).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed authorize(ctx, 'interview.schedule', job) -> this test failed (rubric read, stored)
  it('a refused interview.schedule reads no rubric and stores nothing', async () => {
    const approvedRubric = vi.fn(async () => RUBRIC);
    const { useCases, store } = setup({ authorize: async () => Promise.reject(new ForbiddenError()), approvedRubric });
    await expect(useCases.createInterview(ctxAs('interviewer', LINA), round1())).rejects.toThrow(ForbiddenError);
    expect(approvedRubric).not.toHaveBeenCalled();
    expect(store.insert).not.toHaveBeenCalled();
  });

  it('a malformed input is refused before anything is read', async () => {
    const { useCases, store } = setup();
    await expect(
      useCases.createInterview(ctxAs('recruiter'), round1({ round: 'structured_screen' })),
    ).rejects.toThrow();
    expect(store.insert).not.toHaveBeenCalled();
  });
});

describe('round plans (AIV-P2-095)', () => {
  const TECHNICAL = { name: 'Technical', format: 'in_person' as const, competencyIds: [COST, id(99)] };
  const SCREEN = { name: 'Screen', format: 'phone' as const, competencyIds: [] };
  const GAPS = { name: null, format: 'video_call' as const, competencyIds: null };

  it('a job with no plan uses the workspace default, else the built-in three rounds', async () => {
    const { useCases, store } = setup();
    expect(await useCases.getRoundPlan(ctxAs('interviewer', LINA), JOB.jobId)).toMatchObject({ source: 'built_in' });
    store.findPlan.mockImplementation(async (_w, jobId) => (jobId ? null : [SCREEN]));
    expect(await useCases.getRoundPlan(ctxAs('recruiter'), JOB.jobId)).toEqual({
      rounds: [SCREEN],
      source: 'workspace',
      roundsInUse: 0,
    });
    store.findPlan.mockImplementation(async (_w, jobId) => (jobId ? [GAPS, TECHNICAL] : [SCREEN]));
    expect(await useCases.getRoundPlan(ctxAs('recruiter'), JOB.jobId)).toMatchObject({ source: 'job' });
    expect(await useCases.getRoundPlan(ctxAs('recruiter'), id(77))).toBeNull();
    // AIV-P2-096: the rounds the job's interviews are in stay where they are in the editor.
    store.highestRound.mockResolvedValue(2);
    expect(await useCases.getRoundPlan(ctxAs('recruiter'), JOB.jobId)).toMatchObject({ roundsInUse: 2 });
  });

  it("plans a round from the job's plan: its name, format and competencies still in the approved rubric", async () => {
    const { useCases, store } = setup();
    store.findPlan.mockImplementation(async (_w, jobId) => (jobId ? [SCREEN, TECHNICAL] : null));
    await useCases.createInterview(ctxAs('recruiter'), round1({ round: 2, competencyIds: undefined }));
    expect(store.insert.mock.calls[0]?.[0]).toMatchObject({
      round: 2,
      roundName: 'Technical',
      roundFormat: 'in_person',
      competencyIds: [COST],
    });
    await useCases.createInterview(ctxAs('recruiter'), round1({ competencyIds: undefined }));
    expect(store.insert.mock.calls[1]?.[0]).toMatchObject({ round: 1, roundName: 'Screen', competencyIds: [] });
  });

  it("a round that names no competencies tests the candidate's evidence gaps", async () => {
    const interviewGaps = vi.fn(async () => [RETRIEVAL]);
    const { useCases, store } = setup({ interviewGaps });
    await useCases.createInterview(ctxAs('recruiter'), round1({ competencyIds: undefined }));
    expect(interviewGaps).toHaveBeenCalledWith(ctxAs('recruiter'), DANIEL, JOB.jobId);
    expect(store.insert.mock.calls[0]?.[0]).toMatchObject({ round: 1, roundName: null, competencyIds: [RETRIEVAL] });
  });

  it('a round past the end of the plan is refused and nothing is stored', async () => {
    const { useCases, store } = setup();
    await expect(useCases.createInterview(ctxAs('recruiter'), round1({ round: 4 }))).rejects.toMatchObject({
      code: 'round_not_in_plan',
    });
    expect(store.insert).not.toHaveBeenCalled();
  });

  it("saves a job's plan for a recruiter on the job, trimming names and keeping an empty one as none", async () => {
    const { useCases, store, ports } = setup();
    await useCases.saveRoundPlan(ctxAs('recruiter'), JOB.jobId, [
      { ...SCREEN, name: '  ' },
      { ...TECHNICAL, competencyIds: [COST] },
    ]);
    expect(ports.authorize).toHaveBeenCalledWith(ctxAs('recruiter'), 'interview.schedule', JOB);
    expect(store.savePlan).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: JOB.jobId,
        rounds: [
          { ...SCREEN, name: null },
          { ...TECHNICAL, competencyIds: [COST] },
        ],
        updatedBy: AYESHA,
        updatedAt: NOW,
      }),
    );
  });

  // SAFETY: mutation check: removed the rubric check from saveRoundPlan -> this test failed (plan stored)
  it('a competency outside the approved rubric, or any on the workspace default, is refused', async () => {
    const { useCases, store } = setup();
    await expect(useCases.saveRoundPlan(ctxAs('recruiter'), JOB.jobId, [TECHNICAL])).rejects.toMatchObject({
      code: 'competency_not_in_rubric',
    });
    await expect(
      useCases.saveRoundPlan(ctxAs('admin'), null, [{ ...TECHNICAL, competencyIds: [COST] }]),
    ).rejects.toMatchObject({ code: 'competency_not_in_rubric' });
    expect(store.savePlan).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the highestRound check -> this test failed (a used round was dropped)
  it('never drops a round that already has interviews', async () => {
    const { useCases, store } = setup();
    store.highestRound.mockResolvedValue(2);
    await expect(useCases.saveRoundPlan(ctxAs('recruiter'), JOB.jobId, [SCREEN])).rejects.toMatchObject({
      code: 'round_in_use',
    });
    await useCases.saveRoundPlan(ctxAs('recruiter'), JOB.jobId, [SCREEN, GAPS]);
    expect(store.savePlan).toHaveBeenCalledOnce();
    // The default carries every job with no plan of its own: it never drops below their interviews either.
    await expect(useCases.saveRoundPlan(ctxAs('admin'), null, [SCREEN])).rejects.toMatchObject({
      code: 'round_in_use',
    });
    expect(store.highestRound).toHaveBeenLastCalledWith('w1', null);
  });

  it('the workspace default is an admin setting', async () => {
    const { useCases, ports } = setup();
    await useCases.saveRoundPlan(ctxAs('admin'), null, [SCREEN, GAPS]);
    expect(ports.authorize).toHaveBeenCalledWith(ctxAs('admin'), 'workspace.settings');
    const refused = setup({ authorize: async () => Promise.reject(new ForbiddenError()) });
    await expect(refused.useCases.saveRoundPlan(ctxAs('recruiter'), null, [SCREEN])).rejects.toThrow(ForbiddenError);
    expect(refused.store.savePlan).not.toHaveBeenCalled();
  });
});

describe('planNextRound (AIV-P2-096)', () => {
  const held = stored({ status: 'completed', scheduledAt: new Date('2026-11-17T10:00:00.000Z') });

  // AIV-P1-487
  // SAFETY: mutation check: dropped submittedEarly from planNextRound -> this test failed (a round planned on an interview not held)
  it('refuses an interview whose scorecard was submitted before its time', async () => {
    const early = stored({ status: 'completed', scheduledAt: new Date('2026-11-19T10:00:00.000Z') });
    const { useCases } = setup({}, [early]);
    await expect(useCases.planNextRound(ctxAs('recruiter'), early.id)).rejects.toMatchObject({
      code: 'interview_not_held',
    });
  });

  it("plans the next round of a held interview from the job's plan, for the member, with no time", async () => {
    const { useCases, store, ports } = setup({}, [held]);
    store.findPlan.mockImplementation(async (_w, jobId) =>
      jobId
        ? [
            { name: null, format: 'video_call', competencyIds: [] },
            { name: 'Technical', format: 'phone', competencyIds: [COST] },
          ]
        : null,
    );
    expect(await useCases.planNextRound(ctxAs('recruiter'), held.id)).toEqual({ interviewId: id(61) });
    expect(ports.authorize).toHaveBeenCalledWith(ctxAs('recruiter'), 'interview.schedule', JOB);
    expect(store.insert.mock.calls[0]?.[0]).toMatchObject({
      applicationId: APPLICATION,
      round: 2,
      roundName: 'Technical',
      interviewerUserId: AYESHA,
      status: 'to_schedule',
      competencyIds: [COST],
    });
    expect(ports.publishInterviewScheduled).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the `later` check from planNextRound -> this test failed (a second Round 2 stored)
  it('plans it once: an interview already in that round or later refuses it, a cancelled one does not', async () => {
    const { useCases, store } = setup({}, [held, stored({ id: id(62), round: 2, status: 'to_schedule' })]);
    await expect(useCases.planNextRound(ctxAs('recruiter'), held.id)).rejects.toMatchObject({
      code: 'next_round_planned',
    });
    const again = setup({ interviewGaps: async () => [] }, [
      held,
      stored({ id: id(62), round: 2, status: 'cancelled' }),
    ]);
    await again.useCases.planNextRound(ctxAs('recruiter'), held.id);
    expect(again.store.insert).toHaveBeenCalledOnce();
    expect(store.insert).not.toHaveBeenCalled();
  });

  it.each([
    ['an interview not yet held', [stored()], 'interview_not_held'],
    [
      'the last round of the plan',
      [stored({ status: 'completed', round: 3, scheduledAt: new Date('2026-11-17T10:00:00.000Z') })],
      'round_not_in_plan',
    ],
    ['another workspace or job', [], 'interview_not_found'],
  ] as const)('%s: refused (%s) and nothing is stored', async (_label, rows, code) => {
    const { useCases, store } = setup({}, [...rows]);
    await expect(useCases.planNextRound(ctxAs('recruiter'), id(60))).rejects.toMatchObject({ code });
    expect(store.insert).not.toHaveBeenCalled();
  });

  it('an interviewer cannot plan one (403)', async () => {
    const { useCases, store } = setup({ authorize: async () => Promise.reject(new ForbiddenError()) }, [held]);
    await expect(useCases.planNextRound(ctxAs('interviewer', LINA), held.id)).rejects.toThrow(ForbiddenError);
    expect(store.insert).not.toHaveBeenCalled();
  });
});

describe('startInterview', () => {
  it('a recruiter starts a scheduled interview, moving it only from the status it read', async () => {
    const { useCases, store } = setup();
    await useCases.startInterview(ctxAs('recruiter'), id(60));
    expect(store.moveStatus).toHaveBeenCalledWith('w1', id(60), 'scheduled', 'in_progress');
  });

  it('an interview whose time passed (scorecard due) can still be started', async () => {
    const { useCases, store } = setup({}, [stored({ scheduledAt: new Date('2026-11-16T06:00:00.000Z') })]);
    await useCases.startInterview(ctxAs('interviewer', LINA), id(60));
    expect(store.moveStatus).toHaveBeenCalledWith('w1', id(60), 'scheduled', 'in_progress');
  });

  // SAFETY: mutation check: removed the "interviews they hold" check from startInterview -> this test failed (moved)
  it("a hiring owner on the job cannot start someone else's interview", async () => {
    const { useCases, store } = setup();
    await expect(useCases.startInterview(ctxAs('hiring_owner'), id(60))).rejects.toThrow(ForbiddenError);
    expect(store.moveStatus).not.toHaveBeenCalled();
  });

  it.each([
    ['completed', stored({ status: 'completed' }), 'status_move'],
    ['cancelled', stored({ status: 'cancelled' }), 'status_move'],
  ] as const)('a %s interview is refused', async (_label, row, code) => {
    const { useCases } = setup({}, [row]);
    await expect(useCases.startInterview(ctxAs('recruiter'), id(60))).rejects.toMatchObject({ code });
  });

  it('a concurrent move that got there first is refused', async () => {
    const { useCases, store } = setup();
    store.moveStatus.mockResolvedValueOnce(false);
    await expect(useCases.startInterview(ctxAs('recruiter'), id(60))).rejects.toMatchObject({ code: 'status_move' });
  });

  // SAFETY: mutation check: removed the job visibility and interview.conduct checks from startInterview -> this test failed (moved)
  it('an interview on a job the member cannot see is not found, even for its own interviewer (AIV-P1-302)', async () => {
    const { useCases, store } = setup({}, [stored({ jobId: id(11), interviewerUserId: LINA })]);
    await expect(useCases.startInterview(ctxAs('interviewer', LINA), id(60))).rejects.toMatchObject({
      code: 'interview_not_found',
    });
    expect(store.moveStatus).not.toHaveBeenCalled();
  });

  it("another interviewer's interview is not found for an interviewer", async () => {
    const { useCases } = setup({}, [stored({ interviewerUserId: AYESHA })]);
    await expect(useCases.startInterview(ctxAs('interviewer', LINA), id(60))).rejects.toMatchObject({
      code: 'interview_not_found',
    });
  });
});

describe('listInterviews and getInterview', () => {
  it('shows the status at now and drops interviews on a job the context cannot see', async () => {
    const hidden = stored({ id: id(62), jobId: id(11) });
    const due = stored({ id: id(63), scheduledAt: new Date('2026-11-16T06:00:00.000Z') });
    const { useCases, store } = setup({}, [due, hidden]);
    const listed = await useCases.listInterviews(ctxAs('hiring_owner'), 'ongoing');
    expect(listed.map((i) => [i.id, i.status])).toEqual([[id(63), 'scorecard_due']]);
    expect(store.list).toHaveBeenCalledWith(
      'w1',
      ['to_schedule', 'scheduled', 'in_progress', 'scorecard_due', 'completed'],
      undefined,
      { now: NOW, early: true },
    );
  });

  // SAFETY: mutation check: made ownOnly return false -> this test failed (no interviewer filter)
  it('an interviewer lists only their own interviews', async () => {
    const { useCases, store } = setup();
    await useCases.listInterviews(ctxAs('interviewer', LINA), 'completed');
    expect(store.list).toHaveBeenCalledWith('w1', ['completed'], LINA, { now: NOW, early: false });
  });

  it('getInterview is null for an interview on a job the context cannot see', async () => {
    const { useCases } = setup({ jobResource: async () => null });
    expect(await useCases.getInterview(ctxAs('hiring_owner'), id(60))).toBeNull();
  });
});

const audited = () => vi.fn<NonNullable<Ports['auditMeetingLink']>>(async () => undefined);

describe('meeting link (AIV-P1-197)', () => {
  const TEAMS = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';

  it('stores the link for a recruiter and audits the tool, never the link, as the last write', async () => {
    const auditMeetingLink = audited();
    const { useCases, store, ports } = setup({ auditMeetingLink });
    await useCases.setMeetingLink(ctxAs('recruiter'), id(60), TEAMS);
    expect(ports.authorize).toHaveBeenCalledWith(ctxAs('recruiter'), 'interview.schedule', JOB);
    expect(store.setMeetingUrl).toHaveBeenCalledWith('w1', id(60), 'scheduled', TEAMS);
    expect(auditMeetingLink).toHaveBeenCalledWith(ctxAs('recruiter'), {
      interviewId: id(60),
      set: true,
      tool: 'teams',
    });
    expect(JSON.stringify(auditMeetingLink.mock.calls)).not.toContain('meetup-join');
    expect(store.setMeetingUrl.mock.invocationCallOrder[0]).toBeLessThan(
      auditMeetingLink.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('removes the link with null, and the same link again changes nothing', async () => {
    const auditMeetingLink = audited();
    const withLink = stored({ meetingUrl: TEAMS });
    const { useCases, store } = setup({ auditMeetingLink }, [withLink]);
    await useCases.setMeetingLink(ctxAs('admin'), id(60), TEAMS);
    expect(store.setMeetingUrl).not.toHaveBeenCalled();
    await useCases.setMeetingLink(ctxAs('admin'), id(60), null);
    expect(auditMeetingLink).toHaveBeenCalledWith(ctxAs('admin'), { interviewId: id(60), set: false, tool: null });
  });

  // SAFETY: mutation check: removed the interview.schedule check from setMeetingLink -> this test failed
  it('refuses whoever may not schedule (403) and stores nothing', async () => {
    const auditMeetingLink = audited();
    const { useCases, store } = setup({
      auditMeetingLink,
      authorize: async (_ctx, action) => {
        if (action === 'interview.schedule') throw new ForbiddenError();
      },
    });
    await expect(useCases.setMeetingLink(ctxAs('interviewer', LINA), id(60), TEAMS)).rejects.toThrow(ForbiddenError);
    expect(store.setMeetingUrl).not.toHaveBeenCalled();
    expect(auditMeetingLink).not.toHaveBeenCalled();
  });

  it('refuses another host, an ended interview, and an unseen job, storing nothing', async () => {
    const auditMeetingLink = audited();
    const ended = stored({ status: 'completed' });
    const { useCases, store } = setup({ auditMeetingLink }, [ended]);
    await expect(useCases.setMeetingLink(ctxAs('recruiter'), id(60), 'https://evilzoom.us/j/1')).rejects.toThrow();
    await expect(useCases.setMeetingLink(ctxAs('recruiter'), id(60), TEAMS)).rejects.toThrow(
      new InterviewError('interview_ended'),
    );
    const unseen = setup({ auditMeetingLink, jobResource: async () => null });
    await expect(unseen.useCases.setMeetingLink(ctxAs('recruiter'), id(60), TEAMS)).rejects.toThrow(
      new InterviewError('interview_not_found'),
    );
    expect(store.setMeetingUrl).not.toHaveBeenCalled();
  });

  it('saves a link given with the time, after the schedule', async () => {
    const auditMeetingLink = audited();
    const unscheduled = stored({ scheduledAt: null, status: 'to_schedule' });
    const { useCases, store } = setup({ auditMeetingLink }, [unscheduled]);
    store.bookings.mockResolvedValue([]);
    await useCases.scheduleInterview(ctxAs('recruiter'), {
      interviewId: unscheduled.id,
      scheduledAt: new Date('2026-11-21T07:00:00.000Z'),
      interviewerUserId: LINA,
      meetingUrl: TEAMS,
    });
    expect(store.setMeetingUrl).toHaveBeenCalledWith('w1', unscheduled.id, 'scheduled', TEAMS);
    expect(auditMeetingLink).toHaveBeenCalledOnce();
  });

  // SAFETY: mutation check: returned meetingUrl to every viewer in shown() -> this test failed
  it('shows the link to a recruiter and the interviewer; a hiring owner learns only the tool', async () => {
    const withLink = stored({ meetingUrl: TEAMS });
    const { useCases } = setup({}, [withLink]);
    expect(await useCases.getInterview(ctxAs('recruiter'), id(60))).toMatchObject({
      meetingUrl: TEAMS,
      meetingTool: 'teams',
    });
    expect(await useCases.getInterview(ctxAs('interviewer', LINA), id(60))).toMatchObject({ meetingUrl: TEAMS });
    expect(await useCases.getInterview(ctxAs('hiring_owner', AYESHA), id(60))).toMatchObject({
      meetingUrl: null,
      meetingTool: 'teams',
    });
  });
});

describe('A guest’s accepted invitation', () => {
  it('holds its rounds in the order a removal does, whatever order they are read in (AIV-P2-213)', async () => {
    const { useCases, store } = setup({}, []);
    const row = (applicationId: string, round: number) => ({
      id: id(80 + round),
      applicationId,
      round,
      invitationId: id(90),
      addedBy: AYESHA,
    });
    store.pendingOf.mockResolvedValue([row(id(2), 1), row(id(1), 2), row(id(1), 1)] as never);
    await useCases.activatePendingInterviewers(ctxAs('interviewer', LINA), id(90));
    expect(store.lockRound.mock.calls.map(([, application, round]) => [application, round])).toEqual([
      [id(1), 1],
      [id(1), 2],
      [id(2), 1],
    ]);
  });
});

describe('scorecard draft (AIV-P2-004)', () => {
  const HUDA = id(3);
  const started = stored({ status: 'in_progress' });
  const closed = stored({ id: id(62), status: 'completed' });

  it('the interviewer saves their draft, stamped with who and when', async () => {
    const { useCases, store, ports } = setup({}, [started]);
    await useCases.saveScorecardDraft(ctxAs('interviewer', LINA), started.id, DRAFT, LINA);
    expect(ports.authorize).toHaveBeenCalledWith(expect.anything(), 'scorecard.submit', JOB);
    expect(store.saveDraft).toHaveBeenCalledWith({
      ...DRAFT,
      workspaceId: 'w1',
      interviewId: started.id,
      updatedBy: LINA,
      updatedAt: NOW,
    });
  });

  it('an admin who is not the interviewer saves; a recruiter or another member is refused and nothing is stored', async () => {
    const { useCases, store } = setup({}, [started]);
    await useCases.saveScorecardDraft(ctxAs('admin'), started.id, DRAFT, LINA);
    expect(store.saveDraft).toHaveBeenCalledTimes(1);
    for (const ctx of [ctxAs('recruiter'), ctxAs('interviewer', HUDA), ctxAs('hiring_owner', HUDA)])
      await expect(useCases.saveScorecardDraft(ctx, started.id, DRAFT, LINA)).rejects.toBeInstanceOf(ForbiddenError);
    expect(store.saveDraft).toHaveBeenCalledTimes(1);
  });

  it('a closed job takes no draft: refused and nothing is stored (AIV-P1-766)', async () => {
    const { useCases, store } = setup({ holdOpen: async () => Promise.reject(new JobClosedError(JOB.jobId)) }, [
      started,
    ]);
    await expect(
      useCases.saveScorecardDraft(ctxAs('interviewer', LINA), started.id, DRAFT, LINA),
    ).rejects.toBeInstanceOf(JobClosedError);
    expect(store.saveDraft).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the !job refusal from scorecardHolder -> this test failed (the draft was stored)
  it('the interviewer with no grant on the job (the job hidden from them) is refused and nothing is stored', async () => {
    const { useCases, store } = setup({ jobResource: async () => null }, [started]);
    await expect(
      useCases.saveScorecardDraft(ctxAs('interviewer', LINA), started.id, DRAFT, LINA),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(store.saveDraft).not.toHaveBeenCalled();
  });

  // AIV-P1-473: every competency of the interview's rubric version may be rated, the planned ones first.
  // SAFETY: mutation check: saveScorecardDraft checked `interview.competencyIds` alone again -> this test failed (Cost refused)
  it('saves a rating of a rubric competency the round was not planned on', async () => {
    const { useCases, store } = setup({}, [started]);
    await useCases.saveScorecardDraft(
      ctxAs('interviewer', LINA),
      started.id,
      {
        ...DRAFT,
        competencies: [...DRAFT.competencies, { ...RATED, competencyId: COST }],
      },
      LINA,
    );
    expect(store.saveDraft).toHaveBeenCalledOnce();
  });

  it('refuses a closed interview, a competency outside its rubric version, one listed twice, and an unknown field', async () => {
    const cancelled = stored({ id: id(63), status: 'cancelled' });
    const { useCases, store } = setup({}, [started, closed, cancelled]);
    const me = ctxAs('interviewer', LINA);
    // SAFETY: mutation check: dropped the `completed` line -> this test failed (scorecard_closed, read as "cancelled").
    await expect(useCases.saveScorecardDraft(me, closed.id, DRAFT, LINA)).rejects.toMatchObject({
      code: 'scorecard_submitted',
    });
    await expect(useCases.saveScorecardDraft(me, cancelled.id, DRAFT, LINA)).rejects.toMatchObject({
      code: 'scorecard_closed',
    });
    for (const competencies of [[{ ...RATED, competencyId: id(99) }], [RATED, RATED]])
      await expect(useCases.saveScorecardDraft(me, started.id, { ...DRAFT, competencies }, LINA)).rejects.toMatchObject(
        {
          code: 'competency_not_in_interview',
        },
      );
    await expect(
      useCases.saveScorecardDraft(me, started.id, { ...DRAFT, overallScore: 4 } as ScorecardDraft, LINA),
    ).rejects.toThrow();
    // A scoped member's unknown id reads as a hidden record: 403, not "not found" (AIV-P1-410).
    await expect(useCases.saveScorecardDraft(me, id(99), DRAFT, LINA)).rejects.toThrow(ForbiddenError);
    expect(store.saveDraft).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `shownTo === ctx.userId` from scorecardHolder, and then `scoped`, one at a time ->
  // this test failed each time
  it('a hidden interview is out of reach only for whom the page showed as its interviewer, on a role or a group with a job scope (AIV-P1-710)', async () => {
    const { useCases, store } = setup({}, []);
    const save = (ctx: WorkspaceContext, shownTo: string) =>
      useCases.saveScorecardDraft(ctx, started.id, DRAFT, shownTo).catch((error: unknown) => error);
    const inGroup = { ...ctxAs('recruiter'), reach: {} } as WorkspaceContext;
    expect(await save(ctxAs('interviewer', LINA), LINA)).toBeInstanceOf(JobOutOfReachError);
    expect(await save(inGroup, AYESHA)).toBeInstanceOf(JobOutOfReachError);
    expect(await save(ctxAs('interviewer', LINA), AYESHA)).not.toBeInstanceOf(JobOutOfReachError);
    // Nothing is hidden from a recruiter outside any group: the interview is simply not there.
    expect(await save(ctxAs('recruiter'), AYESHA)).toMatchObject({ code: 'interview_not_found' });
    expect(store.saveDraft).not.toHaveBeenCalled();
  });

  it('the draft is read by its interviewer and admins only; a recruiter sees the interview with no draft', async () => {
    const { useCases, store } = setup({}, [started, closed]);
    expect(await useCases.getScorecard(ctxAs('interviewer', LINA), started.id)).toMatchObject({
      canEdit: true,
      draft: DRAFT,
    });
    expect(await useCases.getScorecard(ctxAs('admin'), started.id)).toMatchObject({ canEdit: true, draft: DRAFT });
    expect(await useCases.getScorecard(ctxAs('recruiter'), started.id)).toMatchObject({ canEdit: false, draft: null });
    expect(store.findDraft).toHaveBeenCalledTimes(2);
    // Completed: its interviewer still reads it, and changes nothing.
    expect(await useCases.getScorecard(ctxAs('interviewer', LINA), closed.id)).toMatchObject({ canEdit: false });
    // Another interviewer's interview is not theirs to see.
    expect(await useCases.getScorecard(ctxAs('interviewer', HUDA), started.id)).toBeNull();
  });
});

describe('the candidate page link closes when the interview ends or moves (AIV-P1-199)', () => {
  // SAFETY: mutation check: removed closeLinks from rescheduleInterview -> this test failed (the old link stayed open)
  it('a moved round closes the links of every interview that moved, and a refused move closes none', async () => {
    const from = new Date('2026-11-18T10:00:00.000Z');
    const to = new Date('2026-11-23T07:00:00.000Z');
    const rows = [stored(), stored({ id: id(62), interviewerUserId: AYESHA })];
    const { useCases, store } = setup({ auditRescheduled: vi.fn(async () => undefined) }, rows);
    store.bookings.mockResolvedValue([]);
    await useCases.rescheduleInterview(ctxAs('recruiter'), { interviewId: id(60), from, scheduledAt: to });
    expect(store.closeLinks).toHaveBeenCalledExactlyOnceWith('w1', [id(60), id(62)], NOW);
    store.closeLinks.mockClear();
    await expect(
      useCases.rescheduleInterview(ctxAs('recruiter'), { interviewId: id(60), from, scheduledAt: from }),
    ).rejects.toMatchObject({ code: 'same_time' });
    expect(store.closeLinks).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: withdrawInterviewer closed the link again (closeLinks in place of moveLinks) -> this test failed
  it('a withdrawn panellist hands the candidate page to a panellist still on the round; it closes only when none is left to come', async () => {
    const { useCases, store } = setup({ auditPanel: async () => undefined }, [
      stored(),
      stored({ id: id(62), interviewerUserId: AYESHA }),
    ]);
    await useCases.withdrawInterviewer(ctxAs('recruiter'), id(60), 'Travelling');
    expect(store.moveLinks).toHaveBeenCalledExactlyOnceWith('w1', id(60), id(62));
    expect(store.closeLinks).not.toHaveBeenCalled();
    const done = setup({ auditPanel: async () => undefined }, [
      stored(),
      stored({ id: id(62), interviewerUserId: AYESHA, status: 'completed' }),
    ]);
    await done.useCases.withdrawInterviewer(ctxAs('recruiter'), id(60), 'Travelling');
    expect(done.store.moveLinks).not.toHaveBeenCalled();
    expect(done.store.closeLinks).toHaveBeenCalledExactlyOnceWith('w1', [id(60)], NOW);
  });
});

describe('withdrawInterviewer', () => {
  // SAFETY: mutation check: removed cancelReminder from withdrawInterviewer -> this test failed
  it('takes back the scorecard reminder of who is not taking part (AIV-P1-312), before the audit', async () => {
    const order: string[] = [];
    const other = stored({ id: id(62), interviewerUserId: AYESHA });
    const { useCases } = setup(
      {
        auditPanel: async () => void order.push('audit'),
        cancelReminder: async (_ctx, interviewId) => void order.push(interviewId),
      },
      [stored(), other],
    );
    await useCases.withdrawInterviewer(ctxAs('recruiter'), id(60), 'Travelling');
    expect(order).toEqual([id(60), 'audit']);
  });
});

// AIV-P1-471: the decision pack shows each submitted scorecard's recommendation beside Credalent's suggestion.
describe('submittedRecommendations', () => {
  // SAFETY: mutation check: removed the pack.prepare authorize -> this test failed (no call)
  it('authorises pack.prepare on the job and returns only each recommendation, by interview id', async () => {
    const { useCases, ports } = setup();
    expect(await useCases.submittedRecommendations(ctxAs('recruiter'), JOB.jobId)).toEqual({ [id(70)]: 'shortlist' });
    expect(ports.authorize).toHaveBeenCalledWith(ctxAs('recruiter'), 'pack.prepare', JOB);
  });

  it('reads nothing for a job the context cannot see', async () => {
    const { useCases, store } = setup();
    expect(await useCases.submittedRecommendations(ctxAs('recruiter'), id(99))).toEqual({});
    expect(store.submittedRecommendations).not.toHaveBeenCalled();
  });
});

const ratedAs = (rating: 'partly_shown' | 'clearly_shown') => ({ rating, note: 'Private words', questions: [] });

// AIV-P1-801: what the client's page and the pack list as found in an interview.
describe('submittedRatings', () => {
  // SAFETY: mutation check: removed the pack.view authorize -> this test failed (no call)
  it('authorises pack.view on the job and returns competencies and ratings only, no note, of completed interviews on that job', async () => {
    const { useCases, ports, store } = setup();
    store.list = vi.fn(async () => [
      { id: id(70), jobId: JOB.jobId },
      { id: id(71), jobId: id(98) },
    ]) as never;
    store.listDrafts = vi.fn(
      async () =>
        new Map([
          [
            id(70),
            {
              competencies: [
                { competencyId: RETRIEVAL, ...ratedAs('partly_shown') },
                { competencyId: COST, ...ratedAs('clearly_shown') },
              ],
              recommendation: null,
            },
          ],
        ]),
    ) as never;
    expect(await useCases.submittedRatings(ctxAs('recruiter'), JOB.jobId)).toEqual({
      [id(70)]: [
        { competencyId: RETRIEVAL, rating: 'partly_shown' },
        { competencyId: COST, rating: 'clearly_shown' },
      ],
    });
    expect(ports.authorize).toHaveBeenCalledWith(ctxAs('recruiter'), 'pack.view', JOB);
    expect(store.list).toHaveBeenCalledWith(expect.anything(), ['completed']);
    expect(store.listDrafts).toHaveBeenCalledWith(expect.anything(), [id(70)]);
    expect(await useCases.submittedRatings(ctxAs('recruiter'), id(99))).toEqual({});
  });
});
