import { createHash } from 'node:crypto';
import type { Tx } from '@credalent/db/client';
import { describe, expect, it, vi } from 'vitest';
import { apiKeyUseCases, type ApiKeyStore } from './apiKeys.ts';

const at = new Date('2026-12-23T09:00:00Z');

function setUp() {
  const store = {
    insert: vi.fn(),
    list: vi.fn(),
    revoke: vi.fn(),
    use: vi.fn().mockResolvedValue(null),
  } satisfies ApiKeyStore;
  const keys = apiKeyUseCases({
    inTransaction: (work) => work(store),
    storeFor: () => store,
    newId: () => 'key-1',
    newSecret: () => 'synthetic-secret',
    now: () => at,
  });
  return { store, keys };
}

describe('workspace API keys', () => {
  // SAFETY: mutation check: `tokenHash: key` instead of sha256(key) -> this test failed
  it('returns the key once and stores only its SHA-256', async () => {
    const { store, keys } = setUp();
    expect(await keys.create('w1', 'u1', '  Careers ATS ', { tx: {} as Tx })).toEqual({
      id: 'key-1',
      key: 'synthetic-secret',
    });
    const [row] = store.insert.mock.calls[0] ?? [];
    expect(row).toEqual({
      id: 'key-1',
      workspaceId: 'w1',
      name: 'Careers ATS',
      createdBy: 'u1',
      // sha256, base64url, as the OAuth tokens are stored.
      tokenHash: createHash('sha256').update('synthetic-secret').digest('base64url'),
      createdAt: at,
    });
    expect(JSON.stringify(row)).not.toContain('synthetic-secret');
  });

  it('looks a presented key up by the same hash it stored', async () => {
    const { store, keys } = setUp();
    await keys.create('w1', 'u1', 'Careers ATS', { tx: {} as Tx });
    await keys.resolve('synthetic-secret');
    expect(store.use).toHaveBeenCalledWith(store.insert.mock.calls[0]?.[0].tokenHash, at);
  });

  it.each(['', '   ', 'x'.repeat(81)])('refuses the name %j and stores nothing', async (name) => {
    const { store, keys } = setUp();
    await expect(keys.create('w1', 'u1', name, { tx: {} as Tx })).rejects.toThrow();
    expect(store.insert).not.toHaveBeenCalled();
  });
});
