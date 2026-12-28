// One person in the team (AIV-P2-212, AIV-P2-213, R-TeamPerson artboard). Pure: no React, no I/O (ADR-003). Only types
// come from the module packages: a value would pull the module into the page's script.
import type { Action } from '@credalent/audit';
import type { JobChoice, Role, WorkKind } from '@credalent/workspaces';
import { z } from 'zod';
import { JOB_SCOPED, type AddRole, type ManageError, type Option, type When } from './members.ts';

/** The kinds of work, in the order the hand-over lists them; the module's own `WorkKind`, as its values stay on the server. */
export const WORK_KINDS = [
  'job',
  'interview',
  'evidence_request',
  'support_request',
] as const satisfies readonly WorkKind[];

/** `held`: an interview that took place and only waits for its scorecard. */
export type WorkItem = { id: string; label: string; held?: boolean };

/** Work that takes one "Give to" choice: every item of a kind, or one item where nobody can take them all. */
export type WorkGroup = { key: string; kind: WorkKind; items: WorkItem[]; choices: Option[] };

/** One piece of open work, and who cannot take it although their role and jobs would let them. */
export type OpenWork = WorkItem & { kind: WorkKind; not: readonly string[] };

export const workKey = ({ kind, id }: { kind: WorkKind; id: string }) => `${kind}:${id}`;

/** The hand-over's groups: one choice a kind, limited to who may hold every item of it, else one choice an item. */
export function workGroups<W extends OpenWork>(
  work: readonly W[],
  people: readonly Option[],
  may: (userId: string, item: W) => boolean,
): WorkGroup[] {
  const group = (items: W[]): WorkGroup => ({
    key: workKey(items[0] as W),
    kind: (items[0] as W).kind,
    items: items.map(({ id, label, held }) => ({ id, label, ...(held && { held }) })),
    choices: people.filter(({ value }) => items.every((item) => !item.not.includes(value) && may(value, item))),
  });
  return WORK_KINDS.flatMap((kind) => {
    const items = work.filter((item) => item.kind === kind);
    if (items.length === 0) return [];
    const all = group(items);
    return all.choices.length > 0 ? [all] : items.map((item) => group([item]));
  });
}

/**
 * What a change from one role to another does, for its preview: what the new role sees, and whether a place becomes free
 * or is used (ADR-029 point 12: hiring owners and interviewers use none).
 */
export const rolePreview = (from: Role, to: AddRole) => {
  const [free, freed] = [JOB_SCOPED.includes(from), JOB_SCOPED.includes(to)];
  return { will: to, place: free === freed ? null : freed ? ('free' as const) : ('used' as const) };
};

/** What a recruiter in a group does on one job (AIV-P2-215, AIV-P2-216); the module's own `JobChoice`. */
export const JOB_CHOICES = ['hidden', 'look', 'work'] as const satisfies readonly JobChoice[];

/** One open job on a grouped recruiter's page: `choice` is what holds now, from their groups or an admin's choice. */
export type JobRow = { id: string; title: string; client: string | null; choice: JobChoice };

/** The jobs whose choice was changed on the page, with the new one. */
export const choicesChanged = (rows: readonly JobRow[], picked: Readonly<Record<string, JobChoice>>) =>
  rows.flatMap((row) => {
    const choice = picked[row.id];
    return choice && choice !== row.choice ? [{ ...row, choice }] : [];
  });

export const jobChoicesSchema = z.strictObject({
  userId: z.uuid(),
  choices: z
    .array(z.strictObject({ jobId: z.uuid(), choice: z.enum(JOB_CHOICES) }))
    .min(1)
    .max(500),
});
export type JobChoicesInput = z.infer<typeof jobChoicesSchema>;

/** One person as their page shows them, for the owner and admins only. */
export type PersonFacts = {
  id: string;
  name: string | null;
  email: string;
  /** The display name, else a masked email: how the page names them outside their own line. */
  label: string;
  role: Role;
  status: 'active' | 'paused';
  since: Date;
  /** The viewer's own page. The owner's page and one's own offer no change; the server refuses them too. */
  self: boolean;
  jobIds: string[];
  clientIds: string[];
  jobs: Option[];
  clients: Option[] | null;
  /** A recruiter's groups (AIV-P2-216), with every open job; null for anyone else, and for a recruiter in no group. */
  inGroups: { names: string[]; rows: JobRow[] } | null;
  work: WorkGroup[];
  /** The owner asked them to take the workspace over and waits for their answer: a pause ends that request. */
  askedToOwn: boolean;
  /** Their last entries in this workspace's audit log, newest first: what and when, never a value or a name. */
  lately: { id: string; action: Action; when: When }[];
};

/** `give` names who takes each piece of open work; one left out refuses the removal. */
export const removePersonSchema = z.strictObject({
  userId: z.uuid(),
  give: z.array(z.strictObject({ kind: z.enum(WORK_KINDS), id: z.uuid(), to: z.uuid() })).max(5000),
});
export type RemovePersonInput = z.infer<typeof removePersonSchema>;
export const signOutPersonSchema = z.strictObject({ userId: z.uuid() });
export const pausePersonSchema = z.strictObject({ userId: z.uuid(), intent: z.enum(['pause', 'resume']) });
export type PausePersonInput = z.infer<typeof pausePersonSchema>;
/** `changed`: someone paused or resumed them since the page was read. */
export type PauseResult = { ok: true } | { ok: false; error: 'changed' | ManageError };

/** Nothing changed, and why: `left` lists the open work nobody was chosen for. */
export type RemoveResult =
  | { ok: true }
  | { ok: false; error: 'left'; left: { kind: WorkKind; label: string }[] }
  | { ok: false; error: 'receiver' | ManageError };

export type PersonDialog =
  | { kind: 'role' | 'signOut' | 'remove' | 'choices' | 'pause' | 'resume' }
  | { kind: 'jobs'; form: FormData; names: string[] };

/** The page's view model: the person, the role picked, the open preview and what the last change answered. */
export type PersonView = {
  person: PersonFacts;
  /** The role picked in the cards; null for the owner, whose role is not one a person is given. */
  role: AddRole | null;
  onRole: (role: AddRole) => void;
  /** The choices picked in "Their jobs" and not saved yet, by job. */
  picked: Readonly<Record<string, JobChoice>>;
  onPick: (jobId: string, choice: JobChoice) => void;
  dialog: PersonDialog | null;
  onOpen: (dialog: PersonDialog) => void;
  onClose: () => void;
  /** Who takes each group of work, by its key; absent until chosen. */
  receivers: Record<string, string>;
  onReceiver: (group: string, userId: string) => void;
  /** Resolves to `false` when the server refused: the preview then says why and stays open. */
  onConfirm: () => Promise<boolean>;
  error: ManageError | 'limit' | 'receiver' | 'left' | 'changed' | null;
  /** The open work the last removal was refused for. */
  left: { kind: WorkKind; label: string }[];
  done: 'saved' | 'signedOut' | 'paused' | 'resumed' | null;
};
