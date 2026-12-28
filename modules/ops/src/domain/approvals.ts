// A second person's OK (AIV-P2-200, ADR-029 point 8). Pure: no I/O; the caller passes the time.
import { createHash } from 'node:crypto';
import type { OperatorAction } from './permissions.ts';

/** A request stays open this long after it was asked (ADR-029 point 8). */
export const APPROVAL_TTL_MS = 24 * 60 * 60_000;

export const expiresAt = (askedAt: Date) => new Date(askedAt.getTime() + APPROVAL_TTL_MS);

/** SHA-256 of the input as JSON with its object keys sorted, so the same values hash the same in any key order. */
export const inputHash = (input: unknown) =>
  createHash('sha256')
    .update(
      JSON.stringify(input, (_key, value: unknown) =>
        value && typeof value === 'object' && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1)))
          : value,
      ),
    )
    .digest('hex');

/** A request one operator made for an action they may not do alone. `input` is what agreeing applies, exactly. */
export type ApprovalRequest = {
  id: string;
  action: OperatorAction;
  input: unknown;
  /** Identity user ids (opaque). */
  askedBy: string;
  askedAt: Date;
  expiresAt: Date;
};

const MESSAGES = {
  same_person: 'The person who asked cannot agree to their own request.',
  role_refused: 'Your role may not agree to this.',
  asker_gone: 'The person who asked may no longer do this.',
  not_usable: 'This request can no longer be used.',
  not_asker: 'Only the person who asked can take this request back.',
} as const;

export type ApprovalErrorCode = keyof typeof MESSAGES;

/** A refused ask, agree, refuse or take back. */
export class ApprovalError extends Error {
  readonly code: ApprovalErrorCode;
  constructor(code: ApprovalErrorCode) {
    super(MESSAGES[code]);
    this.name = 'ApprovalError';
    this.code = code;
  }
}
