import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { IntakeError } from '../domain/application.ts';
import type { Application } from '../domain/application.ts';
import { applicationUseCases, type IntakeStore, type Ports, type ReceiveBatchInput } from './applications.ts';

// AIV-P1-086: listApplicationsForJob over faked ports. With the real modules the jobs module's row-level security
// already hides an ungranted job (tests/integration/src/intake.test.ts), and every role that can see a job also holds
// candidate.view, so intake's own authorize can only be shown to matter here. Synthetic cast and opaque ids only.
const JOB = { jobId: '0190d4a2-0000-7000-9000-000000001031', clientId: null };
const ctx = { workspaceId: 'w1', role: 'hiring_owner', tx: {} } as WorkspaceContext;
const at = new Date('2026-11-14T08:00:00.000Z');

function setup(authorize: Ports['authorize']) {
  const listForJobs = vi.fn<IntakeStore['listForJobs']>(async () =>
    (
      [
        ['a2', 'p2', 'email'],
        ['a1', 'p1', 'linkedin'],
      ] as const
    ).map(([applicationId, personId, source]) => ({
      jobId: JOB.jobId,
      applicationId,
      personId,
      stage: 'new' as const,
      receivedAt: at,
      source,
      cvReceived: false,
    })),
  );
  const displayNames = vi.fn<Ports['displayNames']>(async () => [
    { id: 'p1', displayName: 'Sara Al Qahtani', emails: [] },
  ]);
  const useCases = applicationUseCases({
    storeFor: () => ({ listForJobs }) as unknown as IntakeStore,
    publishApplicationReleased: async () => undefined,
    auditReleased: async () => undefined,
    publishApplicationReceived: vi.fn(),
    authorize,
    auditBatchConfirmed: vi.fn(),
    auditStageChanged: vi.fn(),
    auditLinkAdded: vi.fn(),
    findOrCreatePerson: vi.fn(),
    findPerson: vi.fn(),
    jobSummary: vi.fn(),
    clientNames: vi.fn(),
    displayNames,
    jobResource: async () => JOB,
    jobsFor: async () => new Map(),
    jobOpen: async () => undefined,
    isSyntheticWorkspace: async () => false,
    newId: () => 'id',
    now: () => at,
  });
  return { useCases, listForJobs, displayNames };
}

describe('listApplicationsForJob', () => {
  // SAFETY: mutation check: removed authorize(ctx, 'candidate.view', job) from listApplicationsForJob -> this test failed (resolved with both rows, names read)
  it('a refused candidate.view on the job reads no application and no name', async () => {
    const { useCases, listForJobs, displayNames } = setup(async () => {
      throw new ForbiddenError();
    });
    await expect(useCases.listApplicationsForJob(ctx, JOB.jobId)).rejects.toThrow(ForbiddenError);
    expect(listForJobs).not.toHaveBeenCalled();
    expect(displayNames).not.toHaveBeenCalled();
  });

  it("asks the names read for that job's applicants only, and keeps a person with no name as null", async () => {
    const authorize = vi.fn<Ports['authorize']>(async () => undefined);
    const { useCases, displayNames } = setup(authorize);
    expect(await useCases.listApplicationsForJob(ctx, JOB.jobId)).toEqual([
      {
        applicationId: 'a2',
        personId: 'p2',
        displayName: null,
        stage: 'new',
        receivedAt: at,
        source: 'email',
        cvReceived: false,
      },
      {
        applicationId: 'a1',
        personId: 'p1',
        displayName: 'Sara Al Qahtani',
        stage: 'new',
        receivedAt: at,
        source: 'linkedin',
        cvReceived: false,
      },
    ]);
    expect(authorize).toHaveBeenCalledWith(ctx, 'candidate.view', JOB);
    expect(displayNames).toHaveBeenCalledWith(ctx.tx, 'w1', ['p2', 'p1']);
  });
});

