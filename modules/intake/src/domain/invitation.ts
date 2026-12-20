// Inviting someone who applied themselves to another job (AIV-P2-023). Pure.

export const INVITATION_DAYS = 14;
export const INVITE_MESSAGE_MAX = 2000;
/** The consent line the person ticks; its words live in `packages/i18n` under this version. New words, new version. */
export const INVITATION_CONSENT_VERSION = 2;
/** How an invitation ended: the person's answer, or a newer invitation for the same job. */
export const INVITATION_ANSWERS = ['accepted', 'declined', 'replaced'] as const;
export type InvitationAnswer = (typeof INVITATION_ANSWERS)[number];

export const invitationExpiry = (at: Date) => new Date(at.getTime() + INVITATION_DAYS * 86_400_000);
