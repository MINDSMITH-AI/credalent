// One person in the operator team (AIV-P2-203, A-TeamPerson.dc.html). Pure: no React, no I/O (ADR-003).
import type { PlatformAction } from '@credalent/audit';
import { OPERATOR_ROLES, teamRule, type OperatorRole, type TeamActor, type TeamTarget } from '@credalent/ops';
import { z } from 'zod';

/** Whether the viewer may do something to this person: alone, only by asking a second person, or not at all. */
export type Allowed = 'yes' | 'second_person' | 'no';

/** What the viewer may do to the person, by the team rules the server applies again on every change. */
export type PersonMay = {
  /** Per role: giving them that role. Their own role is `no`: nothing would change. */
  roles: Record<OperatorRole, Allowed>;
  pause: boolean;
  signOut: boolean;
  remove: Allowed;
  /** Setting or clearing their last day; never for an Owner, who has none. */
  lastDay: boolean;
};

const allowed = (ruling: ReturnType<typeof teamRule>): Allowed =>
  'refused' in ruling ? 'no' : ruling.secondPerson ? 'second_person' : 'yes';

/** The controls the page offers: the same rules the module checks (`teamRule`), so a hidden control is also a refused one. */
export const personMay = (
  actor: TeamActor,
  target: TeamTarget & { paused: boolean; lastDay: string | null },
): PersonMay => ({
  roles: Object.fromEntries(
    OPERATOR_ROLES.map((role) => [
      role,
      // Their stored last day goes with them, so someone with one is not offered Owner until it is cleared.
      role === target.role ? 'no' : allowed(teamRule(actor, 'change_role', target, { role, lastDay: target.lastDay })),
    ]),
  ) as Record<OperatorRole, Allowed>,
  pause: allowed(teamRule(actor, target.paused ? 'resume' : 'pause', target)) === 'yes',
  signOut: allowed(teamRule(actor, 'sign_out', target)) === 'yes',
  remove: allowed(teamRule(actor, 'remove', target)),
  lastDay: target.role !== 'owner' && allowed(teamRule(actor, 'set_last_day', target)) === 'yes',
});

/** One person as their page shows them. Employees' names and emails: for the roles that manage the team only. */
export type TeamPersonFacts = {
  /** The team row's id: what the page's address carries. */
  id: string;
  name: string | null;
  email: string;
  role: OperatorRole;
  paused: boolean;
  /** The last UTC day of their access, when it ends by itself. */
  lastDay: string | null;
  /** Named in configuration: an Owner who cannot be changed here. */
  configured: boolean;
  you: boolean;
  joinedAt: Date;
  /** Whether they have ever signed in: someone who has not has no session to end. */
  signedIn: boolean;
  may: PersonMay;
  /** What already waits for a second person about them: the roles asked for, and their removal. */
  waiting: { roles: OperatorRole[]; remove: boolean };
  /** The open support requests they hold, by number ("CR-2041"). */
  held: string[];
  /** Who can take those requests: the people who answer support now, the least busy first. */
  receivers: { id: string; name: string }[];
  /** Their last entries in the platform audit log, newest first: what and when, never a value or a reason. */
  lately: { id: string; action: PlatformAction; at: Date }[];
  /** Their identity user id, for "See all in the audit log"; null before their first sign-in. */
  userId: string | null;
  /** The server's time when the page was made. */
  now: Date;
  /** Whether "your role changed" is emailed here; where it is not, the person is told by hand. */
  emails: boolean;
};

export const operatorIdSchema = z.object({ operatorId: z.uuid() }).strict();
export const changeRoleSchema = z.object({ operatorId: z.uuid(), role: z.enum(OPERATOR_ROLES) }).strict();
export const pauseSchema = z.object({ operatorId: z.uuid(), paused: z.boolean() }).strict();
export const lastDaySchema = z.object({ operatorId: z.uuid(), lastDay: z.iso.date().nullable() }).strict();
export const removeSchema = z.object({ operatorId: z.uuid(), toUserId: z.uuid().nullable() }).strict();
export const invitationIdSchema = z.object({ invitationId: z.uuid() }).strict();

/** What a change to a person answers: done, waiting for a second person, or why nothing changed. */
export type PersonResult =
  | { ok: true; waiting: boolean }
  | {
      ok: false;
      error:
        | 'two_owners'
        | 'unchanged'
        | 'gone'
        | 'receiver_gone'
        | 'hand_over_first'
        | 'last_day'
        | 'past'
        | 'signed_out_unrecorded'
        | 'failed';
    };
export type PersonError = Extract<PersonResult, { ok: false }>['error'];

/** What the person page can have open: one thing at a time. */
export type PersonDialog =
  | { kind: 'role'; role: OperatorRole }
  | { kind: 'pause' }
  | { kind: 'signOut' }
  | { kind: 'lastDay' }
  | { kind: 'remove' };

/** The page's view model: the person, the chosen role, the open preview and what the last change answered. */
export type TeamPersonView = {
  person: TeamPersonFacts;
  /** The role picked in the cards; the person's own until another is chosen. */
  role: OperatorRole;
  onRole: (role: OperatorRole) => void;
  dialog: PersonDialog | null;
  onOpen: (dialog: PersonDialog) => void;
  onClose: () => void;
  /** The last day being set: "Until a day" with the day typed, or no end date. */
  until: boolean;
  onUntil: (until: boolean) => void;
  lastDay: string;
  onLastDay: (day: string) => void;
  /** Whether what is chosen differs from the stored last day and is a day that can be saved. */
  lastDayReady: boolean;
  /** Who takes the open requests; '' until someone is chosen. */
  receiver: string;
  onReceiver: (userId: string) => void;
  /** Resolves to `false` when the server refused: the preview then says why and stays open. */
  onConfirm: () => Promise<boolean>;
  error: PersonError | null;
  /** The last change is waiting for a second person, or went through. */
  done: 'waiting' | 'saved' | 'signed_out' | null;
};
