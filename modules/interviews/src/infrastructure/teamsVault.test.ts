import { describe, expect, it } from 'vitest';
import { createTeamsVault } from './teamsVault.ts';

const vault = createTeamsVault(Buffer.alloc(32, 1).toString('base64'));
const other = createTeamsVault(Buffer.alloc(32, 2).toString('base64'));
const STATE = {
  purpose: 'connect' as const,
  workspaceId: '0190d4a2-0000-7000-8000-000000000001',
  userId: '0190d4a2-0000-7000-8000-0000000000a1',
  challenge: 'c',
  expiresAt: 1,
};
/** `value` with one character of its `part` (split on ".") changed. */
const tampered = (value: string, part: number) =>
  value
    .split('.')
    .map((piece, i) => (i === part ? (piece.startsWith('A') ? 'B' : 'A') + piece.slice(1) : piece))
    .join('.');

describe('the Teams refresh token at rest', () => {
  it('is sealed, opens to itself, and never seals the same way twice', () => {
    const sealed = vault.seal('refresh-token-value');
    expect(sealed).not.toContain('refresh-token-value');
    expect(vault.open(sealed)).toBe('refresh-token-value');
    expect(vault.seal('refresh-token-value')).not.toBe(sealed);
  });

  it('still opens what was sealed before the sealing moved to @credalent/db', () => {
    const stored = 'v1.QJnnlmwHTJx8/MtV.kkPaD3H0z7nmYjSGwesk5w==.wdxA+4SMkJZVQJ4N+9g9tL8y8A==';
    expect(vault.open(stored)).toBe('refresh-token-value');
  });

  it.each([1, 2, 3])('a changed part %i, or another key, is refused', (part) => {
    const sealed = vault.seal('refresh-token-value');
    expect(vault.open(tampered(sealed, part))).toBeNull();
    expect(other.open(sealed)).toBeNull();
  });

  it('a key that is not 32 bytes is refused', () => {
    expect(() => createTeamsVault('c2hvcnQ=')).toThrow('32 bytes');
  });
});

describe('the connect state', () => {
  // SAFETY: mutation check: `read` skipped the signature comparison -> this test failed (the changed state was read)
  it('reads back what this app signed; a changed one, another key or none reads as null', () => {
    const signed = vault.sign(STATE);
    expect(vault.read(signed)).toEqual(STATE);
    const forged = Buffer.from(JSON.stringify({ ...STATE, userId: STATE.workspaceId })).toString('base64url');
    expect(vault.read(`${forged}.${signed.split('.')[1]}`)).toBeNull();
    expect(vault.read(tampered(signed, 1))).toBeNull();
    expect(other.read(signed)).toBeNull();
    expect(vault.read('')).toBeNull();
  });
});
