import { describe, expect, it, vi } from 'vitest';
import AuditPage from './page.tsx';

// AIV-P2-054: an empty or malformed filter leaves the URL, so no name or email stays in it.
const PIA_ID = '0190d4a2-0000-7000-8000-00000000ffff';
const listed = vi.hoisted(() => vi.fn(async () => ({ rows: [{ id: 'e1' }], nextCursor: 'e1', operators: [] })));
vi.mock('@/server/operator', () => ({ platformOperator: async () => ({}), listPlatformAudit: listed }));
vi.mock('@/features/shell/components/RootIntl.tsx', () => ({ RootIntl: () => null }));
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

describe('a day that cannot be read', () => {
  it('stays in the form, and no entry is listed as if it were filtered', async () => {
    const searchParams = Promise.resolve({ from: '31/13/2026' });
    const page = await AuditPage({ searchParams, params: Promise.resolve({}) });
    // Fragment > [header, RootIntl > AuditLog]
    const log = page.props.children[1].props.children;
    expect(log.props.filters.invalid).toEqual({ from: '31/13/2026' });
    expect(log.props.table).toMatchObject({ rows: [], nextHref: null });
  });
});

describe('text in a date field that is not written like a day', () => {
  it.each(['pia.platform@example.com', 'Pia Platform', '1 December 2026 and much more text'])(
    'leaves the address: %s',
    async (from) => {
      await expect(AuditPage({ searchParams: Promise.resolve({ from }), params: Promise.resolve({}) })).rejects.toThrow(
        /^NEXT_REDIRECT;\/ops\/audit\?from=invalid$/,
      );
    },
  );
});
