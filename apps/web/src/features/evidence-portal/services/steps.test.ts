import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-163, scenario "Values never leave the database": a failed save of the candidate's answers logs the error's
// type only and returns no text, whatever the error says. The save itself is proven against PostgreSQL in
// tests/integration/src/request-questions.test.ts.
const portal = vi.hoisted(() => ({ saveAnswers: vi.fn() }));
const log = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('server-only', () => ({}));
const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/cache', () => cache);
vi.mock('@/server/portal', () => ({ getPortal: () => portal, getPortalUploads: () => null }));
vi.mock('@/server/githubProof', () => ({ authorizeGitHub: vi.fn(), githubSettings: () => null }));
vi.mock('./limit.ts', () => ({ portalAllowed: async () => true }));
vi.mock('@credalent/observability', () => ({ log }));
const intake = vi.hoisted(() => ({ recordCandidateFactsAsSystem: vi.fn() }));
vi.mock('@credalent/intake/composition', () => intake);
vi.mock('@credalent/audit/composition', () => ({ createAudit: () => ({ record: vi.fn() }) }));
vi.mock('@/server/db', () => ({ getDb: () => ({}) }));

const { saveAnswers } = await import('./steps.ts');

const TOKEN = 'synthetic_portal_token_for_tests_only_00000';
const ANSWER = 'Gulf and Levantine, on support transcripts.';
const question = {
  questionId: '0190d4a2-0000-7000-8000-0000000a0001',
  text: ANSWER,
  number: null,
  yes: null,
  choices: null,
  fileId: null,
  link: null,
  declined: false,
  aiUse: null,
};

beforeEach(() => vi.clearAllMocks());

describe('saveAnswers', () => {
  // AIV-P1-777: without it, Back shows the page as it was before the save, and a send would erase what was saved.
  // SAFETY: mutation check: removed the refresh() call -> this test failed
  it('after "Save and finish later" drops the browser’s kept copy of the page, and at no other time', async () => {
    portal.saveAnswers.mockResolvedValue('saved');
    await saveAnswers(TOKEN, { answers: [], send: false });
    expect(cache.refresh).toHaveBeenCalledOnce();
    cache.refresh.mockClear();
    portal.saveAnswers.mockResolvedValue('sent');
    await saveAnswers(TOKEN, { answers: [], send: true });
    portal.saveAnswers.mockResolvedValue('incomplete');
    await saveAnswers(TOKEN, { answers: [], send: false });
    expect(cache.refresh).not.toHaveBeenCalled();
  });

  it('passes the question answers to the portal with the item answers', async () => {
    portal.saveAnswers.mockResolvedValue('saved');
    expect(await saveAnswers(TOKEN, { answers: [], send: false, questions: [question] })).toBe('saved');
    expect(portal.saveAnswers).toHaveBeenCalledWith(TOKEN, [], false, expect.any(Function), [question]);
  });

  // SAFETY: mutation check: wrote `facts` in place of `onlyAsked(facts, asked)` -> this test failed (salary written)
  // SAFETY: mutation check: recorded the facts before onSent -> this test failed (the facts' audit not the last write)
  it('AIV-P2-163: on the send, onSent runs, then the block writes only the facts the request asks, as hers', async () => {
    const facts = {
      salary: { minMinor: 3_500_000, maxMinor: 4_000_000, currency: 'AED' as const },
      negotiable: false,
      noticeDays: 30,
      rightToWork: 'yes' as const,
      location: 'Dubai',
      canWorkFromJobLocation: true,
      shifts: ['day' as const],
    };
    const onSent = vi.fn();
    const scope = {
      tx: {},
      workspaceId: 'w1',
      request: { candidateId: 'karim', jobId: 'job', factsAsked: ['notice', 'location'] },
    };
    portal.saveAnswers.mockImplementation(async (_k, _a, _s, sent: (s: unknown) => Promise<void>) => {
      await sent(scope);
      return 'sent';
    });
    expect(await saveAnswers(TOKEN, { answers: [], send: true, facts }, onSent)).toBe('sent');
    expect(intake.recordCandidateFactsAsSystem).toHaveBeenCalledWith(
      {},
      'w1',
      { personId: 'karim', jobId: 'job' },
      { ...facts, salary: null, negotiable: null, rightToWork: null, shifts: [] },
      expect.anything(),
    );
    expect(onSent).toHaveBeenCalledWith(scope);
    expect(onSent).toHaveBeenCalledBefore(intake.recordCandidateFactsAsSystem);
  });

  it('AIV-P2-163: a request with no block writes no facts, whatever the browser sent', async () => {
    portal.saveAnswers.mockImplementation(async (_k, _a, _s, sent: (s: unknown) => Promise<void>) => {
      await sent({ tx: {}, workspaceId: 'w1', request: { candidateId: 'karim', jobId: 'job', factsAsked: [] } });
      return 'sent';
    });
    const facts = {
      salary: null,
      negotiable: null,
      noticeDays: 30,
      rightToWork: null,
      location: null,
      canWorkFromJobLocation: null,
      shifts: [],
    };
    await saveAnswers(TOKEN, { answers: [], send: true, facts });
    expect(intake.recordCandidateFactsAsSystem).not.toHaveBeenCalled();
  });

  it('a database error quoting an answer is logged by its type only, and the page is told "failed"', async () => {
    portal.saveAnswers.mockRejectedValue(new Error(`new row violates check constraint: ${ANSWER}`));
    const result = await saveAnswers(TOKEN, { answers: [], send: true, questions: [question] });
    expect(result).toBe('failed');
    expect(log.warn).toHaveBeenCalledWith(
      { area: 'evidence-portal', 'error.type': 'Error' },
      'portal answers not saved',
    );
    expect(JSON.stringify([result, log.warn.mock.calls, log.error.mock.calls, log.info.mock.calls])).not.toContain(
      'Gulf',
    );
  });
});
