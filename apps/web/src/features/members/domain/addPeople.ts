// "Add people" (AIV-P2-209, R-TeamInvite.dc.html): one or several addresses, one role, the jobs and a few words.
// Pure: no React, no I/O (ADR-003). Only types come from the module packages: a value would pull the module into the
// page's script (the roles are members.ts's own list).
import type { Action } from '@credalent/workspaces';
import { z } from 'zod';
import type { EmailPreviewState } from '@/features/decision-pack/domain/emailPreview.ts';
import { ROLE_CAN } from '@/features/join/domain/join.ts';
import type { FeatureLock } from '@/features/shell/domain/featureLock.ts';
import {
  ADD_ROLES,
  EMAIL_MAX,
  JOB_SCOPED,
  placeFor,
  type AddRole,
  type InviteLink,
  type Option,
  type Places,
} from './members.ts';

export { ADD_ROLES, type AddRole };

/** The most people one send adds, and the longest "few words": the workspaces module's `INVITATIONS_MAX` and `INVITATION_WORDS_MAX`. */
export const ADD_MAX = 20;
export const WORDS_MAX = 500;

/** The addresses as typed: split on commas, semicolons and white space, lower-case, blanks dropped. */
export const parseAddresses = (typed: string): string[] =>
  typed
    .split(/[,;\s]+/)
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean);

const address = z.email().max(EMAIL_MAX);

export type AddressProblem = 'incomplete' | 'onTeam' | 'twice' | 'tooMany';

/**
 * What is wrong with the typed addresses, one entry per address, in the order typed: not a whole email address, already
 * an active member, written twice, or past the twentieth. Any problem sends nothing, for anyone.
 */
export function addressProblems(
  addresses: readonly string[],
  onTeam: ReadonlySet<string>,
): { address: string; problem: AddressProblem }[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const each of addresses) (seen.has(each) ? twice : seen).add(each);
  return [...seen].flatMap((each, position) => {
    const problem: AddressProblem | null = !address.safeParse(each).success
      ? 'incomplete'
      : onTeam.has(each)
        ? 'onTeam'
        : twice.has(each)
          ? 'twice'
          : position >= ADD_MAX
            ? 'tooMany'
            : null;
    return problem ? [{ address: each, problem }] : [];
  });
}

const ids = z.array(z.uuid()).max(200);

/** What the form sends. The server action validates it again with this schema, which is the control (AGENTS.md 3.7). */
export const addPeopleSchema = z
  .strictObject({
    emails: z
      .array(address.transform((email) => email.toLowerCase()))
      .min(1)
      .max(ADD_MAX),
    role: z.enum(ADD_ROLES),
    jobIds: ids,
    clientIds: ids,
    /** The group they join as they accept (AIV-P2-216); null for none. The server checks who may name it.
     * A form opened before this field existed leaves it out. */
    groupId: z.uuid().nullable().default(null),
    words: z.string().trim().max(WORDS_MAX),
    /** Made when the form opens: a second send with it makes nothing. */
    requestKey: z.uuid(),
  })
  .refine((input) => new Set(input.emails).size === input.emails.length, { path: ['emails'] })
  // Hiring owners and interviewers work on named jobs; admins and recruiters see every job and are given none.
  .refine((input) => JOB_SCOPED.includes(input.role) === input.jobIds.length + input.clientIds.length > 0, {
    path: ['jobIds'],
  });
export type AddPeopleInput = z.infer<typeof addPeopleSchema>;

/** The roles a group's leader may add (AIV-P2-216): the workspaces module's `LEADER_ADDS`; addPeople.test.ts holds them equal. */
export const LEADER_ROLES = ['recruiter', 'interviewer'] as const satisfies readonly AddRole[];

/** A group the form offers: its open jobs, and what an interviewer in it may be given. */
export type GroupChoice = Option & { openJobs: number; jobs: Option[]; clients: Option[] | null };

/** What `count` invitations to `role` do to the places: free, or the count after this and whether it passes the limit. */
export const placesAfter = (role: AddRole, count: number, places: Places) =>
  placeFor(role, { ...places, used: places.used + count - 1 });

type CannotLine = { line: string; actions: readonly Action[] };

