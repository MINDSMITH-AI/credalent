import { describe, expect, it } from 'vitest';
import { checkCode, deletionCodeHash, issued, onOpen } from './deletionCode.ts';

// AIV-P1-408: the code that confirms a "Delete my data" request, with an injected clock. Synthetic ids.
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const CARA = '0190d4a2-0000-7000-9000-0000000000cc';
const T0 = new Date('2026-12-08T09:00:00Z');
const plus = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);
const right = deletionCodeHash(W1, CARA, '123456');
const wrong = deletionCodeHash(W1, CARA, '654321');

describe('deletion code', () => {
  it('binds the hash to the workspace and candidate, and never stores the code itself', () => {
    expect(right).toMatch(/^[0-9a-f]{64}$/);
    expect(right).not.toContain('123456');
    expect(deletionCodeHash(W1, '0190d4a2-0000-7000-9000-0000000000dd', '123456')).not.toBe(right);
  });

  it('Scenario: A fresh link asks for confirmation: a new code once, then none while it is live', () => {
    expect(onOpen(null, T0)).toBe('issue');
    expect(onOpen(issued(right, T0), plus(14))).toBe('pending');
    expect(onOpen(issued(right, T0), plus(15))).toBe('issue');
  });

  it('Scenario: The code creates the request: the right code within 15 minutes', () => {
    expect(checkCode(issued(right, T0), right, plus(14)).outcome).toBe('right');
  });

  it('an expired or missing code is refused', () => {
    expect(checkCode(issued(right, T0), right, plus(15)).outcome).toBe('expired');
    expect(checkCode(null, right, T0).outcome).toBe('expired');
  });

  it('Scenario: A wrong code is rate limited: the fifth wrong code locks for 15 minutes, even for the right code', () => {
    let row = issued(right, T0);
    for (let i = 1; i <= 4; i++) {
      const check = checkCode(row, wrong, plus(1));
      expect(check).toEqual({ outcome: 'wrong', update: { failedAttempts: i, lockedUntil: null } });
      row = { ...row, ...check.update };
    }
    const fifth = checkCode(row, wrong, plus(2));
    expect(fifth).toEqual({ outcome: 'locked', update: { failedAttempts: 0, lockedUntil: plus(17) } });
    row = { ...row, ...fifth.update };
    expect(checkCode(row, right, plus(16)).outcome).toBe('locked');
    expect(onOpen(row, plus(16))).toBe('locked');
    // After the lock, opening the link again gives a fresh code and fresh tries.
    expect(onOpen(row, plus(17))).toBe('issue');
  });
});
