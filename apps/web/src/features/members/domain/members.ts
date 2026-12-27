import type { FeatureLock } from '@/features/shell/domain/featureLock.ts';
import { ASSIGNABLE_ROLES, type InvitationChannel, type Role } from '@credalent/workspaces';
import { z } from 'zod';

// Workspace members and invitations (AIV-P1-003). Pure: no React, no I/O (ADR-003).

/** Roles that work on named jobs only; the form shows the job picker for these. */
export const JOB_SCOPED: readonly Role[] = ['hiring_owner', 'interviewer'];

/** One row of the members list: an active member, or an invitation that is not accepted or revoked. */
export type MemberRow = {
  /** The member's user id, or the invitation id. */
  id: string;
  kind: 'member' | 'invitation';
  /** The member's display name; null for an invitation, or when the account has none. */
  name: string | null;
  email: string;
  /** How the row names the person in labels and dialogs: the display name, else a masked email, never the raw address. */
  label: string;
  role: Role;
  title: string | null;
  jobIds: string[];
  clientIds: string[];
  /** The job titles and client names the row reaches; empty for admins and recruiters, who see every job. */
  access: string[];
  status: 'active' | 'invited' | 'expired';
  /** How an invitation's link was sent (AIV-P1-205); null for a member. */
  channel: InvitationChannel | null;
  /** The signed-in admin's own row. */
  self: boolean;
};

export type Option = { value: string; label: string };

/** The "Jobs" cell: "All jobs" for admins and recruiters, otherwise the job and client names. */
export const jobsCell = (row: Pick<MemberRow, 'role' | 'access'>, labels: { all: string; none: string }) =>
  JOB_SCOPED.includes(row.role) ? row.access.join(', ') || labels.none : labels.all;

// shortcut: the English possessive ("Dune Logistics' jobs", "Falcon Pay's jobs"); move it into the message per locale
// when Arabic ships (AIV-P5-007).
export const possessive = (name: string) => (name.endsWith('s') ? `${name}'` : `${name}'s`);

export const OWNER_NAME_MAX = 120;
const ids = z.array(z.uuid()).max(200);
const formIds = (form: FormData, name: string) => form.getAll(name).map(String);

const inviteForm = z.object({
  email: z.email().max(254),
  /** The invitee's display name (AIV-P1-381); empty when the inviter left it out. */
  name: z.string().trim().max(OWNER_NAME_MAX),
  // Never `owner` (ADR-029 point 10): the module and the database refuse it too.
  role: z.enum(ASSIGNABLE_ROLES),
  title: z.string().trim().max(120),
  jobIds: ids,
  clientIds: ids,
});
export type InviteForm = z.infer<typeof inviteForm>;

/**
 * A link the admin copies and sends themselves (AIV-P1-205), shown once: `path` is `/invite?token=…`, the token
 * opaque; the invitee's email is never in it (AGENTS.md 1.2).
 */
export type InviteLink = { email: string; expiresAt: string; path: string };

/** The status cell's message key: an open invitation sent by link reads "Link copied, not emailed". */
export const statusKey = (row: Pick<MemberRow, 'status' | 'channel'>) =>
  row.status === 'invited' && row.channel === 'link' ? 'linked' : row.status;

export const OWNER_REASON_MAX = 500;
export const EMAIL_MAX = 254;
/**
 * "Invite a hiring owner" for one job, from Add a job and the job header (AIV-P1-280). The dialog checks it before
 * Confirm; the server action validates it again with the same schema.
 */
export const inviteOwnerSchema = z.object({
  jobId: z.uuid(),
  /** A hiring owner (AIV-P1-280), or a guest interviewer from the Schedule dialog (AIV-P1-281). */
  role: z.enum(['hiring_owner', 'interviewer']),
  name: z.string().trim().min(1).max(OWNER_NAME_MAX),
  email: z.email().max(EMAIL_MAX),
  reason: z.string().trim().min(1).max(OWNER_REASON_MAX),
});
export type InviteOwnerInput = z.infer<typeof inviteOwnerSchema>;
/** The invitation was made: `link` to copy, shown once, where email is off; null when Credalent emailed it. */
/** At the members limit (AIV-P5-070) the action answers the 429 body. */
export type InviteOwnerResult = { ok: true; link: InviteLink | null } | ({ ok: false } & Partial<FeatureLock>);
export const copyAgainSchema = z.object({ jobId: z.uuid(), invitationId: z.uuid() });
export type CopyAgainInput = z.infer<typeof copyAgainSchema>;

/** What the invite-a-hiring-owner dialog shows and does; its controller hook builds it, the component renders it. */
export type InviteOwnerView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  onNameChange: (name: string) => void;
  email: string;
  onEmailChange: (email: string) => void;
  reason: string;
  onReasonChange: (reason: string) => void;
  canConfirm: boolean;
  /** The last invite or new link was refused at the members limit (AIV-P5-070). */
  atLimit: boolean;
  /** The link to copy, shown once, with its absolute URL and whether "Copy" worked; null when none or emailed. */
  link: (InviteLink & { url: string; copied: 'copied' | 'failed' | null; onCopy: () => void }) | null;
  /** The address Credalent emailed the invitation to; null when none was emailed. */
  emailed: string | null;
  /** "Copy the link again" did not go through. */
  copyFailed: boolean;
  /** Rejects when nothing was saved, so the card shows "Nothing was changed". */
  onConfirm: () => Promise<void>;
  onCopyAgain: (invitationId: string) => Promise<void>;
};