/**
 * "Cannot", under the role's "can" lines (the join page's `ROLE_CAN`, so the inviter reads what the invitee will).
 * Each line names the actions it says the role lacks; addPeople.test.ts holds every one against the workspaces module's
 * own `authorize`. `otherJobs` is the job scope of ADR-005 point 6, not an action: only job-scoped roles carry it.
 */
export const ROLE_CANNOT = {
  admin: [
    { line: 'plan', actions: ['workspace.plan'] },
    { line: 'handOver', actions: ['owner.hand_over'] },
  ],
  recruiter: [
    { line: 'people', actions: ['member.invite'] },
    { line: 'settings', actions: ['workspace.settings'] },
  ],
  hiring_owner: [
    { line: 'otherJobs', actions: [] },
    { line: 'addCvs', actions: ['candidate.create'] },
    { line: 'decide', actions: ['decision.record'] },
  ],
  interviewer: [
    { line: 'otherJobs', actions: [] },
    { line: 'otherCandidates', actions: ['evidence.matrix'] },
    { line: 'pack', actions: ['pack.view'] },
  ],
} as const satisfies Record<AddRole, readonly CannotLine[]>;

/** The chosen role's two lists, as i18n keys: `join.can.lines.*` and `members.add.cannot.*`. */
export const roleGuide = (role: AddRole) => ({
  can: ROLE_CAN[role].map(({ line }) => line),
  cannot: ROLE_CANNOT[role].map(({ line }) => line),
});

/** One person the send invited: `path` is their single-use link to copy where no email is sent, shown once. */
export type AddedPerson = Omit<InviteLink, 'path'> & { path: string | null };

/**
 * What sending answers: the people invited (`again`: this send was already made, so nothing new was sent and no link
 * is shown a second time), or why nothing was created. `onTeam` names the addresses of active members.
 */
export type AddPeopleResult =
  | { ok: true; again: boolean; people: AddedPerson[] }
  | ({ ok: false; onTeam?: string[] } & (
      { error: 'input' | 'onTeam' | 'jobsRequired' | 'failed'; feature?: undefined } | FeatureLock
    ));

/** The form's view model; `useAddPeopleController` builds it, `AddPeople` renders it. */
export type AddPeopleView = {
  emails: string;
  onEmails: (value: string) => void;
  onBlur: () => void;
  /** The valid, distinct addresses typed. */
  addresses: string[];
  /** Shown once the field was left or sending was tried. */
  problems: { address: string; problem: AddressProblem }[];
  /** An address is refused, whether or not `problems` shows it yet. */
  refused: boolean;
  role: AddRole;
  onRole: (role: AddRole) => void;
  /** The roles offered: a group's leader adds recruiters and interviewers only. */
  roles: readonly AddRole[];
  /** A group's leader, not an admin: everyone they add joins the group they lead. */
  leads: boolean;
  /** The groups to choose from; empty when there is none. */
  groups: GroupChoice[];
  /** The group they will join, or null for every job. */
  group: GroupChoice | null;
  onGroup: (groupId: string | null) => void;
  /** What the job picker offers: all of the company's, or a leader's group's. */
  jobs: Option[];
  clients: Option[] | null;
  /** Hiring owners and interviewers: the job picker shows, and a job or client is required. */
  scoped: boolean;
  /** The jobs and clients ticked. */
  access: { jobIds: string[]; clientIds: string[] };
  onAccess: (jobIds: string[], clientIds: string[]) => void;
  /** No job was ticked when sending was tried. */
  jobsMissing: boolean;
  words: string;
  onWords: (value: string) => void;
  /** Null where nothing is limited (the pilot): the page then says nothing about places. */
  place: ReturnType<typeof placesAfter> | null;
  canSend: boolean;
  previewOpen: boolean;
  onPreview: () => void;
  onClosePreview: () => void;
  /** The email as the first person gets it; `off` where no email leaves. */
  email: EmailPreviewState;
  /** Email leaves here, but its preview could not be rendered: the card says so. */
  emailFailed: boolean;
  /** Resolves to `false` when the server refused: the preview then says why and stays open. */
  onConfirm: () => Promise<boolean>;
  error: 'input' | 'onTeam' | 'jobsRequired' | 'places' | 'failed' | null;
  result: Extract<AddPeopleResult, { ok: true }> | null;
  onAddMore: () => void;
  /** A person's link as the copy row shows it. */
  link: (person: InviteLink) => InviteLink & { url: string; copied: 'copied' | 'failed' | null; onCopy: () => void };
};
