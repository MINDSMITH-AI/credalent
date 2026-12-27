import type { Member } from './workspace.ts';

// Handing the workspace over (ADR-029 point 10, AIV-P2-206): the owner asks one admin, who must say yes; then the two
// swap roles, and the old owner can undo it for 7 days. One request per workspace; its history is the audit log.

/** `asked`: waiting for the admin. `accepted`: the roles were swapped. `ended`: the asked admin was removed or demoted. */
export const HAND_OVER_STATUSES = ['asked', 'accepted', 'ended'] as const;
export type HandOver = {
  fromUserId: string;
  toUserId: string;
  status: (typeof HAND_OVER_STATUSES)[number];
  acceptedAt: Date | null;
};

export const UNDO_DAYS = 7;
/** The first moment the old owner can no longer undo. */
export const undoEnds = (acceptedAt: Date) => new Date(acceptedAt.getTime() + UNDO_DAYS * 86_400_000);

const roleOf = (members: Member[], userId: string) =>
  members.find((m) => m.userId === userId && m.status === 'active')?.role;

/** The asked admin may say yes while the asker is still the owner and they are still an admin. */
export const canAccept = (handOver: HandOver | null, members: Member[], userId: string): handOver is HandOver =>
  handOver?.status === 'asked' &&
  handOver.toUserId === userId &&
  roleOf(members, handOver.fromUserId) === 'owner' &&
  roleOf(members, userId) === 'admin';

/**
 * A hand-over the old owner can still undo: accepted less than 7 days ago, the old owner still an admin and the new one
 * still the owner. While it is, the new owner asks nobody else, and nobody demotes or removes the old owner, so
 * "You can undo this for 7 days" stays true (the old owner may give the undo up).
 */
export const undoOpen = (handOver: HandOver | null, members: Member[], now: Date): handOver is HandOver =>
  !!handOver && canUndo(handOver, members, handOver.fromUserId, now);

/** The old owner may take it back for 7 days, while they are still an admin and the new owner still the owner. */
export const canUndo = (
  handOver: HandOver | null,
  members: Member[],
  userId: string,
  now: Date,
): handOver is HandOver =>
  handOver?.status === 'accepted' &&
  handOver.fromUserId === userId &&
  !!handOver.acceptedAt &&
  now < undoEnds(handOver.acceptedAt) &&
  roleOf(members, userId) === 'admin' &&
  roleOf(members, handOver.toUserId) === 'owner';
