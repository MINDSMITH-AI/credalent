import { createHash } from 'node:crypto';

// AIV-P1-409: an account whose verified email is not on the answered request's person record is linked only with the
// code emailed to the address on file. Pure rules: no I/O.

export const LINK_CODE_TTL_MS = 15 * 60 * 1000;
/** Wrong tries that spend a code: after them it reads as expired, the right code included. */
export const LINK_CODE_ATTEMPTS = 5;

/** How a link was proven: the verified email is on file, or the code sent there was entered. */
export type LinkMethod = 'email-match' | 'code';

/** SHA-256 of the code salted with the account, so one table read gives no code for another account. */
export const linkCodeHash = (accountId: string, code: string): string =>
  createHash('sha256').update(`${accountId}:${code}`).digest('base64url');

/** A code's stored state, as `redeemable` reads it. */
export type LinkCodeState = { codeHash: string; expiresAt: Date; attempts: number; usedAt: Date | null };

/** Whether `codeHash` redeems the row at `now`: `ok`, `wrong` (counts a try) or `expired` (also used or tried out). */
export function redeemable(row: LinkCodeState, codeHash: string, now: Date): 'ok' | 'wrong' | 'expired' {
  if (row.usedAt || row.attempts >= LINK_CODE_ATTEMPTS || row.expiresAt <= now) return 'expired';
  return row.codeHash === codeHash ? 'ok' : 'wrong';
}
