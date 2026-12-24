import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPortalPreview } from './loadPortal.ts';

// AIV-P1-038: "See what they will see". Who may read the request at all is the evidence module's rule
// (tests/integration/src/evidence-requests.test.ts). Synthetic ids only.
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const OTHER_JOB = '0190d4a2-0000-7000-9000-000000001032';
const REQUEST = '0190d4a2-0000-7000-8000-0000000000d1';
const getRequest = vi.fn();
const previewOf = vi.fn(async () => ({ items: [] }));
vi.mock('@/server/evidence', () => ({ getEvidence: () => ({ getRequest }) }));
vi.mock('@/server/portal', () => ({ getPortal: () => ({ previewOf }) }));
vi.mock('@/server/workspace', () => ({
  getWorkspaces: vi.fn(),
  inActiveWorkspace: async (fn: (c: object) => unknown) => ({ value: await fn({ tx: {} }) }),
}));
vi.mock('./limit.ts', () => ({ portalAllowed: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

describe('loadPortalPreview', () => {
  // SAFETY: mutation check: dropped `request?.jobId === jobId` from loadPortalPreview -> this test failed
  it('a request of another job, of another workspace or with a malformed id is not found', async () => {
    getRequest.mockResolvedValue({ id: REQUEST, jobId: JOB });
    expect(await loadPortalPreview(OTHER_JOB, REQUEST)).toBe('notFound');
    // Another workspace's request reads as none at all (row-level security).
    getRequest.mockResolvedValue(null);
    expect(await loadPortalPreview(JOB, REQUEST)).toBe('notFound');
    expect(await loadPortalPreview(JOB, 'not-an-id')).toBe('notFound');
    expect(previewOf).not.toHaveBeenCalled();
    getRequest.mockResolvedValue({ id: REQUEST, jobId: JOB });
    expect(await loadPortalPreview(JOB, REQUEST)).toEqual({ items: [] });
  });
});
