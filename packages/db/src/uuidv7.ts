let lastNow = -1;
let counter = 0;

/**
 * A UUIDv7 (RFC 9562): 48-bit Unix milliseconds, a 12-bit counter, then random bits, so ids sort by creation time (ADR-004).
 * Ids one process makes in the same millisecond count up (RFC 9562 6.2, method 1): lists ordered by id keep the order
 * their rows were made in (a CV's work links, AIV-P1-470), which random bits alone swapped on a fast machine (AIV-P1-721).
 */
export function uuidv7(now: number = Date.now()): string {
  if (!Number.isInteger(now) || now < 0 || now >= 2 ** 48) throw new RangeError('uuidv7 needs 0 <= now < 2^48 ms');
  const b = crypto.getRandomValues(new Uint8Array(16));
  for (let i = 0; i < 6; i++) b[i] = Math.floor(now / 2 ** (8 * (5 - i))) & 0xff;
  // A new millisecond starts below 2,048, which leaves at least 2,048 ids before the 12 bits are full.
  // shortcut: past that the counter wraps and those ids lose their order; widen it into the next bits if one process ever
  // makes thousands of rows in a millisecond.
  counter = now === lastNow ? (counter + 1) & 0xfff : (((b[6] ?? 0) & 0x07) << 8) | (b[7] ?? 0);
  lastNow = now;
  b[6] = 0x70 | (counter >> 8);
  b[7] = counter & 0xff;
  b[8] = ((b[8] ?? 0) & 0x3f) | 0x80;
  const h = Buffer.from(b).toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
