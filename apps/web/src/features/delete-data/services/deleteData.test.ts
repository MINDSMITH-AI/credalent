import { createDeleteLinks } from '@credalent/notifications/composition';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestDataDeletion } from './deleteData.ts';

// AIV-P2-090, AIV-P1-408: the delete-data page's code form. The signature is real; the database write is replaced (its
// code check, RLS and audit are proven against PostgreSQL in tests/integration/src/candidates.test.ts). Synthetic ids.
const KEYS = `1:${Buffer.from('test-only-not-a-secret-32-bytes!').toString('base64')}`;
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const SARA = '0190d4a2-0000-7000-9000-0000000000aa';
const confirm = vi.hoisted(() => vi.fn());
vi.mock('@/server/notifications', () => ({ getDeleteLinks: () => createDeleteLinks(KEYS) }));
vi.mock('@/server/people', () => ({ confirmCandidateDeletion: confirm, openCandidateDeletion: vi.fn() }));
vi.mock('./limit.ts', () => ({ deleteDataAllowed: async () => true }));
vi.mock('next/navigation', () => ({ unstable_rethrow: () => {} }));

beforeEach(() => vi.clearAllMocks());

describe('requestDataDeletion', () => {
  const token = createDeleteLinks(KEYS).token(W1, SARA);

  it('Scenario: The code creates the request: recorded for her, in her workspace', async () => {
    confirm.mockResolvedValueOnce('recorded');
    expect(await requestDataDeletion(token, ' 123456 ')).toBe('recorded');
    expect(confirm).toHaveBeenCalledWith(W1, SARA, '123456');
  });

  it('a wrong, expired or locked code is said so; a malformed one never reaches the store', async () => {
    confirm.mockResolvedValueOnce('wrong').mockResolvedValueOnce('expired').mockResolvedValueOnce('locked');
    expect(await requestDataDeletion(token, '000000')).toBe('wrong');
    expect(await requestDataDeletion(token, '000000')).toBe('codeExpired');
    expect(await requestDataDeletion(token, '000000')).toBe('locked');
    expect(await requestDataDeletion(token, 'abc')).toBe('wrong');
    expect(confirm).toHaveBeenCalledTimes(3);
  });

  it('Scenario: A tampered link is refused and records nothing', async () => {
    const changed = (token[5] === 'A' ? 'B' : 'A').padStart(6, token.slice(0, 5)) + token.slice(6);
    // SAFETY: mutation check: skip the signature check in verifyDeleteLink -> this test failed (confirm was called)
    expect(await requestDataDeletion(changed, '123456')).toBe('invalid');
    expect(await requestDataDeletion('not-a-token', '123456')).toBe('invalid');
    // An AIV-P2-090 link (ids and HMAC only, 86 characters) is refused like an expired one.
    expect(await requestDataDeletion('A'.repeat(86), '123456')).toBe('invalid');
    expect(confirm).not.toHaveBeenCalled();
  });
});
