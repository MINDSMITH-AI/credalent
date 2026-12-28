// The people in a customer company, as an operator sees them (AIV-P2-204, ADR-029 point 7). Pure: no React, no I/O.
import { z } from 'zod';

/** One member, or one invitation nobody accepted yet. Names and emails are shown on the page only, never in an address. */
export type CompanyPersonRow = {
  /** The member's user id, or the invitation's id. */
  key: string;
  /** A member's name; null when they gave none, and for an invitation. */
  name: string | null;
  email: string;
  /** The workspace role as stored; one the page has no word for is shown as it is. */
  role: string;
  lastActiveAt: Date | null;
  place: 'used' | 'free' | 'not_yet';
  /** Still on the team, and refused until an admin of the company resumes them. */
  paused: boolean;
  /** An invitation: who sent it, when, and whether its link has ended. */
  invited?: { by: string | null; at: Date; expired: boolean };
};

export const PEOPLE_FILTERS = [
  'all',
  'owner_admins',
  'recruiters',
  'hiring_owners',
  'interviewers',
  'invited',
] as const;
export type PeopleFilter = (typeof PEOPLE_FILTERS)[number];

const FILTER_ROLES: Record<Exclude<PeopleFilter, 'all' | 'invited'>, readonly string[]> = {
  owner_admins: ['owner', 'admin'],
  recruiters: ['recruiter'],
  hiring_owners: ['hiring_owner'],
  interviewers: ['interviewer'],
};

/** The rows a filter shows: an invitation shows under "All" and "Invited" only, as A-WorkspacePeople.dc.html draws it. */
export const inPeopleFilter = (rows: readonly CompanyPersonRow[], filter: PeopleFilter): CompanyPersonRow[] =>
  filter === 'all'
    ? [...rows]
    : filter === 'invited'
      ? rows.filter((row) => row.invited)
      : rows.filter((row) => !row.invited && FILTER_ROLES[filter].includes(row.role));

export const PEOPLE_PAGE_SIZE = 10;

/** Opaque ids only: the workspace the page is of, and the member or invitation of that workspace. */
export const signInHelpSchema = z.strictObject({ workspaceId: z.uuid(), userId: z.uuid() });
export const resendInvitationSchema = z.strictObject({ workspaceId: z.uuid(), invitationId: z.uuid() });

/**
 * Why a send sent nothing. `limited`: the person had this email within the hour. `gone`: no such active member or
 * pending invitation in this workspace. `off`: no email is sent in this environment. `not_active`: the workspace is
 * suspended, not approved or waiting. `places_full`: the invitation's link had ended and the company has no place free.
 * `busy`: another send from this page was still on its way.
 */
export type PeopleSendError = 'limited' | 'gone' | 'off' | 'not_active' | 'places_full' | 'busy' | 'failed';
export type PeopleSendResult = { ok: true } | { ok: false; error: PeopleSendError };

/** The list's view model: the filter with its counts, the page of rows, and the two sends. */
export type CompanyPeopleView = {
  filter: PeopleFilter;
  counts: Record<PeopleFilter, number>;
  onFilter: (filter: PeopleFilter) => void;
  rows: CompanyPersonRow[];
  total: number;
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** The server's time when the page was made, so "today" is the same on the server and in the browser. */
  now: Date;
  /**
   * `on`: the viewer's role may send. `off`: no email is sent here. `not_active`: the workspace is not active, so
   * nobody signs in to it or joins it. Null: the role may not send. Only `on` offers the buttons.
   */
  help: 'on' | 'off' | 'not_active' | null;
  /** The member "Help to sign in" is being confirmed for. */
  helping: CompanyPersonRow | null;
  onHelp: (row: CompanyPersonRow | null) => void;
  /** Sends and closes the card; when nothing was sent, the line above the list says why. */
  onConfirmHelp: () => Promise<boolean>;
  onSendAgain: (row: CompanyPersonRow) => void;
  /** The rows whose email went in this visit: their button reads "Email sent". */
  sent: ReadonlySet<string>;
  /** The row whose request is being sent. */
  pending: string | null;
  /** Why the last send sent nothing, for the line above the list. */
  failed: { row: CompanyPersonRow; error: PeopleSendError } | null;
};
