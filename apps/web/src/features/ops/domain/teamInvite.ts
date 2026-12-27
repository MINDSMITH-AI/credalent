// "Add people to your team" (AIV-P2-202, A-TeamInvite.dc.html). Pure: no React, no I/O (ADR-003).
import { OPERATOR_ROLES, type OperatorRole } from '@credalent/ops';
import { z } from 'zod';

/** The addresses a person typed, as written: split on commas, semicolons and white space, lower-case, blanks dropped. */
export const parseAddresses = (typed: string): string[] =>
  typed
    .split(/[,;\s]+/)
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean);

const address = z.email().max(254);
/** The most people one invitation form adds. */
export const MAX_INVITED = 20;

export type AddressProblem = 'incomplete' | 'twice' | 'on_team';

/**
 * What is wrong with the typed addresses, one entry per address and problem, in the order typed: not a whole email
 * address, written twice, or already on the team. An address with a problem sends nothing, and neither do the others.
 */
export function addressProblems(
  addresses: readonly string[],
  onTeam: ReadonlySet<string>,
): { address: string; problem: AddressProblem }[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const each of addresses) (seen.has(each) ? twice : seen).add(each);
  return [...seen].flatMap((each) => {
    const problem: AddressProblem | null = !address.safeParse(each).success
      ? 'incomplete'
      : twice.has(each)
        ? 'twice'
        : onTeam.has(each)
          ? 'on_team'
          : null;
    return problem ? [{ address: each, problem }] : [];
  });
}

const utcDay = (at: Date) => at.toISOString().slice(0, 10);

/** A last day must be a real day, today (UTC) or later: access works through it. */
export const lastDayProblem = (lastDay: string, now: Date): 'missing' | 'past' | null =>
  !z.iso.date().safeParse(lastDay).success ? 'missing' : lastDay < utcDay(now) ? 'past' : null;

/** What the form sends; the server validates it again with this schema, which is the control. */
export const inviteSchema = z
  .object({
    emails: z.array(address).min(1).max(MAX_INVITED),
    role: z.enum(OPERATOR_ROLES),
    lastDay: z.iso.date().nullable(),
  })
  .strict()
  // An Owner has no last day (ADR-029 point 3), and an address is written once.
  .refine((input) => input.role !== 'owner' || input.lastDay === null, { path: ['lastDay'] })
  .refine((input) => new Set(input.emails).size === input.emails.length, { path: ['emails'] });
export type InviteInput = z.infer<typeof inviteSchema>;

/** One person the form invited: `link` is the single-use link to copy where no email is sent; `sent` is false when they already held an open invitation. */
export type InvitedPerson = { email: string; link: string | null; sent: boolean };

/**
 * What sending answers: the people invited, or `waiting` for a second person (an Owner invitation: nothing is sent until
 * another Owner agrees), or why nothing was created.
 */
export type InviteResult =
  | { ok: true; waiting: false; people: InvitedPerson[] }
  | { ok: true; waiting: true }
  | { ok: false; error: 'input' | 'on_team' | 'invited' | 'past' | 'failed' };

/** The form's view model: the typed values, what is wrong with them, the preview and what sending answered. */
export type TeamInviteView = {
  emails: string;
  onEmails: (value: string) => void;
  role: OperatorRole;
  onRole: (role: OperatorRole) => void;
  /** "Until a day": the person's access stops by itself after `lastDay`. An Owner has none. */
  until: boolean;
  onUntil: (until: boolean) => void;
  lastDay: string;
  onLastDay: (day: string) => void;
  /** The valid, distinct addresses typed. */
  addresses: string[];
  /** Shown once the field was left or sending was tried. */
  problems: { address: string; problem: AddressProblem }[];
  lastDayProblem: 'missing' | 'past' | null;
  onBlur: () => void;
  /** Sending an Owner invitation only asks a second person to agree. */
  asks: boolean;
  canSend: boolean;
  previewOpen: boolean;
  onPreview: () => void;
  onClosePreview: () => void;
  /** Resolves to `false` when the server refused: the preview then says why and stays open. */
  onConfirm: () => Promise<boolean>;
  error: Extract<InviteResult, { ok: false }>['error'] | null;
  result: Extract<InviteResult, { ok: true }> | null;
  onAddMore: () => void;
  /** Copies a link shown once. */
  onCopy: (link: string) => void;
};
