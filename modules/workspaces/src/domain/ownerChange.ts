import type { Member, WorkspaceStatus } from './workspace.ts';

// An operator replacing a company's owner who has left (ADR-029 points 6 and 10, AIV-P2-205). Agreed by two operators,
// it waits 3 days in which the owner can stop it; then the worker applies it. One per workspace; its history is the
// audit log.

/** The owner it would replace, the admin who would become the owner, the two operators, and when it may be applied. */
export type OwnerChange = {
  fromUserId: string;
  toUserId: string;
  askedBy: string;
  agreedBy: string;
  applyAt: Date;
};

export const OWNER_CHANGE_WAIT_DAYS = 3;
/** The first moment the change may be applied: until then the owner can stop it. */
export const ownerChangeApplyAt = (agreedAt: Date) =>
  new Date(agreedAt.getTime() + OWNER_CHANGE_WAIT_DAYS * 86_400_000);

export const activeRole = (members: Member[], userId: string) =>
  members.find((m) => m.userId === userId && m.status === 'active')?.role;

/** The workspace's owner, if it has one. */
export const ownerOf = (members: Member[]) =>
  members.find((m) => m.status === 'active' && m.role === 'owner')?.userId ?? null;

/** Both people are who they were when it was agreed: the owner still the owner, the chosen admin still an admin. */
export const ownerChangeHolds = (change: OwnerChange, members: Member[]) =>
  activeRole(members, change.fromUserId) === 'owner' && activeRole(members, change.toUserId) === 'admin';

/** What the console reads before a change of owner: opaque ids only (ADR-029 point 7). */
export type OwnerChangeFacts = {
  status: WorkspaceStatus;
  /** Null for a workspace from before the role (ADR-029 point 10): it has no owner to replace. */
  ownerUserId: string | null;
  adminIds: string[];
  waiting: Pick<OwnerChange, 'toUserId' | 'applyAt'> | null;
  /** A hand-over was accepted less than 7 days ago and can be undone: the company can still sort it out itself. */
  undoOpen: boolean;
};

/**
 * Why `toUserId` cannot be made the owner now, or null: the one rule, for the use case under its lock and for the
 * console before it asks a second person. `canTell`: the owner's email can be sent here.
 */
export function ownerChangeRefusal(facts: OwnerChangeFacts, toUserId: string, canTell: boolean) {
  if (facts.status !== 'active') return 'status_conflict';
  // Nobody to tell and nobody who could stop it: such a workspace gets its owner from the owner data step or its first admin to join (ADR-029 point 10).
  if (!facts.ownerUserId) return 'no_owner';
  // SAFETY: the new owner is an active admin of this workspace; an id from anywhere else is not among them.
  if (!facts.adminIds.includes(toUserId)) return 'not_admin';
  // A hand-over accepted days ago can be undone by the owner before it: the company is not stuck.
  if (facts.undoOpen) return 'undo_open';
  if (facts.waiting) return 'owner_change_waiting';
  // SAFETY: the owner is told and gets the days to stop it, or nothing is stored.
  if (!canTell) return 'owner_not_told';
  return null;
}
