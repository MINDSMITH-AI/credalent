import { describe, expect, it } from 'vitest';
import { LINK_CODE_ATTEMPTS, LINK_CODE_TTL_MS, linkCodeHash, redeemable } from './linkCode.ts';

// AIV-P1-409: when a typed code redeems a waiting link. Synthetic ids only.
const ACCOUNT = '0190d4a2-0000-7000-8000-000000000301';
const ISSUED = new Date('2026-12-08T09:00:00.000Z');
const row = {
  codeHash: linkCodeHash(ACCOUNT, '123456'),
  expiresAt: new Date(ISSUED.getTime() + LINK_CODE_TTL_MS),
  attempts: 0,
  usedAt: null,
};
const at = (minutes: number) => new Date(ISSUED.getTime() + minutes * 60_000);

describe('a link code', () => {
  it('redeems with the right code within 15 minutes, and not with another', () => {
    expect(redeemable(row, linkCodeHash(ACCOUNT, '123456'), at(14))).toBe('ok');
    expect(redeemable(row, linkCodeHash(ACCOUNT, '123457'), at(14))).toBe('wrong');
  });

  // SAFETY: mutation check: removed the expiresAt comparison from redeemable -> this test failed
  it('is expired from 15 minutes on, once used, and after five wrong tries', () => {
    const right = linkCodeHash(ACCOUNT, '123456');
    expect(redeemable(row, right, at(15))).toBe('expired');
    expect(redeemable({ ...row, usedAt: at(1) }, right, at(2))).toBe('expired');
    expect(redeemable({ ...row, attempts: LINK_CODE_ATTEMPTS - 1 }, right, at(2))).toBe('ok');
    expect(redeemable({ ...row, attempts: LINK_CODE_ATTEMPTS }, right, at(2))).toBe('expired');
  });

  it('is salted with the account: the same code hashes apart for another account', () => {
    expect(linkCodeHash('0190d4a2-0000-7000-8000-000000000302', '123456')).not.toBe(row.codeHash);
  });
});