// AIV-P1-104: the batch command over faked ports; the stored rows, RLS and audit are in tests/integration/src/intake.test.ts.
describe('receiveBatch', () => {
  const calls: string[] = [];
  const insertBatch = vi.fn<IntakeStore['insertBatch']>(async () => {
    calls.push('batch');
    return true;
  });
  const batchCtx = { workspaceId: 'w1', userId: 'u1', role: 'recruiter', tx: {} } as WorkspaceContext;
  const input: ReceiveBatchInput = {
    jobId: JOB.jobId,
    rightToProcessConfirmed: true,
    wordingKey: 'import.rightToProcess.v1',
    arrivals: [1, 2, 3].map((n) => ({
      person: { displayName: 'Unnamed applicant', synthetic: true, identifiers: [{ type: 'cv_hash', value: `${n}` }] },
      source: 'linkedin',
      fileIds: [],
    })),
  };
  const setupBatch = () => {
    calls.length = 0;
    const auditBatchConfirmed = vi.fn<Ports['auditBatchConfirmed']>(async () => void calls.push('audit'));
    const useCases = applicationUseCases({
      storeFor: () =>
        ({
          insertBatch,
          insertOrGetApplication: async (a: { id: string }) => a,
          insertSource: async () => void calls.push('source'),
        }) as unknown as IntakeStore,
      publishApplicationReleased: async () => undefined,
      auditReleased: async () => undefined,
      publishApplicationReceived: vi.fn(async () => void calls.push('outbox')),
      authorize: async () => undefined,
      auditBatchConfirmed,
      auditStageChanged: vi.fn(),
      auditLinkAdded: vi.fn(),
      findOrCreatePerson: async () => ({ personId: 'p' }),
      findPerson: vi.fn(),
      jobSummary: vi.fn(),
      clientNames: vi.fn(),
      displayNames: vi.fn(),
      jobResource: async () => JOB,
      jobsFor: async () => new Map(),
      jobOpen: async () => undefined,
      isSyntheticWorkspace: async () => false,
      newId: () => `id${calls.length}`,
      now: () => at,
    });
    return { useCases, auditBatchConfirmed };
  };

  it('records one batch for the people, receives each under it, and audits last with the version and count', async () => {
    const { useCases, auditBatchConfirmed } = setupBatch();
    const { applications } = await useCases.receiveBatch(batchCtx, input);
    expect(applications).toHaveLength(3);
    expect(calls).toEqual(['batch', ...[1, 2, 3].flatMap(() => ['source', 'outbox']), 'audit']);
    expect(auditBatchConfirmed).toHaveBeenCalledWith(
      batchCtx,
      expect.objectContaining({
        jobId: JOB.jobId,
        confirmedBy: 'u1',
        wordingVersion: 'v1',
        cvs: 3,
        confirmedAt: at,
      }),
      // Every arrival here is the same person, so three CVs are one person.
      1,
    );
  });

  // SAFETY: mutation check: removed the rightToProcessConfirmed check from receiveBatch -> this test failed (a batch and three applications were written)
  it.each([false, undefined, 'true'])('refuses confirmation %s, writing nothing', async (value) => {
    const { useCases } = setupBatch();
    await expect(
      useCases.receiveBatch(batchCtx, { ...input, rightToProcessConfirmed: value as never }),
    ).rejects.toMatchObject({ code: 'confirmation_required' });
    expect(calls).toEqual([]);
  });

  // AIV-P1-102: a second confirm of the same save finds its batch recorded and adds nobody.
  it('a batch id already recorded is refused before anyone is received or audited', async () => {
    const { useCases, auditBatchConfirmed } = setupBatch();
    insertBatch.mockResolvedValueOnce(false);
    await expect(useCases.receiveBatch(batchCtx, { ...input, batchId: 'b1' })).rejects.toMatchObject({
      code: 'batch_already_added',
    });
    expect(insertBatch).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'b1' }));
    expect(calls).toEqual([]);
    expect(auditBatchConfirmed).not.toHaveBeenCalled();
  });

  it('reads the version from the key, and refuses a key that is not a confirmation wording', async () => {
    const { useCases, auditBatchConfirmed } = setupBatch();
    await useCases.receiveBatch(batchCtx, { ...input, wordingKey: 'import.rightToProcess.v2' });
    expect(auditBatchConfirmed).toHaveBeenCalledWith(batchCtx, expect.objectContaining({ wordingVersion: 'v2' }), 1);
    await expect(useCases.receiveBatch(batchCtx, { ...input, wordingKey: 'import.title' })).rejects.toThrow(
      IntakeError,
    );
  });
});

// AIV-P3-008: an application from the candidate site's apply form, over faked ports; the stored rows, the one
// transaction and RLS are in tests/integration/src/apply.test.ts.
describe('receiveCareersApplication', () => {
  const siteCtx = { workspaceId: 'w1', userId: 'site', role: 'recruiter', tx: {} } as WorkspaceContext;
  const KEY = '0190d4a2-0000-7000-8000-00000000a901';
  const applied = {
    jobId: JOB.jobId,
    applyKey: KEY,
    applicantConsented: true as const,
    applicant: { displayName: 'Sara Al Qahtani', email: 'sara@example.com', synthetic: true },
    links: ['https://github.com/example/llm-eval-harness'],
  };
  // `existing`: the application the verified person already has (another id comes back); `careers`: it came from the careers page.
  const setupCareers = ({ existing = false, careers = false, keyUsed = false } = {}) => {
    const sources: unknown[] = [];
    const publish = vi.fn();
    const findOrCreatePerson = vi.fn(async () => ({ personId: 'matched' }));
    const useCases = applicationUseCases({
      storeFor: () =>
        ({
          findSourceByApplyKey: async () => (keyUsed ? { id: 's' } : null),
          hasCareersSource: async () => careers,
          insertOrGetApplication: async (a: { id: string }) => (existing ? { ...a, id: 'earlier' } : a),
          insertSource: async (s: unknown) => void sources.push(s),
        }) as unknown as IntakeStore,
      publishApplicationReleased: async () => undefined,
      auditReleased: async () => undefined,
      publishApplicationReceived: publish,
      authorize: async () => undefined,
      auditBatchConfirmed: vi.fn(),
      auditStageChanged: vi.fn(),
      auditLinkAdded: vi.fn(),
      findOrCreatePerson,
      findPerson: vi.fn(),
      jobSummary: vi.fn(),
      clientNames: vi.fn(),
      displayNames: vi.fn(),
      jobResource: async () => JOB,
      jobsFor: async () => new Map(),
      jobOpen: async () => undefined,
      isSyntheticWorkspace: async () => false,
      newId: () => 'id',
      now: () => at,
    });
    return { useCases, sources, publish, findOrCreatePerson };
  };

  it('Scenario: Sending an application: source "Careers page", carrying the applicant\'s consent, with the outbox event', async () => {
    const { useCases, sources, publish } = setupCareers();
    await useCases.receiveCareersApplication(siteCtx, applied);
    expect(sources).toEqual([
      expect.objectContaining({
        source: 'careers_page',
        applicantConsented: true,
        batchId: null,
        applyKey: KEY,
        cvHash: null,
      }),
    ]);
    expect(publish).toHaveBeenCalledOnce();
  });

  it("the person is found by the signed-in candidate's email, never by a CV", async () => {
    const { useCases, findOrCreatePerson } = setupCareers();
    await useCases.receiveCareersApplication(siteCtx, applied);
    // With the job the arrival is for, which a recruiter in a group must work on (AIV-P2-219).
    expect(findOrCreatePerson).toHaveBeenCalledWith(
      siteCtx,
      {
        displayName: 'Sara Al Qahtani',
        identifiers: [{ type: 'email', value: 'sara@example.com' }],
        location: null,
        synthetic: true,
      },
      expect.objectContaining({ jobId: expect.any(String) }),
    );
  });

  // SAFETY: mutation check: removed the consent check from receiveCareersApplication -> this test failed (an arrival without consent was stored)
  it.each([false, undefined, 'true'])('refuses consent %s, writing nothing', async (value) => {
    const { useCases, sources, publish } = setupCareers();
    await expect(
      useCases.receiveCareersApplication(siteCtx, { ...applied, applicantConsented: value as never }),
    ).rejects.toMatchObject({ code: 'consent_required' });
    expect([sources, publish.mock.calls]).toEqual([[], []]);
  });

  // SAFETY: mutation check: removed the findSourceByApplyKey guard -> this test failed (the same form filed twice)
  it('Scenario: Sending the same form twice is one application: refused, with no person, source or event', async () => {
    const { useCases, sources, publish, findOrCreatePerson } = setupCareers({ keyUsed: true });
    await expect(useCases.receiveCareersApplication(siteCtx, applied)).rejects.toMatchObject({
      code: 'already_applied',
    });
    expect([sources, publish.mock.calls, findOrCreatePerson.mock.calls]).toEqual([[], [], []]);
  });

  // SAFETY: mutation check: made hasCareersSource always true -> this test failed (a recruiter-sourced application read as applied)
  it('"Already applied" is raised only against an earlier careers-page arrival of the verified person, never a recruiter-sourced one', async () => {
    const earlier = setupCareers({ existing: true, careers: true });
    await expect(earlier.useCases.receiveCareersApplication(siteCtx, applied)).rejects.toMatchObject({
      code: 'already_applied',
    });
    expect([earlier.sources, earlier.publish.mock.calls]).toEqual([[], []]);
    // A recruiter added them to this job: they apply as the owner of the email and the arrival joins that application.
    const sourced = setupCareers({ existing: true, careers: false });
    await sourced.useCases.receiveCareersApplication(siteCtx, applied);
    expect(sourced.sources).toHaveLength(1);
  });

  it("a recruiter-side arrival is not marked as the applicant's consent", async () => {
    const { useCases, sources } = setupCareers();
    await useCases.receiveApplication(siteCtx, {
      jobId: JOB.jobId,
      source: 'email',
      person: { displayName: 'Sara', synthetic: true, identifiers: [{ type: 'email', value: 'sara@example.com' }] },
    });
    expect(sources).toEqual([expect.objectContaining({ source: 'email', applicantConsented: false, applyKey: null })]);
  });
});

