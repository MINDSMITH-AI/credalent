import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import { createVault } from './vault.ts';

const KEY = Buffer.alloc(32, 7).toString('base64');
const schema = z.strictObject({ userId: z.string() });
const vault = createVault(KEY, { seal: 'test seal', state: 'test state' }, schema);

describe('the vault (AIV-P2-173)', () => {
  // SAFETY: mutation check: seal returned its input -> this test failed
  it('seals a value that only the same key and label open', () => {
    const sealed = vault.seal('refresh-token-value');
    expect(sealed).not.toContain('refresh-token-value');
    expect(vault.seal('refresh-token-value')).not.toBe(sealed);
    expect(vault.open(sealed)).toBe('refresh-token-value');
    expect(createVault(KEY, { seal: 'other', state: 'test state' }, schema).open(sealed)).toBeNull();
    const [version, iv, tag, body] = sealed.split('.');
    const changed = Buffer.from(body ?? '', 'base64');
    changed[0] = (changed[0] ?? 0) ^ 1;
    expect(vault.open([version, iv, tag, changed.toString('base64')].join('.'))).toBeNull();
    expect(vault.open('not sealed')).toBeNull();
  });

  // SAFETY: mutation check: dropped the timingSafeEqual refusal in read -> this test failed
  it('reads only a state it signed', () => {
    const signed = vault.sign({ userId: 'u1' });
    expect(vault.read(signed)).toEqual({ userId: 'u1' });
    const forged = Buffer.from(JSON.stringify({ userId: 'u2' })).toString('base64url');
    expect(vault.read(`${forged}.${signed.split('.')[1]}`)).toBeNull();
    expect(vault.read('')).toBeNull();
  });

  it('refuses a key that is not 32 bytes', () => {
    expect(() => createVault('c2hvcnQ=', { seal: 'a', state: 'b' }, schema)).toThrow('32 bytes');
  });
});
