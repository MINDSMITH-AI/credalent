import { JOB_SCOPED_ROLES } from './permissions.ts';
import { WorkspaceError, type AssignableRole, type Role } from './workspace.ts';

// An invitation to join a workspace with a role (AIV-P1-003, ADR-009). Hiring owners and interviewers are invited to
// named jobs or to all of a client's jobs; admins and recruiters get the whole workspace.

/** How the link reached the invitee (AIV-P1-205): Credalent emailed it, or the admin copied it to send themselves. */
export const INVITATION_CHANNELS = ['email', 'link'] as const;
export type InvitationChannel = (typeof INVITATION_CHANNELS)[number];

export type Invitation = {
  id: string;
  email: string;
  /** The invitee's name as the inviter typed it, such as "Huda Client" (AIV-P1-280); null when none was given. */
  name: string | null;
  /** Never `owner` (ADR-029 point 10). */
  role: AssignableRole;
  /** The job title shown in the app, such as "CPO, Payments"; null when none was given. */
  title: string | null;
  jobIds: string[];
  clientIds: string[];
  /** The group the invitee joins as they accept (AIV-P2-216); null for none. */
  groupId: string | null;
  channel: InvitationChannel;
  /** The inviter's own words to the invitee (AIV-P2-209), plain text; null when none. Never in a log or an audit value. */
  words: string | null;
  invitedBy: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

/** The most people one "Add people" send invites, and the longest "few words" (AIV-P2-209). */
export const INVITATIONS_MAX = 20;
export const INVITATION_WORDS_MAX = 500;

export type InvitationState = 'open' | 'expired' | 'revoked' | 'accepted';

export const invitationState = (invitation: Invitation, now: Date): InvitationState => {
  if (invitation.acceptedAt) return 'accepted';
  if (invitation.revokedAt) return 'revoked';
  return invitation.expiresAt <= now ? 'expired' : 'open';
};

/** `days` is the workspace's `invitationDays` setting (AIV-P1-051, default 7) in force when the invitation is sent. */
export const invitationExpiry = (now: Date, days: number) => new Date(now.getTime() + days * 86_400_000);

/**
 * Hiring owners and interviewers need at least one job or client; admins and recruiters see every job, so they get
 * none. Mirrored by `invitation_access_check`.
 */
export function assertAccessFitsRole(role: Role, access: { jobIds: string[]; clientIds: string[] }): void {
  const named = access.jobIds.length + access.clientIds.length > 0;
  if (JOB_SCOPED_ROLES.includes(role) && !named) throw new WorkspaceError('jobs_required');
  if (!JOB_SCOPED_ROLES.includes(role) && named) throw new WorkspaceError('jobs_not_allowed');
}

/**
 * An invitation for one job's hiring owner, as "Invite a hiring owner" makes it (AIV-P1-280): role hiring owner, that
 * job and nothing else. The job header shows it and its recruiter may make it a new link; a wider one is the admin's.
 */
export const invitesOwnerOf = (invitation: Pick<Invitation, 'role' | 'jobIds' | 'clientIds'>, jobId: string) =>
  invitation.role === 'hiring_owner' &&
  invitation.clientIds.length === 0 &&
  invitation.jobIds.length === 1 &&
  invitation.jobIds[0] === jobId;

/**
 * An invitation for an interviewer who may see this job and no client's jobs (AIV-P1-281, "Invite a guest interviewer").
 * It may name other jobs too; whether it is still open is the caller's (`invitationState`).
 */
export const invitesGuestOf = (invitation: Pick<Invitation, 'role' | 'jobIds' | 'clientIds'>, jobId: string) =>
  invitation.role === 'interviewer' && invitation.clientIds.length === 0 && invitation.jobIds.includes(jobId);
