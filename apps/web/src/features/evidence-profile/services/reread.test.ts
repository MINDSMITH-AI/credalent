import { EvidenceError } from '@credalent/evidence';
import { log } from '@credalent/observability';
import { ForbiddenError } from '@credalent/workspaces';
import { revalidatePath } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { previewReread, rereadCv } from './reread.ts';

// AIV-P1-703: the preview and the confirm of "Re-read CV and links". Evidence is replaced; its rules, roles, audit and
// row-level security are proven against PostgreSQL in tests/integration/src/cv-parse.test.ts.
const target = {
  candidateId: '0190d4a2-0000-7000-8000-0000000000a1',
  jobId: '0190d4a2-0000-7000-9000-000000001031',
};
const links = { repositories: 1, profiles: 0, links: 1 };
const askedAt = new Date('2026-12-27T09:00:00.000Z');
const state = vi.hoisted(() => ({ open: false }));
const evidence = vi.hoisted(() => ({ planReread: vi.fn(), rereadCv: vi.fn() }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => evidence }));
vi.mock('@/server/workspace', () => ({
  workspaceSteps: () => async (work: (c: object) => unknown) => {
    state.open = true;
    try {
      return await work({});
    } finally {
      state.open = false;
    }
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  evidence.planReread.mockResolvedValue(async () => {
    // The file is read with no transaction open.
    expect(state.open).toBe(false);
    return links;
  });
  evidence.rereadCv.mockResolvedValue({ askedAt });
});

describe('previewReread', () => {
  it('counts the links and asks for nothing', async () => {
    expect(await previewReread(target)).toEqual({ ok: true, links });
    expect(evidence.rereadCv).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe('rereadCv', () => {
  it('asks for that CV with the links counted on the server, and logs opaque ids only', async () => {
    const info = vi.spyOn(log, 'info');
    try {
      expect(await rereadCv(target)).toEqual({ ok: true, askedAt: askedAt.toISOString() });
      expect(evidence.rereadCv).toHaveBeenCalledWith({}, target, links);
      expect(revalidatePath).toHaveBeenCalledOnce();
      expect(info.mock.calls).toEqual([[{ area: 'candidates', code: 'reread', ...target }, 'cv re-read asked']]);
    } finally {
      info.mockRestore();
    }
  });

  it('says so when nothing was new, and refreshes nothing', async () => {
    evidence.planReread.mockResolvedValue(async () => 'nothing_new');
    evidence.rereadCv.mockResolvedValue(null);
    expect(await rereadCv(target)).toEqual({ ok: true, askedAt: null });
    expect(evidence.rereadCv).toHaveBeenCalledWith({}, target, null);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('a file or a store that cannot be read is a failure, with nothing asked', async () => {
    evidence.planReread.mockResolvedValue(async () => {
      throw new Error('blob unavailable');
    });
    expect(await rereadCv(target)).toEqual({ ok: false, error: 'failed' });
    expect(evidence.rereadCv).not.toHaveBeenCalled();
  });

  it('a CV being read now is refused', async () => {
    evidence.rereadCv.mockRejectedValue(new EvidenceError('not_retryable'));
    expect(await rereadCv(target)).toEqual({ ok: false, error: 'refused' });
  });

  it('an input that is not opaque ids of one CV is refused before anything runs', async () => {
    expect(await rereadCv({ ...target, fileName: 'cv.pdf' })).toEqual({ ok: false, error: 'failed' });
    expect(evidence.planReread).not.toHaveBeenCalled();
  });
});

// SAFETY: mutation check: dropped the ForbiddenError and not_found lines of `refusal` -> every row failed ('failed', 'refused')
describe.each([
  ['a hiring owner', new ForbiddenError()],
  ['a recruiter in another workspace', new EvidenceError('not_found')],
])('%s', (_who, refusedWith) => {
  it.each([
    ['the preview', previewReread],
    ['the re-read', rereadCv],
  ])('gets the 403 page from %s', async (_what, action) => {
    evidence.planReread.mockRejectedValue(refusedWith);
    await expect(action(target)).rejects.toThrow('403');
    expect(evidence.rereadCv).not.toHaveBeenCalled();
  });
});
