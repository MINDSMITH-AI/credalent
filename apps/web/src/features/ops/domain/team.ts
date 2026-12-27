// The operator team and what each role can do (AIV-P2-201, ADR-029 points 1 to 6). Pure: no React, no I/O (ADR-003).
import {
  needsSecondPerson,
  OPERATOR_ACTIONS,
  OPERATOR_ROLES,
  operatorMay,
  type OperatorAction,
  type OperatorRole,
} from '@credalent/ops';
import { sortableLocalTime } from '@credalent/i18n';

/** One person on the operator team as the list shows them. The email is an employee's, shown to Owners and Admins only. */
export type TeamRow = {
  /** The team row's id, or the email of a configured Owner who has not signed in yet. */
  key: string;
  /** Their display name; null when they have none or have not signed in yet. */
  name: string | null;
  email: string;
  role: OperatorRole;
  paused: boolean;
  /** When a second factor was last proven on a console sign-in; null: not proven yet. */
  mfaAt: Date | null;
  lastActiveAt: Date | null;
  /** The signed-in operator's own row. */
  you: boolean;
  /** What their page opens by: the team row's id. Null for an invitation, and for a configured Owner yet to sign in. */
  openId: string | null;
  /** An invitation not accepted yet (AIV-P2-202): who sent it, when, and whether its link has run out. */
  invited?: {
    by: string | null;
    at: Date;
    /** Its link no longer works: its 7 days passed, its inviter may no longer invite, or its last day has passed. */
    expired: boolean;
    /** What the viewer may do to it by the team rules: an Admin is offered nothing on an Owner invitation, and nobody "Send again" on an expired one. */
    may: { sendAgain: boolean; takeBack: boolean };
  };
};

export const TEAM_FILTERS = ['all', 'owners', 'admins', 'sales_marketing', 'support_quality', 'invited'] as const;
export type TeamFilter = (typeof TEAM_FILTERS)[number];

const FILTER_ROLES: Record<Exclude<TeamFilter, 'all' | 'invited'>, readonly OperatorRole[]> = {
  owners: ['owner'],
  admins: ['admin'],
  sales_marketing: ['sales', 'marketing'],
  support_quality: ['support', 'quality'],
};

/** The rows a filter shows: an invitation shows under "All" and "Invited" only, as A-Team.dc.html draws it. */
export const inTeamFilter = (rows: readonly TeamRow[], filter: TeamFilter): TeamRow[] =>
  filter === 'all'
    ? [...rows]
    : filter === 'invited'
      ? rows.filter((row) => row.invited)
      : rows.filter((row) => !row.invited && FILTER_ROLES[filter].includes(row.role));

export const TEAM_PAGE_SIZE = 10;

// The day part of the shared sortable local time ("2026-12-26 10:00").
const dayIn = (at: Date, timeZone: string) => sortableLocalTime(at, timeZone).slice(0, 10);

/** Whether `at` fell today, yesterday or earlier, as days of the viewer's time zone. */
export function dayWord(at: Date, now: Date, timeZone: string): 'today' | 'yesterday' | 'earlier' {
  const day = dayIn(at, timeZone);
  if (day === dayIn(now, timeZone)) return 'today';
  return day === dayIn(new Date(now.getTime() - 86_400_000), timeZone) ? 'yesterday' : 'earlier';
}

/** Who holds each role, for the role cards: names, or the email of someone with no name yet. */
export const roleHolders = (rows: readonly TeamRow[]): Record<OperatorRole, string[]> =>
  Object.fromEntries(
    OPERATOR_ROLES.map((role) => [
      role,
      rows.filter((row) => !row.invited && row.role === role).map((row) => row.name ?? row.email),
    ]),
  ) as Record<OperatorRole, string[]>;

export type RoleCell = 'yes' | 'second_person' | 'no';

/** The roles table, generated from the permission map (ADR-029 point 6): one row per action, one cell per role. */
export const ROLE_TABLE: { action: OperatorAction; cells: Record<OperatorRole, RoleCell> }[] = OPERATOR_ACTIONS.map(
  (action) => ({
    action,
    cells: Object.fromEntries(
      OPERATOR_ROLES.map((role) => [
        role,
        !operatorMay(role, action) ? 'no' : needsSecondPerson(role, action) ? 'second_person' : 'yes',
      ]),
    ) as Record<OperatorRole, RoleCell>,
  }),
);

/**
 * The actions of the permission map that no page or server action checks yet, so no role can do them today: a role's
 * "can" lists (AIV-P2-202, AIV-P2-203) leave them out. `team.test.ts` keeps this true by reading the app's source: an
 * action is built when a server entry names it (`platformOperator('<action>')`, `guarded('<action>', …)`).
 */
export const UNBUILT_ACTIONS: readonly OperatorAction[] = [
  'workspaces.set_up',
  'news.send_many',
  'places.give',
  'company.owner',
];

/** What a role can do alone, only with a second person, and cannot, from the permission map; built actions only. */
export const roleCan = (role: OperatorRole): Record<RoleCell, OperatorAction[]> => {
  const built = ROLE_TABLE.filter((row) => !UNBUILT_ACTIONS.includes(row.action));
  const of = (cell: RoleCell) => built.filter((row) => row.cells[role] === cell).map((row) => row.action);
  return { yes: of('yes'), second_person: of('second_person'), no: of('no') };
};

/** What "Send again" and "Take back" answer: the new link to copy where no email is sent, or why nothing changed. */
export type InvitationResult =
  { ok: true; link: string | null } | { ok: false; error: 'gone' | 'expired' | 'past' | 'failed' };

/** The team list's view model: the filter with its counts and the page of rows. */
export type TeamView = {
  filter: TeamFilter;
  counts: Record<TeamFilter, number>;
  onFilter: (filter: TeamFilter) => void;
  rows: TeamRow[];
  total: number;
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** The server's time when the page was made, so "today" is the same on the server and in the browser. */
  now: Date;
  /** Whether invitations go out by email here; where they do not, "Send again" gives a new link to copy. */
  emails: boolean;
  /** The invitation "Take back" is being confirmed for. */
  takingBack: TeamRow | null;
  onTakeBack: (row: TeamRow | null) => void;
  /** Resolves to `false` when the server refused: the card then says so and stays open. */
  onConfirmTakeBack: () => Promise<boolean>;
  onSendAgain: (row: TeamRow) => void;
  /** The invitation whose request is being sent. */
  pending: string | null;
  /** Copies a new link shown once. */
  onCopy: (link: string) => void;
  /** What the last "Send again" or "Take back" did, for the line above the list. */
  done:
    | { email: string; what: 'sent' | 'taken_back' }
    | { email: string; what: 'link'; link: string }
    | { email: string; what: 'gone' | 'expired' | 'past' | 'failed' }
    | null;
};
