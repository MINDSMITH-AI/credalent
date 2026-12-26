// An invitation to the operator team (AIV-P2-202). Pure apart from the random token: the caller passes the time.
import { createHash, randomBytes } from 'node:crypto';
import type { OperatorRole } from './permissions.ts';

export type OperatorInvitation = {
  id: string;
  /** Lower-case; the verified email the invited person must sign in with. */
  email: string;
  role: OperatorRole;
  lastDay: string | null;
  /** The inviter's identity user id (opaque). */
  invitedBy: string;
  createdAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
};

/** A link works this long after it was made or sent again. */
export const INVITATION_DAYS = 7;
export const invitationExpiry = (now: Date) => new Date(now.getTime() + INVITATION_DAYS * 86_400_000);

/** Neither accepted nor taken back: it shows in the team list, expired or not, and can be sent again. */
export const invitationPending = (invitation: Pick<OperatorInvitation, 'acceptedAt' | 'revokedAt'>): boolean =>
  invitation.acceptedAt === null && invitation.revokedAt === null;

/** Whether its link can still be used at `now`: pending and inside its 7 days. */
export const invitationOpen = (
  invitation: Pick<OperatorInvitation, 'acceptedAt' | 'revokedAt' | 'expiresAt'>,
  now: Date,
): boolean => invitationPending(invitation) && invitation.expiresAt.getTime() > now.getTime();

/** Only this hash of a link's token is stored, so a database read never yields a working link. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