// AIV-P1-114: choosing for interview over faked ports; the stored rows, the rollback and RLS are in
// tests/integration/src/choose-for-interview.test.ts. Synthetic cast, opaque ids.
const OTHER_JOB = '0190d4a2-0000-7000-9000-000000001032';
const id = (n: number) => `0190d4a2-0000-7000-9000-00000000200${n}`;
const recruiter = { workspaceId: 'w1', userId: 'u1', role: 'recruiter', tx: {} } as WorkspaceContext;
const app = (n: number, stage: Application['stage'] = 'assessing', jobId = JOB.jobId): Application => ({
  id: id(n),
  workspaceId: 'w1',
  personId: `p${n}`,
  jobId,
  stage,
  receivedAt: at,
  submittedToClientAt: null,
  held: false,
});

function setupChoose(
  stored: Application[],
  authorize: Ports['authorize'] = async () => undefined,
  packed: string[] = [],
  openRequests: string[] = [],
  jobOpen: Ports['jobOpen'] = async () => undefined,
) {
  const calls: string[] = [];
  const removal = {
    packedCandidates: vi.fn(async () => new Set(packed)),
    closeOpenRequest: vi.fn(async (_ctx: WorkspaceContext, candidateId: string) => {
      calls.push(`close:${candidateId}`);
      return openRequests.includes(candidateId);
    }),
  };
  const moveStage = vi.fn<IntakeStore['moveStage']>(async (_w, applicationId) => {
    calls.push(`stage:${applicationId}`);
    return true;
  });
  const createInterview = vi.fn(async (_ctx: WorkspaceContext, input: { applicationId: string }) => {
    calls.push(`interview:${input.applicationId}`);
    return { interviewId: `i-${input.applicationId}` };
  });
  const auditStageChanged = vi.fn<Ports['auditStageChanged']>(async (_ctx, change) => {
    calls.push(`audit:${change.applicationId}`);
  });
  const publishApplicationReceived = vi.fn();
  const useCases = applicationUseCases({
    storeFor: () =>
      ({
        findApplication: async (_w: string, applicationId: string) =>
          stored.find((a) => a.id === applicationId) ?? null,
        moveStage,
      }) as unknown as IntakeStore,
    publishApplicationReceived,
    publishApplicationReleased: vi.fn(),
    auditReleased: vi.fn(),
    authorize,
    auditBatchConfirmed: vi.fn(),
    auditStageChanged,
    auditLinkAdded: vi.fn(),
    interviews: { createInterview, holdForBooking: vi.fn() },
    removal,
    findOrCreatePerson: vi.fn(),
    findPerson: vi.fn(),
    jobSummary: vi.fn(),
    clientNames: vi.fn(),
    displayNames: vi.fn(),
    jobResource: async (_ctx, jobId) => (jobId === JOB.jobId ? JOB : null),
    jobsFor: async () => new Map(),
    jobOpen,
    isSyntheticWorkspace: async () => false,
    newId: () => 'id',
    now: () => at,
  });
  return { useCases, calls, moveStage, createInterview, auditStageChanged, publishApplicationReceived, removal };
}

