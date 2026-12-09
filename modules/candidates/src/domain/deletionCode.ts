import { createHash } from 'node:crypto';

// The one-time code that confirms a "Delete my data" request (AIV-P1-408): opening the signed link emails a code to the
// address on file, and only that code creates the request, so a forwarded email cannot. Pure rules: no I/O.

export const DELETION_CODE_MINUTES = 15;
/** The fifth wrong code in a row locks the candidate's confirmation for `DELETION_LOCK_MINUTES`. */
export const DELETION_CODE_TRIES = 5;
export const DELETION_LOCK_MINUTES = 15;

const MINUTE = 60_000;

export type DeletionConfirmation = {
  codeHash: string;
  expiresAt: Date;
  failedAttempts: number;
  lockedUntil: Date | null;
};

/** SHA-256 of the code bound to its workspace and candidate: the only form a code is stored in. */
export const deletionCodeHash = (workspaceId: string, candidateId: string, code: string): string =>
  createHash('sha256').update(`${workspaceId}:${candidateId}:${code}`).digest('hex');

/** What opening the link does: email a new code, or not while one is live (mail scanners open links too) or locked. */
export function onOpen(row: DeletionConfirmation | null, now: Date): 'issue' | 'pending' | 'locked' {
  if (row?.lockedUntil && row.lockedUntil > now) return 'locked';
  return row && row.expiresAt > now ? 'pending' : 'issue';
}

/** The new row for a freshly issued code: 15 minutes, no wrong tries, no lock. */
export const issued = (codeHash: string, now: Date): DeletionConfirmation => ({
  codeHash,
  expiresAt: new Date(now.getTime() + DELETION_CODE_MINUTES * MINUTE),
  failedAttempts: 0,
  lockedUntil: null,
});

export type CodeCheck =
  | { outcome: 'right' | 'expired' | 'locked'; update?: undefined }
  | { outcome: 'wrong' | 'locked'; update: Pick<DeletionConfirmation, 'failedAttempts' | 'lockedUntil'> };

/**
 * Checks an entered code: a locked confirmation refuses even the right code; a wrong one counts, and the fifth in a row
 * locks for 15 minutes (the count starts again after it).
 */
export function checkCode(row: DeletionConfirmation | null, codeHash: string, now: Date): CodeCheck {
  if (!row) return { outcome: 'expired' };
  // SAFETY: mutation check: lock check removed -> deletionCode.test.ts "Scenario: A wrong code is rate limited" failed
  if (row.lockedUntil && row.lockedUntil > now) return { outcome: 'locked' };
  if (row.expiresAt <= now) return { outcome: 'expired' };
  if (row.codeHash === codeHash) return { outcome: 'right' };
  const failed = row.failedAttempts + 1;
  return failed >= DELETION_CODE_TRIES
    ? {
        outcome: 'locked',
        update: { failedAttempts: 0, lockedUntil: new Date(now.getTime() + DELETION_LOCK_MINUTES * MINUTE) },
      }
    : { outcome: 'wrong', update: { failedAttempts: failed, lockedUntil: null } };
}
