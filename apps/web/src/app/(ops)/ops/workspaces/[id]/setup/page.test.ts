import { SupportAccessError } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import SupportSetupPage from './page.tsx';

// AIV-P5-083: without the operator's own grant in force the page is a 403. The grant check itself is
// tests/integration/src/support-access.test.ts.
const supportSetup = vi.hoisted(() => vi.fn());
vi.mock('@/server/operator', () => ({
  platformOperator: async () => ({}),
  getWorkspaceFacts: async (id: string) => ({ id, name: 'Gulf Talent Partners' }),
  supportSetup,
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('404');
  },
  forbidden: () => {
    throw new Error('403');
  },
}));

const id = '0190d4a2-0000-7000-8000-00000000d001';
const open = (query: Record<string, string> = {}) =>
  SupportSetupPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(query) });

describe('the setup page', () => {
  it('is a 403 without a grant, and opens settings for a section it does not know', async () => {
    supportSetup.mockRejectedValueOnce(new SupportAccessError('not_open'));
    await expect(open({ section: 'candidates' })).rejects.toThrow('403');
    expect(supportSetup).toHaveBeenCalledWith(id, 'settings');
    supportSetup.mockRejectedValueOnce(new Error('database down'));
    await expect(open()).rejects.toThrow('database down');
  });
});
