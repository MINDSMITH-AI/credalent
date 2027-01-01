import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextRoundOffer } from './nextRound.ts';

// AIV-P1-784 (F123, F124): when a held round leads to the next one. Synthetic cast (Huda Al Mansoori) and ids only.
const fake = vi.hoisted(() => ({
  ongoing: [] as object[],
  completed: [] as object[],
  pending: {} as Record<string, string[]>,
  recommendations: {} as Record<string, string>,
  stage: 'interview',
  jobStage: 'interviewing',
  hires: new Map<string, string>(),
}));
vi.mock('@/server/decisions', () => ({ getDecisions: () => ({ listHiresForJobs: async () => fake.hires }) }));
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({
    listInterviews: async (_ctx: object, filter: 'ongoing' | 'completed') => fake[filter],
    submittedRecommendations: async () => fake.recommendations,
    listPendingInterviewers: async () => fake.pending,
    getRoundPlan: async () => ({ rounds: [{ name: null }, { name: 'Technical' }], source: 'job' }),
  }),
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob: async () => ({ stage: fake.jobStage }) }) }));
vi.mock('@/server/intake', () => ({
  getIntake: () => ({
    listApplicationsForJob: async () => [{ applicationId: 'a-huda', personId: 'p-huda', stage: fake.stage }],
  }),
}));

const round = (id: string, n = 1) => ({ id, applicationId: 'a-huda', round: n });
const offer = (role = 'recruiter') => nextRoundOffer({ role } as never, { applicationId: 'a-huda', jobId: 'j-ai' });

beforeEach(() => {
  fake.completed = [round('i-1')];
  fake.recommendations = { 'i-1': 'shortlist' };
});
afterEach(() => {
  Object.assign(fake, { ongoing: [], pending: {}, stage: 'interview', jobStage: 'interviewing', hires: new Map() });
});

describe('nextRoundOffer', () => {
  it('offers Round 2 once Round 1 recommends the Round 2 shortlist, with its name on the plan', async () => {
    expect(await offer()).toEqual({ interviewId: 'i-1', after: 1, round: 2, name: 'Technical' });
  });

  // SAFETY: mutation check: `some` in place of `every` on the round's recommendations -> this test failed (offered)
  it('waits for the whole panel: one interviewer who does not recommend, or one still to submit, offers nothing', async () => {
    fake.completed = [round('i-1'), round('i-1b')];
    fake.recommendations = { 'i-1': 'shortlist', 'i-1b': 'more_evidence' };
    expect(await offer()).toBeNull();
    fake.completed = [round('i-1')];
    fake.ongoing = [round('i-1b')];
    expect(await offer()).toBeNull();
  });

  it('follows the hiring owner’s recorded shortlist, whatever the scorecard recommended', async () => {
    fake.recommendations = { 'i-1': 'more_evidence' };
    expect(await offer()).toBeNull();
    fake.stage = 'round2_shortlist';
    expect(await offer()).toMatchObject({ round: 2 });
  });

  it.each([
    ['another round is already planned', () => void (fake.ongoing = [round('i-2', 2)])],
    ['the plan has no further round', () => void (fake.completed = [round('i-1', 2)])],
    ['the job is closed', () => void (fake.jobStage = 'closed')],
    ['they were not advanced', () => void (fake.stage = 'not_advanced')],
    ['they were hired (AIV-P1-799)', () => void (fake.hires = new Map([['j-ai', 'p-huda']]))],
    ['they withdrew', () => void (fake.stage = 'withdrawn')],
    ['an invited guest has not accepted yet', () => void (fake.pending = { 'i-1': ['inv-1'] })],
    ['nothing is held yet', () => void (fake.completed = [])],
  ])('offers nothing when %s', async (_case, given) => {
    given();
    expect(await offer()).toBeNull();
  });

  it('offers nothing to an interviewer or a hiring owner, who plan no rounds', async () => {
    expect(await offer('interviewer')).toBeNull();
    expect(await offer('hiring_owner')).toBeNull();
  });
});
