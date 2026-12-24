import { describe, expect, it, vi } from 'vitest';
import AuditPage from './page.tsx';

// AIV-P2-054: an empty or malformed filter leaves the URL, so no name or email stays in it.
const PIA_ID = '0190d4a2-0000-7000-8000-00000000ffff';
vi.mock('@/server/operator', () => ({ platformOperator: async () => ({}), listPlatformAudit: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));

describe('the platform audit log page (server)', () => {
  it('redirects to the canonical address without an empty action or an email as the operator', async () => {
    const searchParams = Promise.resolve({ action: '', actor: 'pia.platform@example.com', target: PIA_ID });
    await expect(AuditPage({ searchParams, params: Promise.resolve({}) })).rejects.toThrow(
      new RegExp(`^NEXT_REDIRECT;/ops/audit\\?target=${PIA_ID}$`),
    );
  });
});
