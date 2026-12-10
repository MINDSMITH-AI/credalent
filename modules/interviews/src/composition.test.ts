import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { newToken } from './composition.ts';

describe('a signed link token (AIV-P1-199, AIV-P2-055)', () => {
  it('is 32 random bytes, URL-safe, and only its SHA-256 hex is kept', () => {
    const { token, hash } = newToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(hash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(newToken().token).not.toBe(token);
  });
});