export type InviteError = 'email' | 'jobsRequired' | 'failed';
/** What the invite form shows after a submit: the error and what was typed, or the address just invited. */
export type InviteState = (
  | { error: InviteError | null; feature?: undefined }
  /** A lock: the plan's members limit (AIV-P5-070); nobody was invited. */
  | FeatureLock
) & {
  /** `path` is set when outbound email is off: the link to copy; null when Credalent emailed it. */
  invited: { email: string; expiresAt: string; path: string | null } | null;
  values: { email: string; name: string; title: string };
};
export const initialInviteState: InviteState = {
  error: null,
  invited: null,
  values: { email: '', name: '', title: '' },
};

/**
 * The posted invite form, validated (AGENTS.md 3.7): the input, or the error to show. A job-scoped role with no job
 * or client is refused here and again by the module and the database.
 */
export function parseInviteForm(form: FormData): { input: InviteForm } | { error: InviteError } {
  const parsed = inviteForm.safeParse({
    email: String(form.get('email') ?? '').trim(),
    name: form.get('name') ?? '',
    role: form.get('role'),
    title: form.get('title') ?? '',
    // The picker's choices only count for the roles that show it.
    jobIds: JOB_SCOPED.includes(form.get('role') as Role) ? formIds(form, 'jobIds') : [],
    clientIds: JOB_SCOPED.includes(form.get('role') as Role) ? formIds(form, 'clientIds') : [],
  });
  if (!parsed.success) return { error: parsed.error.issues.some((i) => i.path[0] === 'email') ? 'email' : 'failed' };
  const { role, jobIds, clientIds } = parsed.data;
  if (JOB_SCOPED.includes(role) && jobIds.length + clientIds.length === 0) return { error: 'jobsRequired' };
  return { input: parsed.data };
}

const manageForm = z.discriminatedUnion('intent', [
  z.object({ intent: z.literal('role'), userId: z.uuid(), role: z.enum(ASSIGNABLE_ROLES) }),
  z.object({ intent: z.literal('jobs'), userId: z.uuid(), jobIds: ids, clientIds: ids }),
  z.object({ intent: z.literal('remove'), userId: z.uuid() }),
  z.object({ intent: z.literal('revoke'), invitationId: z.uuid() }),
  z.object({ intent: z.literal('reissue'), invitationId: z.uuid() }),
]);
export type ManageForm = z.infer<typeof manageForm>;

/**
 * A change to one row: its role, its jobs, removing the member, revoking the invitation or making it a new link; null
 * when malformed.
 */
export const parseManageForm = (form: FormData): ManageForm | null =>
  manageForm.safeParse({
    intent: form.get('intent'),
    userId: form.get('userId') ?? undefined,
    invitationId: form.get('invitationId') ?? undefined,
    role: form.get('role') ?? undefined,
    jobIds: formIds(form, 'jobIds'),
    clientIds: formIds(form, 'clientIds'),
  }).data ?? null;

export type ManageError = 'lastAdmin' | 'undoOpen' | 'failed';
/**
 * The last change's result; `done` counts changes, so a dialog can close after its own one succeeds. `link` is the new
 * link "Make a new link" made, shown once.
 */
export type ManageState = ({ error: ManageError | null; feature?: undefined } | FeatureLock) & {
  done: number;
  link: InviteLink | null;
};
export const initialManageState: ManageState = { error: null, done: 0, link: null };

/** The one dialog the members list has open: a member's role, their jobs, or confirming removing the member. */
export type MemberDialog = { kind: 'role' | 'jobs' | 'remove'; id: string };

/** Places used and the plan's number of them (ADR-029 point 12); null where nothing is limited (the pilot). */
export type Places = { used: number; limit: number };

/**
 * What an invitation to `role` does to the places (AIV-P2-207): the owner, admins and recruiters use one, hiring owners
 * and interviewers are free. `full` when a paying role would pass the limit; the server refuses it then.
 */
export const placeFor = (role: Role, places: Places) =>
  JOB_SCOPED.includes(role)
    ? ({ free: true } as const)
    : ({ free: false, after: places.used + 1, limit: places.limit, full: places.used >= places.limit } as const);

/**
 * "Hand over the workspace" (AIV-P2-206, R-Roles artboard), as the signed-in owner or admin sees it. `choose`: the owner
 * may ask an admin. `asked`: the owner waits for `person`. `ended`: `person` is no longer an admin, so the owner chooses
 * again. `accept`: the owner `person` asked this admin. `undo`: this admin handed over to `person` and may take it back
 * until `undoEnds`, or give that up. `wait`: this owner took over from `person`, who can undo until `undoEnds`; until
 * then the owner asks nobody else. `none`: another admin, who only reads who the owner is.
 */
export type HandOverCard = {
  owner: string;
  step: 'choose' | 'asked' | 'ended' | 'accept' | 'undo' | 'wait' | 'none';
  person: string | null;
  /** The active admins the owner may ask. */
  admins: Option[];
  undoEnds: string | null;
};

export const handOverSchema = z.discriminatedUnion('intent', [
  z.object({ intent: z.literal('ask'), userId: z.uuid() }),
  z.object({ intent: z.enum(['end', 'accept', 'undo']) }),
]);
export type HandOverInput = z.infer<typeof handOverSchema>;
