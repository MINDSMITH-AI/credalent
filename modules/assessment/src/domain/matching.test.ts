import { describe, expect, it } from 'vitest';
import { eligibility, type MatchingApplication, type MatchingPerson } from './matching.ts';

// AIV-P2-155: every row of the ticket's outline. Synthetic cast only. Deletion requests and merged-away records never
// reach this rule: the candidates read leaves them out (tests/integration eligibility.test.ts).

const QA = 'qa';
const BACKEND = 'backend';
const imran: MatchingPerson = { id: 'imran', displayName: 'Imran Qureshi', archived: false, mergedIds: ['imran-old'] };
const at = (jobId: string, stage: string, day = 1, personId = 'imran'): MatchingApplication => ({
  personId,
  jobId,
  stage,
  receivedAt: new Date(Date.UTC(2026, 11, day)),
});

const listed = (
  patch: Partial<Parameters<typeof eligibility>[0]> = {},
  person: Partial<MatchingPerson> = {},
): ReturnType<typeof eligibility> =>
  eligibility({
    jobId: QA,
    openJobIds: new Set([QA, BACKEND]),
    people: [{ ...imran, ...person }],
    applications: [],
    appliedIds: new Set(),
    hiredIds: new Set(),
    assessedIds: new Set(),
    unrelated: new Set(),
    ...patch,
  });
const reasonOf = (result: ReturnType<typeof eligibility>) =>
  Object.entries(result.leftOut)
    .filter(([, people]) => people.length)
    .map(([reason]) => reason);

describe('Who can be added to a job from your candidates', () => {
  it.each([
    ['already has an application on this job', { applications: [at(QA, 'new')] }, 'already_on_job'],
    ['was removed from this job', { applications: [at(QA, 'removed')] }, 'already_on_job'],
    ['was hired through Credalent', { hiredIds: new Set(['imran']) }, 'hired'],
    ['was hired under a record merged since', { hiredIds: new Set(['imran-old']) }, 'hired'],
    ['has withdrawn every application', { applications: [at(BACKEND, 'withdrawn'), at('x', 'removed')] }, 'withdrawn'],
    ['has parsed skills and nothing related', { unrelated: new Set(['imran']) }, 'no_related_skills'],
  ])('leaves him out when he %s', (_record, patch, reason) => {
    const result = listed(patch);
    expect(result.eligible).toEqual([]);
    expect(reasonOf(result)).toEqual([reason]);
  });

  it('leaves him out when he is archived', () => {
    expect(reasonOf(listed({}, { archived: true }))).toEqual(['archived']);
  });

  it.each(['interview', 'in_process', 'round2_shortlist'])('marks him in interview elsewhere at %s', (stage) => {
    expect(listed({ applications: [at(BACKEND, stage)] }).eligible[0]).toMatchObject({
      inInterviewElsewhere: true,
      hidden: true,
    });
  });

  it('keeps him shown when the job of that interview is closed', () => {
    const result = listed({ applications: [at(BACKEND, 'interview')], openJobIds: new Set([QA]) });
    expect(result.eligible[0]).toMatchObject({ inInterviewElsewhere: false, hidden: false });
  });

  it('hides him by default as "Not advanced" when an earlier job did not advance him', () => {
    expect(listed({ applications: [at(BACKEND, 'not_advanced')] }).eligible[0]).toMatchObject({
      notAdvanced: true,
      hidden: true,
      latestOutcome: { jobId: BACKEND, outcome: 'not_advanced' },
    });
  });

  it.each([
    ['was removed elsewhere as not suitable', { applications: [at(BACKEND, 'removed')] }],
    ['withdrew one application and has another', { applications: [at(BACKEND, 'withdrawn'), at('x', 'new', 2)] }],
    ['is saved for later', { applications: [at(BACKEND, 'in_pool')] }],
    ['has no parsed skills or no evidence', {}],
    ['has a result on this rubric version', { unrelated: new Set(['imran']), assessedIds: new Set(['imran']) }],
  ])('includes him, shown, when he %s', (_record, patch) => {
    const result = listed(patch);
    expect(result.eligible).toMatchObject([{ candidateId: 'imran', hidden: false }]);
    expect(reasonOf(result)).toEqual([]);
  });

  it('names the latest of several outcomes elsewhere', () => {
    const result = listed({
      applications: [at('x', 'not_advanced', 1), at(BACKEND, 'withdrawn', 3), at('y', 'new', 9)],
    });
    expect(result.eligible[0]).toMatchObject({
      notAdvanced: true,
      latestOutcome: { jobId: BACKEND, outcome: 'withdrawn' },
    });
  });

  it('says how he arrived, by consent only', () => {
    expect(listed().eligible[0]?.arrived).toBe('uploaded_by_team');
    expect(listed({ appliedIds: new Set(['imran']) }).eligible[0]?.arrived).toBe('applied_directly');
  });

  it('returns everyone, with no cap', () => {
    const people = Array.from({ length: 143 }, (_, i) => ({ ...imran, id: `p${i}`, mergedIds: [] }));
    expect(listed({ people }).eligible).toHaveLength(143);
  });
});
