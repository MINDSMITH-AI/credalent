import { describe, expect, it, vi } from 'vitest';
import ImportPage from './page.tsx';

// AIV-P1-267: only admins and recruiters add CVs; a granted hiring owner or interviewer gets the 403 page.
const loadAddCvs = vi.fn(async () => null);
vi.mock('../loadJob.ts', () => ({ loadJob: async () => ({ canImport: false }) }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
}));
vi.mock('@/features/import/services/loadAddCvs.ts', () => ({ loadAddCvs: () => loadAddCvs() }));
vi.mock('@/features/channels/services/loadChannels.ts', () => ({ loadChannels: vi.fn() }));
vi.mock('@/features/outlook/services/loadJobOutlook.ts', () => ({ loadJobOutlook: vi.fn() }));
vi.mock('@/features/application-links/server.ts', () => ({ loadSourceCounts: vi.fn() }));
vi.mock('@/server/env', () => ({ env: vi.fn() }));
vi.mock('@/server/flags', () => ({ pilotMode: () => false }));
vi.mock('../metadata.ts', () => ({ jobPageMetadata: () => vi.fn() }));
vi.mock('./ImportClient.tsx', () => ({ ImportClient: () => null }));

describe('the Add CVs page (server)', () => {
  // SAFETY: mutation check: removed `if (!loaded.canImport) forbidden();` from the import page -> this test failed
  it('a member who cannot add CVs gets the 403 page before anything is read', async () => {
    await expect(ImportPage({ params: Promise.resolve({ jobId: 'j1' }) } as never)).rejects.toThrow('403');
    expect(loadAddCvs).not.toHaveBeenCalled();
  });
});
