// The operator team's rules (AIV-P2-198, ADR-029 points 1 to 4). Pure: no I/O; the caller passes the time.
import type { OperatorRole } from './permissions.ts';

/** One person on the operator team as stored. `lastDay` is a UTC calendar day (`2027-01-31`). */
export type Operator = {
  id: string;
  email: string;
  userId: string | null;
  role: OperatorRole;
  paused: boolean;
  lastDay: string | null;
  mfaAt: Date | null;
};

/** Never fewer active Owners than this (ADR-029 point 4). */
export const MIN_OWNERS = 2;

const utcDay = (at: Date) => at.toISOString().slice(0, 10);

/** The role the operator holds at `now`, or null when paused or past their last day: access works through that day. */
export const activeRole = (operator: Pick<Operator, 'role' | 'paused' | 'lastDay'>, now: Date): OperatorRole | null =>
  operator.paused || (operator.lastDay !== null && utcDay(now) > operator.lastDay) ? null : operator.role;

/** Whether the row counts towards the two Owners: an Owner who is not paused (an Owner has no last day). */
export const isActiveOwner = (operator: Pick<Operator, 'role' | 'paused'>): boolean =>
  operator.role === 'owner' && !operator.paused;

const MESSAGES = {
  already_on_team: 'This person is already on the team.',
  not_found: 'This person is no longer on the team.',
  configured_owner: 'An owner named in configuration cannot be changed here.',
  owner_no_last_day: 'An owner has no last day.',
  two_owners: 'There must always be two owners.',
  unchanged: 'Nothing would change.',
} as const;

export type OperatorErrorCode = keyof typeof MESSAGES;

/** A refused change to the operator team. */
export class OperatorError extends Error {
  readonly code: OperatorErrorCode;
  constructor(code: OperatorErrorCode) {
    super(MESSAGES[code]);
    this.name = 'OperatorError';
    this.code = code;
  }
}
