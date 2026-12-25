import { EvidenceError } from '@credalent/evidence';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveContradiction } from './resolveContradiction.ts';

// AIV-P2-063: the "Resolve contradiction" action. Evidence is replaced; its roles, the audit entry and row-level
// security are proven against PostgreSQL in tests/integration/src/evidence-corroboration.test.ts.
const ID = '0190d4a2-0000-7000-8000-0000000c0001';
const ITEM = '0190d4a2-0000-7000-8000-0000000c0002';
const input = { comparisonId: ID, standingItemId: ITEM, note: ' The history shows it. ', limit: 'Not the design.' };
const ctx = {};
const evidence = vi.hoisted(() => ({ resolveContradiction: vi.fn() }));
const logged = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => evidence }));
vi.mock('@credalent/observability', () => ({ log: logged }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: object) => unknown) => ({ value: await fn(ctx) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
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

beforeEach(() => vi.clearAllMocks());

describe('the "Resolve contradiction" action', () => {
  it('records the choice with the trimmed reason and logs the comparison id only', async () => {
    expect(await resolveContradiction(input)).toEqual({ ok: true });
    expect(evidence.resolveContradiction).toHaveBeenCalledWith(ctx, ID, {
      standingItemId: ITEM,
      note: 'The history shows it.',
      limit: 'Not the design.',
    });
    // SAFETY: mutation check: added the note to the log line -> this test failed
    expect(JSON.stringify(logged.info.mock.calls)).not.toContain('history');
  });

  it.each([
    { ...input, comparisonId: 'nope' },
    { ...input, standingItemId: 'nope' },
    { ...input, note: '  ' },
    { ...input, limit: '' },
    { ...input, candidateName: 'Maria Santos' },
  ])('refuses %o before any write', async (bad) => {
    expect(await resolveContradiction(bad)).toEqual({ ok: false });
    expect(evidence.resolveContradiction).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `if (error instanceof ForbiddenError) forbidden()` -> this test failed
  it('a hiring owner or interviewer, refused by evidence, gets the 403 page', async () => {
    evidence.resolveContradiction.mockRejectedValueOnce(new ForbiddenError());
    await expect(resolveContradiction(input)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  it("another workspace's comparison is not found", async () => {
    evidence.resolveContradiction.mockRejectedValueOnce(new EvidenceError('comparison_not_found'));
    await expect(resolveContradiction(input)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
  });
});
