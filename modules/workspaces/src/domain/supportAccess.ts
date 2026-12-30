// Time-limited support access to one workspace (AIV-P5-060, ADR-030). Pure: asked by an operator, answered by an admin
// of the workspace, ended by either or by the clock.
import { z } from 'zod';

/** `requested` waits for an admin; `approved` is the grant. The rest are over. */
export const SUPPORT_ACCESS_STATUSES = ['requested', 'approved', 'refused', 'ended', 'lapsed'] as const;
export type SupportAccessStatus = (typeof SUPPORT_ACCESS_STATUSES)[number];

/** How long a request waits, and how long a grant lasts from its approval (ADR-030 points 2 and 4). */
export const SUPPORT_ACCESS_HOURS = 24;

/** The parts of a workspace's setup support may open, one audited read each (ADR-030 point 3). */
export const SUPPORT_SECTIONS = [
  'settings',
  'members',
  'invitations',
  'jobs',
  'guides',
  'integrations',
  'emails',
  'errors',
] as const;
export type SupportSection = (typeof SUPPORT_SECTIONS)[number];
export const hoursFrom = (at: Date) => new Date(at.getTime() + SUPPORT_ACCESS_HOURS * 60 * 60_000);

export const SUPPORT_REASON_MAX = 500;
/** What the operator tells the admin. The admin reads it on screen and in the email, never in a URL or a subject. */
export const supportReasonSchema = z.string().trim().min(1).max(SUPPORT_REASON_MAX);

export type SupportAccess = {
  id: string;
  workspaceId: string;
  operatorId: string;
  reason: string;
  /** The support request it was asked from, when it was (an opaque id of the support module). */
  supportRequestId: string | null;
  status: SupportAccessStatus;
  requestedAt: Date;
  /** While `requested`, when it lapses; once `approved`, when the grant ends by itself. */
  expiresAt: Date;
  answeredBy: string | null;
  answeredAt: Date | null;
  /** Who ended it; null when the clock did. */
  endedBy: string | null;
  endedAt: Date | null;
};

export type SupportAccessErrorCode =
  | 'reason_required'
  | 'not_found'
  | 'not_open'
  | 'already_open'
  | 'not_available'
  | 'no_admin'
  | 'operator_cannot_answer';

export class SupportAccessError extends Error {
  readonly code: SupportAccessErrorCode;
  constructor(code: SupportAccessErrorCode) {
    super(code);
    this.name = 'SupportAccessError';
    this.code = code;
  }
}

/** Open: waiting or granted, and its time has not come. At `expiresAt` itself it is over. */
export const isOpen = (access: Pick<SupportAccess, 'status' | 'expiresAt'>, now: Date) =>
  (access.status === 'requested' || access.status === 'approved') && now < access.expiresAt;

/** The request as it stands at `now`, whether or not the end the clock brought has been written down yet. */
export function asOf<A extends SupportAccess>(access: A, now: Date): A {
  if (isOpen(access, now) || (access.status !== 'requested' && access.status !== 'approved')) return access;
  return access.status === 'requested'
    ? { ...access, status: 'lapsed' }
    : { ...access, status: 'ended', endedAt: access.expiresAt };
}
