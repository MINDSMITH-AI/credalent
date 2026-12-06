import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadAnswers } from './loadAnswers.ts';

// AIV-P1-276: the "Answers to your request" read fails into its own block, never into the page. Synthetic ids only.
const fake = vi.hoisted(() => ({ workspace: vi.fn(), error: vi.fn() }));
vi.mock('@/server/workspace', () => ({ inActiveWorkspace: fake.workspace }));
vi.mock('@/server/assessment', () => ({ getAssessment: () => ({}) }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => ({}) }));
vi.mock('@/server/files', () => ({ getFiles: () => null }));
vi.mock('@/server/jobs', () => ({ getApprovedRubricReads: () => ({}) }));
vi.mock('@credalent/observability', () => ({ log: { error: fake.error } }));

afterEach(() => vi.resetAllMocks());

describe('loadAnswers', () => {
  it('Scenario Outline: failed to load: the block says so; the log holds the error type only', async () => {
    fake.workspace.mockRejectedValue(new TypeError('connection reset for Lukas Schmidt'));
    expect(await loadAnswers('p-lukas', 'j-qa')).toBe('failed');
    expect(fake.error).toHaveBeenCalledWith(
      { area: 'evidence-profile', 'error.type': 'TypeError' },
      'answers load failed',
    );
  });

  // SAFETY: mutation check: removed `unstable_rethrow` from loadAnswers -> this test failed (the 403 read 'failed')
  it("a 403 is the page's own answer, not this block's: it is rethrown", async () => {
    const forbidden = Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), {
      digest: 'NEXT_HTTP_ERROR_FALLBACK;403',
    });
    fake.workspace.mockRejectedValue(forbidden);
    await expect(loadAnswers('p-lukas', 'j-qa')).rejects.toBe(forbidden);
  });

  it('no request sent: nothing to show', async () => {
    fake.workspace.mockResolvedValue(null);
    expect(await loadAnswers('p-lukas', 'j-qa')).toBeNull();
  });
});
