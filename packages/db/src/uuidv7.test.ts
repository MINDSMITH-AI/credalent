import { describe, expect, it } from 'vitest';
import { uuidv7 } from './uuidv7.ts';

describe('uuidv7', () => {
  it('encodes the time in the first 48 bits, with version 7 and the RFC variant, every time', () => {
    for (let i = 0; i < 100; i++)
      expect(uuidv7(0x0190d4a2b3c4)).toMatch(/^0190d4a2-b3c4-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('two ids made in the same millisecond differ', () => {
    expect(uuidv7(1_000)).not.toBe(uuidv7(1_000));
  });

  // SAFETY: mutation check: left the 12 bits after the time random -> this test failed
  it('ids made in the same millisecond sort in the order they were made', () => {
    const ids = Array.from({ length: 2000 }, () => uuidv7(5_000));
    expect(ids.toSorted()).toEqual(ids);
    expect(new Set(ids).size).toBe(2000);
  });

  it('sorts by creation time', () => {
    expect(uuidv7(1_000) < uuidv7(2_000)).toBe(true);
  });

  it.each([-1, 2 ** 48, 1.5, Number.NaN])('rejects a time outside 48 bits: %s', (now) => {
    expect(() => uuidv7(now)).toThrow(RangeError);
  });
});
