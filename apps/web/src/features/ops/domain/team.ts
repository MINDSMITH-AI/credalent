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
};

export const TEAM_FILTERS = ['all', 'owners', 'admins', 'sales_marketing', 'support_quality', 'invited'] as const;
export type TeamFilter = (typeof TEAM_FILTERS)[number];

const FILTER_ROLES: Record<Exclude<TeamFilter, 'all' | 'invited'>, readonly OperatorRole[]> = {
  owners: ['owner'],
  admins: ['admin'],
  sales_marketing: ['sales', 'marketing'],
  support_quality: ['support', 'quality'],
};

/** The rows a filter shows. "Invited" holds nobody until invitations exist (AIV-P2-202). */
export const inTeamFilter = (rows: readonly TeamRow[], filter: TeamFilter): TeamRow[] =>
  filter === 'all'
    ? [...rows]
    : filter === 'invited'
      ? []
      : rows.filter((row) => FILTER_ROLES[filter].includes(row.role));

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
    OPERATOR_ROLES.map((role) => [role, rows.filter((row) => row.role === role).map((row) => row.name ?? row.email)]),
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
};
