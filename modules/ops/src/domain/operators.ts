// The operator team's rules (AIV-P2-198, ADR-029 points 1 to 4). Pure: no I/O; the caller passes the time.
import { z } from 'zod';
import type { OperatorRole } from './permissions.ts';

const configuredEmails = z
  .string()
  .transform((value) => value.split(',').map((email) => email.trim().toLowerCase()))
  .pipe(z.array(z.email()).min(1));
/**
 * PLATFORM_OPERATOR_EMAILS as the web app and the worker read it (ADR-012 point 1): comma-separated, compared lower-case
 * with the identity user's email. Nobody when unset or empty; null when it is invalid, which the caller logs without
 * its value and treats as nobody (fails closed).
 */
export function operatorEmailsOf(value: string | undefined): ReadonlySet<string> | null {
  if (!value?.trim()) return new Set();
  const parsed = configuredEmails.safeParse(value);
  return parsed.success ? new Set(parsed.data) : null;
}

/** One person on the operator team as stored. `lastDay` is a UTC calendar day (`2027-01-31`). */
export type Operator = {
  id: string;
  email: string;
  userId: string | null;
  role: OperatorRole;
  /** Made at a sign-in for an Owner named in configuration: it gives no access once the email leaves the list. */
  fromConfig: boolean;
  paused: boolean;
  lastDay: string | null;
  mfaAt: Date | null;
};

/** Never fewer active Owners than this (ADR-029 point 4). */
export const MIN_OWNERS = 2;

/** The UTC calendar day of a time, as a last day is stored (`2027-01-31`). */
export const utcDay = (at: Date) => at.toISOString().slice(0, 10);

/** The role the operator holds at `now`, or null when paused or past their last day: access works through that day. */
export const activeRole = (operator: Pick<Operator, 'role' | 'paused' | 'lastDay'>, now: Date): OperatorRole | null =>
  operator.paused || (operator.lastDay !== null && utcDay(now) > operator.lastDay) ? null : operator.role;

/**
 * The role the row's person holds at `now`, as `roleOf` answers it: nobody without a configured list, an Owner while the
 * list names them, nothing from a configured Owner's left-over row, else the row's role unless paused or ended.
 */
export const teamRole = (
  row: Pick<Operator, 'email' | 'role' | 'paused' | 'lastDay' | 'fromConfig'>,
  configured: ReadonlySet<string>,
  now: Date,
): OperatorRole | null =>
  configured.size === 0 ? null : configured.has(row.email) ? 'owner' : row.fromConfig ? null : activeRole(row, now);

/**
 * Whether the row counts towards the two Owners: an Owner added to the team who is not paused (an Owner has no last
 * day). A configured Owner's own row does not: the configuration counts them, and only while it lists them.
 */
export const isActiveOwner = (operator: Pick<Operator, 'role' | 'paused' | 'fromConfig'>): boolean =>
  operator.role === 'owner' && !operator.paused && !operator.fromConfig;

const MESSAGES = {
  already_on_team: 'This person is already on the team.',
  not_found: 'This person is no longer on the team.',
  configured_owner: 'An owner named in configuration cannot be changed here.',
  owner_no_last_day: 'An owner has no last day.',
  two_owners: 'There must always be two owners.',
  unchanged: 'Nothing would change.',
  role_refused: 'Your role may not change the team.',
  self: 'Nobody changes their own role, pauses or removes themselves.',
  owner_only: 'Only an owner acts on an owner.',
  second_person: 'A second person must agree to this.',
  invitation_invalid: 'This invitation is no longer valid.',
  invitation_email: 'This invitation was sent to another email address.',
  second_factor: 'Joining the team needs two-step sign-in.',
  hand_over_first: 'First hand over the work this person holds.',
  receiver_gone: 'The person chosen to take the work can no longer take it.',
  invitation_expired: 'This owner invitation ran out. Ask a second person again.',
  already_invited: 'This address holds an open invitation on other terms. Take it back first.',
  last_day_past: 'A last day is today or later.',
  signed_out_unrecorded: 'The person was signed out everywhere, but the record of it could not be written.',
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