describe('chooseForInterview', () => {
  it("moves each to interview with a plan's Round 1 interview, the member as interviewer, and audits last", async () => {
    const { useCases, calls, createInterview, auditStageChanged, publishApplicationReceived } = setupChoose([
      app(1),
      app(2, 'new'),
    ]);
    const result = await useCases.chooseForInterview(recruiter, {
      jobId: JOB.jobId,
      applicationIds: [id(1), id(2)],
      reason: '  First shortlist ',
    });
    expect(result).toEqual({
      chosen: [
        { applicationId: id(1), interviewId: `i-${id(1)}` },
        { applicationId: id(2), interviewId: `i-${id(2)}` },
      ],
      skipped: [],
    });
    expect(createInterview).toHaveBeenCalledWith(recruiter, {
      applicationId: id(1),
      round: 1,
      interviewerUserId: 'u1',
    });
    // SAFETY: mutation check: audited before createInterview -> this test failed (order)
    expect(calls).toEqual([
      `stage:${id(1)}`,
      `interview:${id(1)}`,
      `stage:${id(2)}`,
      `interview:${id(2)}`,
      `audit:${id(1)}`,
      `audit:${id(2)}`,
    ]);
    expect(auditStageChanged).toHaveBeenCalledWith(recruiter, {
      applicationId: id(1),
      personId: expect.any(String),
      jobId: JOB.jobId,
      from: 'assessing',
      to: 'interview',
      interviewId: `i-${id(1)}`,
      reason: 'First shortlist',
    });
    // Nobody is contacted: no outbox event leaves intake.
    expect(publishApplicationReceived).not.toHaveBeenCalled();
  });

  // Two choices of the same people hold their rows in one order, whatever order each was asked in (AIV-P2-213).
  it('moves people in id order, and answers and audits in the order asked', async () => {
    const { useCases, calls } = setupChoose([app(2), app(1)]);
    const { chosen } = await useCases.chooseForInterview(recruiter, {
      jobId: JOB.jobId,
      applicationIds: [id(2), id(1)],
      reason: 'First shortlist',
    });
    expect(chosen.map((c) => c.applicationId)).toEqual([id(2), id(1)]);
    expect(calls.filter((c) => c.startsWith('stage:'))).toEqual([`stage:${id(1)}`, `stage:${id(2)}`]);
    expect(calls.filter((c) => c.startsWith('audit:'))).toEqual([`audit:${id(2)}`, `audit:${id(1)}`]);
  });

  // SAFETY: mutation check: removed `application.stage === 'interview' ||` from the skip -> this test failed (a second interview for id(1))
  it('skips someone already chosen: no stage change, interview or audit for them', async () => {
    const { useCases, createInterview, auditStageChanged } = setupChoose([app(1, 'interview'), app(2)]);
    const result = await useCases.chooseForInterview(recruiter, {
      jobId: JOB.jobId,
      applicationIds: [id(1), id(2)],
      reason: 'First shortlist',
    });
    expect(result).toEqual({ chosen: [{ applicationId: id(2), interviewId: `i-${id(2)}` }], skipped: [id(1)] });
    expect(createInterview).toHaveBeenCalledTimes(1);
    expect(auditStageChanged).toHaveBeenCalledTimes(1);
  });

  // AIV-P2-012: a recorded decision is never reversed by a new choice for Round 1.
  // SAFETY: mutation check: chosenOrDecided returned `stage === 'interview'` only -> this test failed (id(1) and id(2) moved back to interview)
  it('skips someone the hiring owner put on the Round 2 shortlist or did not advance: their stage and decision stand', async () => {
    const { useCases, calls } = setupChoose([app(1, 'round2_shortlist'), app(2, 'not_advanced'), app(3)]);
    const result = await useCases.chooseForInterview(recruiter, {
      jobId: JOB.jobId,
      applicationIds: [id(1), id(2), id(3)],
      reason: 'First shortlist',
    });
    expect(result).toEqual({ chosen: [{ applicationId: id(3), interviewId: `i-${id(3)}` }], skipped: [id(1), id(2)] });
    expect(calls).toEqual([`stage:${id(3)}`, `interview:${id(3)}`, `audit:${id(3)}`]);
  });

  it('skips someone a concurrent choice moved first', async () => {
    const { useCases, moveStage, createInterview } = setupChoose([app(1)]);
    moveStage.mockResolvedValueOnce(false);
    const result = await useCases.chooseForInterview(recruiter, {
      jobId: JOB.jobId,
      applicationIds: [id(1)],
      reason: 'First shortlist',
    });
    expect(result).toEqual({ chosen: [], skipped: [id(1)] });
    expect(createInterview).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the `application?.jobId !== job.jobId` check -> this test failed (resolved, id(2) moved)
  it('refuses the whole choice when one application is of another job, writing nothing', async () => {
    const { useCases, calls } = setupChoose([app(1), app(2, 'assessing', OTHER_JOB)]);
    await expect(
      useCases.chooseForInterview(recruiter, {
        jobId: JOB.jobId,
        applicationIds: [id(1), id(2)],
        reason: 'First shortlist',
      }),
    ).rejects.toMatchObject({ code: 'not_on_job', message: 'This candidate has not applied to this job' });
    expect(calls).toEqual([]);
  });

  it('refuses an unknown application and a job the member cannot see', async () => {
    const { useCases, calls } = setupChoose([app(1)]);
    await expect(
      useCases.chooseForInterview(recruiter, { jobId: JOB.jobId, applicationIds: [id(9)], reason: 'x' }),
    ).rejects.toMatchObject({ code: 'not_on_job' });
    await expect(
      useCases.chooseForInterview(recruiter, { jobId: OTHER_JOB, applicationIds: [id(1)], reason: 'x' }),
    ).rejects.toMatchObject({ code: 'job_not_found' });
    expect(calls).toEqual([]);
  });

  it.each(['', '   ', 'x'.repeat(501)])('refuses the reason %j, writing nothing', async (reason) => {
    const { useCases, calls } = setupChoose([app(1)]);
    await expect(
      useCases.chooseForInterview(recruiter, { jobId: JOB.jobId, applicationIds: [id(1)], reason }),
    ).rejects.toMatchObject({ code: 'reason_required', message: 'Give a reason for this choice' });
    expect(calls).toEqual([]);
  });

  // SAFETY: mutation check: removed authorize(ctx, 'interview.schedule', job) from chooseForInterview -> this test failed (resolved, id(1) moved)
  it('authorises interview.schedule on the job before anything is written', async () => {
    const authorize = vi.fn<Ports['authorize']>(async () => {
      throw new ForbiddenError();
    });
    const { useCases, calls } = setupChoose([app(1)], authorize);
    await expect(
      useCases.chooseForInterview(recruiter, { jobId: JOB.jobId, applicationIds: [id(1)], reason: 'x' }),
    ).rejects.toThrow(ForbiddenError);
    expect(authorize).toHaveBeenCalledWith(recruiter, 'interview.schedule', JOB);
    expect(calls).toEqual([]);
  });
});

// AIV-P1-023: Inbox bulk actions.
describe('moveFromInbox', () => {
  it('moves new applications to full assessment, audits each last, and contacts nobody', async () => {
    const { useCases, calls, auditStageChanged, publishApplicationReceived, createInterview } = setupChoose([
      app(1, 'new'),
      app(2, 'first_pass_done'),
    ]);
    const result = await useCases.moveFromInbox(recruiter, { applicationIds: [id(1), id(2)], to: 'assessing' });
    expect(result).toEqual({ moved: [id(1), id(2)], skipped: [] });
    expect(calls).toEqual([`stage:${id(1)}`, `stage:${id(2)}`, `audit:${id(1)}`, `audit:${id(2)}`]);
    expect(auditStageChanged).toHaveBeenCalledWith(recruiter, {
      applicationId: id(1),
      personId: expect.any(String),
      jobId: JOB.jobId,
      from: 'new',
      to: 'assessing',
      reason: 'Assess fully, from the Inbox',
    });
    expect(publishApplicationReceived).not.toHaveBeenCalled();
    expect(createInterview).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `NOT_YET_ASSESSED.includes(application.stage) &&` -> this test failed (id(1) and id(2) moved)
  it('skips an application withdrawn or already out of the Inbox, and one a concurrent move took first', async () => {
    const { useCases, calls, moveStage } = setupChoose([
      app(1, 'withdrawn'),
      app(2, 'interview'),
      app(3, 'new'),
      app(4, 'first_pass_done'),
    ]);
    moveStage.mockImplementation(async (_w, applicationId) => {
      calls.push(`stage:${applicationId}`);
      return applicationId !== id(3);
    });
    const result = await useCases.moveFromInbox(recruiter, {
      applicationIds: [id(1), id(2), id(3), id(4)],
      to: 'in_pool',
    });
    expect(result).toEqual({
      moved: [id(4)],
      skipped: [
        { applicationId: id(1), reason: 'withdrawn' },
        { applicationId: id(2), reason: 'moved' },
        { applicationId: id(3), reason: 'moved' },
      ],
    });
    expect(calls).toEqual([`stage:${id(3)}`, `stage:${id(4)}`, `audit:${id(4)}`]);
  });

  // SAFETY: mutation check: removed the `authorize(ctx, 'application.triage', job)` loop -> this test failed (resolved, id(1) moved)
  it('refuses the whole move when the member may not triage the job (interviewers, hiring owners), writing nothing', async () => {
    const authorize = vi.fn<Ports['authorize']>(async () => {
      throw new ForbiddenError();
    });
    const { useCases, calls } = setupChoose([app(1, 'new')], authorize);
    await expect(useCases.moveFromInbox(recruiter, { applicationIds: [id(1)], to: 'assessing' })).rejects.toThrow(
      ForbiddenError,
    );
    expect(authorize).toHaveBeenCalledWith(recruiter, 'application.triage', JOB);
    expect(calls).toEqual([]);
  });

  it('refuses an unknown application and a job the member cannot see, writing nothing', async () => {
    const { useCases, calls } = setupChoose([app(1, 'new'), app(2, 'new', OTHER_JOB)]);
    await expect(
      useCases.moveFromInbox(recruiter, { applicationIds: [id(1), id(9)], to: 'assessing' }),
    ).rejects.toMatchObject({ code: 'application_not_found' });
    await expect(
      useCases.moveFromInbox(recruiter, { applicationIds: [id(1), id(2)], to: 'assessing' }),
    ).rejects.toMatchObject({ code: 'job_not_found' });
    expect(calls).toEqual([]);
  });
});

// AIV-P1-465: Remove from job, Undo and Restore, over faked ports; the stored columns, the check constraint, the
// closed request and RLS are in tests/integration/src/choose-for-interview.test.ts.
describe('removeFromJob', () => {
  it('removes with the reason and the stage left, closes the open request, audits each last, and contacts nobody', async () => {
    const { useCases, calls, moveStage, auditStageChanged, publishApplicationReceived, createInterview } = setupChoose(
      [app(1, 'assessing'), app(2, 'new')],
      undefined,
      [],
      ['p1'],
    );
    const result = await useCases.removeFromJob(recruiter, { applicationIds: [id(1), id(2)], reason: 'not_suitable' });
    expect(result).toEqual({ removed: [id(1), id(2)], requestsClosed: 1, skipped: [] });
    expect(calls).toEqual([
      `stage:${id(1)}`,
      'close:p1',
      `stage:${id(2)}`,
      'close:p2',
      `audit:${id(1)}`,
      `audit:${id(2)}`,
    ]);
    expect(moveStage).toHaveBeenCalledWith(
      'w1',
      id(1),
      'assessing',
      'removed',
      { kind: 'user', userId: 'u1', reason: 'not_suitable' },
      { reason: 'not_suitable', note: null, at },
    );
    expect(auditStageChanged).toHaveBeenCalledWith(recruiter, {
      applicationId: id(1),
      personId: expect.any(String),
      jobId: JOB.jobId,
      from: 'assessing',
      to: 'removed',
      reason: 'not_suitable',
      removalReason: 'not_suitable',
    });
    expect(publishApplicationReceived).not.toHaveBeenCalled();
    expect(createInterview).not.toHaveBeenCalled();
  });

  it('"Other" needs its text, trimmed, and records it as the note', async () => {
    const { useCases, calls, auditStageChanged } = setupChoose([app(1, 'new')]);
    await expect(
      useCases.removeFromJob(recruiter, { applicationIds: [id(1)], reason: 'other', note: '   ' }),
    ).rejects.toMatchObject({ code: 'reason_required' });
    expect(calls).toEqual([]);
    await useCases.removeFromJob(recruiter, {
      applicationIds: [id(1)],
      reason: 'other',
      note: ' Uploaded to the wrong job by me ',
    });
    expect(auditStageChanged).toHaveBeenCalledWith(
      recruiter,
      expect.objectContaining({ reason: 'Uploaded to the wrong job by me', removalReason: 'other' }),
    );
  });

  // SAFETY: mutation check: removed `REMOVABLE.includes(application.stage) &&` -> this test failed (id(1)..id(3) removed)
  // SAFETY: mutation check: removed the `packed.get(...)?.has(...)` skip -> this test failed (id(4) removed)
  it('skips anyone chosen for interview, decided, in a decision pack, or moved meanwhile', async () => {
    const { useCases, calls, moveStage } = setupChoose(
      [
        app(1, 'interview'),
        app(2, 'round2_shortlist'),
        app(3, 'not_advanced'),
        app(4, 'assessing'),
        app(5, 'in_pool'),
        app(6, 'new'),
      ],
      undefined,
      ['p4'],
    );
    moveStage.mockImplementation(async (_w, applicationId) => {
      calls.push(`stage:${applicationId}`);
      return applicationId !== id(6);
    });
    const result = await useCases.removeFromJob(recruiter, {
      applicationIds: [id(1), id(2), id(3), id(4), id(5), id(6)],
      reason: 'wrong_cv',
    });
    expect(result).toEqual({
      removed: [],
      requestsClosed: 0,
      skipped: [
        { applicationId: id(1), reason: 'chosen' },
        { applicationId: id(2), reason: 'chosen' },
        { applicationId: id(3), reason: 'chosen' },
        { applicationId: id(4), reason: 'pack' },
        { applicationId: id(5), reason: 'moved' },
        { applicationId: id(6), reason: 'moved' },
      ],
    });
    expect(calls).toEqual([`stage:${id(6)}`]);
  });

  // SAFETY: mutation check: removed the `authorize(ctx, 'application.triage', job)` loop in applicationsToTriage -> this test failed (resolved, id(1) removed)
  it('refuses the whole removal and restore when the member may not triage the job (interviewers, hiring owners)', async () => {
    const authorize = vi.fn<Ports['authorize']>(async () => {
      throw new ForbiddenError();
    });
    const { useCases, calls } = setupChoose(
      [app(1, 'new'), { ...app(2, 'removed'), removedFromStage: 'new' }],
      authorize,
    );
    await expect(useCases.removeFromJob(recruiter, { applicationIds: [id(1)], reason: 'wrong_cv' })).rejects.toThrow(
      ForbiddenError,
    );
    await expect(useCases.restoreToJob(recruiter, { applicationIds: [id(2)] })).rejects.toThrow(ForbiddenError);
    expect(authorize).toHaveBeenCalledWith(recruiter, 'application.triage', JOB);
    expect(calls).toEqual([]);
  });
});

describe('restoreToJob', () => {
  it('returns a removed application to the stage it left, audited "restored"; anything else is skipped', async () => {
    const { useCases, calls, moveStage, auditStageChanged, removal } = setupChoose([
      { ...app(1, 'removed'), removedFromStage: 'assessing' },
      app(2, 'assessing'),
    ]);
    const result = await useCases.restoreToJob(recruiter, { applicationIds: [id(1), id(2)] });
    expect(result).toEqual({ restored: [id(1)], skipped: [id(2)] });
    expect(moveStage).toHaveBeenCalledWith('w1', id(1), 'removed', 'assessing', {
      kind: 'user',
      userId: 'u1',
      reason: 'restored',
    });
    expect(auditStageChanged).toHaveBeenCalledWith(recruiter, {
      applicationId: id(1),
      personId: expect.any(String),
      jobId: JOB.jobId,
      from: 'removed',
      to: 'assessing',
      reason: 'restored',
    });
    // A closed evidence request stays closed.
    expect(removal.closeOpenRequest).not.toHaveBeenCalled();
    expect(calls).toEqual([`stage:${id(1)}`, `audit:${id(1)}`]);
  });

  // SAFETY: mutation check: removed the jobOpen loop from restoreToJob -> this test failed (Rana's application moved)
  it('Scenario: restoring to a closed job is refused, and nothing moves or is audited (AIV-P1-517)', async () => {
    const closed = Object.assign(new Error('This job is closed. Reopen it to make changes.'), {
      name: 'JobClosedError',
    });
    const { useCases, calls } = setupChoose(
      [{ ...app(1, 'removed'), removedFromStage: 'assessing' }],
      undefined,
      [],
      [],
      async () => {
        throw closed;
      },
    );
    await expect(useCases.restoreToJob(recruiter, { applicationIds: [id(1)] })).rejects.toBe(closed);
    expect(calls).toEqual([]);
  });

  it('chooseForInterview skips a removed application until it is restored', async () => {
    const { useCases, createInterview } = setupChoose([{ ...app(1, 'removed'), removedFromStage: 'assessing' }]);
    const result = await useCases.chooseForInterview(recruiter, {
      jobId: JOB.jobId,
      applicationIds: [id(1)],
      reason: 'Strong repo',
    });
    expect(result).toEqual({ chosen: [], skipped: [id(1)] });
    expect(createInterview).not.toHaveBeenCalled();
  });
});

const hash = (n: number) => n.toString(16).padStart(64, '0');
// AIV-P1-102: the check before adding over faked ports; the real people, applications and RLS are in
// tests/integration/src/check-batch.test.ts. Synthetic cast, opaque ids.
describe('checkBatch', () => {
  const CLIENT = '0190d4a2-0000-7000-9000-00000000c001';
  const job = { jobId: JOB.jobId, clientId: CLIENT };
  const recruiterCtx = { workspaceId: 'w1', userId: 'u1', role: 'recruiter', tx: {} } as WorkspaceContext;
  const setupCheck = (authorize: Ports['authorize'] = async () => undefined) => {
    const people: Record<string, { id: string; displayName: string }> = {
      [hash(1)]: { id: 'anna', displayName: 'Anna Schmidt' },
      [hash(2)]: { id: 'unnamed', displayName: 'Unnamed applicant' },
    };
    const findPerson = vi.fn<Ports['findPerson']>(async (_ctx, i) => people[i.value] ?? null);
    const listForPeople = vi.fn<IntakeStore['listForPeople']>(async () => [
      { personId: 'anna', jobId: OTHER_JOB, stage: 'new', submittedToClientAt: new Date('2026-11-03T10:00:00.000Z') },
      { personId: 'unnamed', jobId: JOB.jobId, stage: 'new', submittedToClientAt: null, held: false },
    ]);
    const useCases = applicationUseCases({
      storeFor: () => ({ listForPeople }) as unknown as IntakeStore,
      publishApplicationReleased: async () => undefined,
      auditReleased: async () => undefined,
      publishApplicationReceived: vi.fn(),
      authorize,
      auditBatchConfirmed: vi.fn(),
      auditStageChanged: vi.fn(),
      auditLinkAdded: vi.fn(),
      findOrCreatePerson: vi.fn(),
      findPerson,
      jobSummary: async (_ctx, jobId) =>
        jobId === OTHER_JOB
          ? { title: 'Staff Backend Engineer', clientId: CLIENT }
          : { title: 'Here', clientId: CLIENT },
      clientNames: async () => new Map([[CLIENT, 'Falcon Pay']]),
      displayNames: vi.fn(),
      jobResource: async () => job,
      jobsFor: async () => new Map(),
      jobOpen: async () => undefined,
      isSyntheticWorkspace: async () => false,
      newId: () => 'id',
      now: () => at,
    });
    return { useCases, findPerson, listForPeople };
  };

  it('says, per CV in order, who it already belongs to, where they are and when the client last saw them', async () => {
    const { useCases, findPerson } = setupCheck();
    expect(
      await useCases.checkBatch(recruiterCtx, { jobId: JOB.jobId, cvHashes: [hash(1), hash(2), hash(3), hash(1)] }),
    ).toEqual([
      {
        personId: 'anna',
        displayName: 'Anna Schmidt',
        onJob: false,
        alsoIn: ['Staff Backend Engineer'],
        submitted: { client: 'Falcon Pay', at: new Date('2026-11-03T10:00:00.000Z') },
      },
      { personId: 'unnamed', displayName: null, onJob: true, alsoIn: [], submitted: null },
      { personId: null, displayName: null, onJob: false, alsoIn: [], submitted: null },
      expect.objectContaining({ personId: 'anna' }),
    ]);
    // Each distinct CV is looked up once.
    expect(findPerson).toHaveBeenCalledTimes(3);
  });

  // SAFETY: mutation check: removed authorize(ctx, 'candidate.create') from checkBatch -> this test failed (people were looked up)
  it('a refused candidate.create looks nobody up', async () => {
    const { useCases, findPerson, listForPeople } = setupCheck(async () => {
      throw new ForbiddenError();
    });
    await expect(useCases.checkBatch(recruiterCtx, { jobId: JOB.jobId, cvHashes: [hash(1)] })).rejects.toThrow(
      ForbiddenError,
    );
    expect(findPerson).not.toHaveBeenCalled();
    expect(listForPeople).not.toHaveBeenCalled();
  });

  it('refuses a value that is not a CV hash, before looking anyone up', async () => {
    const { useCases, findPerson } = setupCheck();
    await expect(useCases.checkBatch(recruiterCtx, { jobId: JOB.jobId, cvHashes: ['cv.pdf'] })).rejects.toMatchObject({
      name: 'ZodError',
    });
    expect(findPerson).not.toHaveBeenCalled();
  });
});

const REPO = 'https://github.com/example-org/platform-sre';
const member = { workspaceId: 'w1', userId: 'u1', role: 'recruiter', tx: {} } as WorkspaceContext;
function setupLink(
  store: { hasLink?: boolean; batchId?: string | null; consented?: boolean } = {},
  authorize: Ports['authorize'] = async () => undefined,
) {
  const calls: string[] = [];
  const application = { id: 'a1', jobId: JOB.jobId, personId: 'p1', stage: 'new' } as Application;
  const auditLinkAdded = vi.fn<Ports['auditLinkAdded']>(async () => void calls.push('audit'));
  const useCases = applicationUseCases({
    storeFor: () =>
      ({
        findApplication: async () => application,
        hasLink: async () => store.hasLink ?? false,
        batchOfApplication: async () => (store.batchId === undefined ? 'b1' : store.batchId),
        hasApplicantConsent: async () => store.consented ?? false,
        insertSource: async () => void calls.push('insert'),
        listAddedLinks: async () => (
          calls.push('read'),
          [{ sourceId: 's1', links: ['https://github.com/example-org/platform-sre'], addedBy: 'u1', addedAt: at }]
        ),
      }) as unknown as IntakeStore,
    publishApplicationReleased: async () => undefined,
    auditReleased: async () => undefined,
    publishApplicationReceived: async () => void calls.push('publish'),
    authorize: async (...args) => {
      calls.push(`authorize:${args[1]}`);
      return authorize(...args);
    },
    auditBatchConfirmed: vi.fn(),
    auditStageChanged: vi.fn(),
    auditLinkAdded,
    findOrCreatePerson: vi.fn(),
    findPerson: vi.fn(),
    jobSummary: vi.fn(),
    clientNames: vi.fn(),
    displayNames: vi.fn(),
    jobResource: async () => JOB,
    jobsFor: async () => new Map(),
    jobOpen: async () => undefined,
    isSyntheticWorkspace: async () => false,
    newId: () => 's1',
    now: () => at,
  });
  return { useCases, calls, auditLinkAdded };
}

describe('addLink (AIV-P1-469)', () => {
  it('stores the link, announces it, and audits evidence.link_added last with ids and the origin, never the link', async () => {
    const { useCases, calls, auditLinkAdded } = setupLink();
    expect(await useCases.addLink(member, 'a1', REPO, 'candidate')).toEqual({ sourceId: 's1' });
    expect(calls).toEqual(['authorize:application.add_link', 'insert', 'publish', 'audit']);
    expect(auditLinkAdded).toHaveBeenCalledWith(member, {
      applicationId: 'a1',
      jobId: JOB.jobId,
      sourceId: 's1',
      origin: 'candidate',
    });
    expect(JSON.stringify(auditLinkAdded.mock.calls)).not.toContain('github.com');
  });

  // SAFETY: mutation check: removed the hasLink check from addLink -> this test failed (the link was stored again)
  it('refuses a link the application already carries, writing nothing', async () => {
    const { useCases, calls } = setupLink({ hasLink: true });
    await expect(useCases.addLink(member, 'a1', REPO, 'found')).rejects.toMatchObject({ code: 'link_exists' });
    expect(calls).toEqual(['authorize:application.add_link']);
  });

  it('refuses an application the worker would never read (no batch, no consent), so nothing says "Reading…"', async () => {
    const { useCases, calls } = setupLink({ batchId: null });
    await expect(useCases.addLink(member, 'a1', REPO, 'found')).rejects.toBeInstanceOf(IntakeError);
    expect(calls).toEqual(['authorize:application.add_link']);
    const consented = setupLink({ batchId: null, consented: true });
    await expect(consented.useCases.addLink(member, 'a1', REPO, 'found')).resolves.toEqual({ sourceId: 's1' });
  });
});

describe('listAddedLinks (AIV-P1-469)', () => {
  const viewer = { workspaceId: 'w1', userId: 'u2', role: 'hiring_owner', tx: {} } as WorkspaceContext;

  it("checks candidate.view on the application's job, then lists each link with who added it and when", async () => {
    const { useCases, calls } = setupLink();
    expect(await useCases.listAddedLinks(viewer, 'a1')).toEqual([
      { sourceId: 's1', url: 'https://github.com/example-org/platform-sre', addedBy: 'u1', addedAt: at },
    ]);
    expect(calls).toEqual(['authorize:candidate.view', 'read']);
  });

  // SAFETY: mutation check: removed authorize(ctx, 'candidate.view', job) from listAddedLinks -> this test failed (the links were read)
  it('a refused member reads no link', async () => {
    const { useCases, calls } = setupLink({}, async () => {
      throw new ForbiddenError();
    });
    await expect(useCases.listAddedLinks(viewer, 'a1')).rejects.toBeInstanceOf(ForbiddenError);
    expect(calls).toEqual(['authorize:candidate.view']);
  });
});

describe('adding existing people (AIV-P2-156)', () => {
  // SAFETY: mutation check: removed the authorize in sortExisting -> this failed
  it('refuses a job-scoped role before anything is read', async () => {
    const eligiblePeople = vi.fn();
    const useCases = applicationUseCases({
      existing: { eligiblePeople },
      authorize: async () => {
        throw new ForbiddenError();
      },
    } as unknown as Ports);
    const input = { jobId: JOB.jobId, personIds: [JOB.jobId] };
    await expect(useCases.previewAddExisting(ctx, input)).rejects.toBeInstanceOf(ForbiddenError);
    expect(eligiblePeople).not.toHaveBeenCalled();
  });
});
