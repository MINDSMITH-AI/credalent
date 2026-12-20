import { beforeEach, describe, expect, it, vi } from 'vitest';

// AIV-P2-163, scenario "Values never leave the database": a failed save of the candidate's answers logs the error's
// type only and returns no text, whatever the error says. The save itself is proven against PostgreSQL in
// tests/integration/src/request-questions.test.ts.
const portal = vi.hoisted(() => ({ saveAnswers: vi.fn() }));
const log = vi.hoisted(() => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/server/portal', () => ({ getPortal: () => portal, getPortalUploads: () => null }));
vi.mock('@/server/githubProof', () => ({ authorizeGitHub: vi.fn(), githubSettings: () => null }));
vi.mock('./limit.ts', () => ({ portalAllowed: async () => true }));
vi.mock('@credalent/observability', () => ({ log }));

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
  it('passes the question answers to the portal with the item answers', async () => {
    portal.saveAnswers.mockResolvedValue('saved');
    expect(await saveAnswers(TOKEN, { answers: [], send: false, questions: [question] })).toBe('saved');
    expect(portal.saveAnswers).toHaveBeenCalledWith(TOKEN, [], false, undefined, [question]);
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
