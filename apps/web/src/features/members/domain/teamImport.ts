// "Add many at once" (AIV-P2-210, AIV-P2-211, R-TeamImport.dc.html): what the page sends and shows. Pure: no React, no
// I/O (ADR-003). What is wrong with a row is the workspaces module's `checkRows`, which the worker asks again before it
// invites. Only types come from the module: a value would pull it into the page's script.
import type { ListRole, NotSentReason, RowProblem } from '@credalent/workspaces';
import { z } from 'zod';
import { EMAIL_MAX, type InviteLink } from './members.ts';

/** The limits of one file: the workspaces module's `TEAM_IMPORT_MAX`, and 2 MB. */
export const LIST_MAX = 500;
export const LIST_MAX_BYTES = 2 * 1024 * 1024;
export const LIST_PAGE_SIZE = 10;

export type ListRefusal = 'tooLarge' | 'unsupported' | 'noEmail' | 'empty';

/** The button each problem offers. */
export const FIX_FOR = {
  email: 'correct',
  member: 'leaveOut',
  invited: 'leaveOut',
  twice: 'leaveOut',
  no_role: 'makeRecruiter',
  needs_job: 'leaveOut',
  unknown_role: 'chooseRole',
  group: 'leaveGroup',
} as const satisfies Record<RowProblem, string>;

export const LIST_ROLE_CHOICES = ['admin', 'recruiter'] as const satisfies readonly ListRole[];
export const listEmail = z.string().trim().toLowerCase().pipe(z.email().max(EMAIL_MAX));

export const fixRowSchema = z.strictObject({
  listId: z.uuid(),
  rowId: z.uuid(),
  fix: z.union([
    z.strictObject({ email: listEmail }),
    z.strictObject({ role: z.enum(LIST_ROLE_CHOICES) }),
    z.strictObject({ groupName: z.literal('') }),
    z.strictObject({ leaveOut: z.literal(true) }),
  ]),
});
export type FixRowInput = z.input<typeof fixRowSchema>;

/** Exactly the people the preview named: a list that changed meanwhile sends nobody. */
export const sendListSchema = z.strictObject({
  listId: z.uuid(),
  rowIds: z.array(z.uuid()).min(1).max(LIST_MAX),
});
export type SendListInput = z.infer<typeof sendListSchema>;
export const askPlacesSchema = z.strictObject({ listId: z.uuid() });

export type ListError = 'changed' | 'sending' | 'places' | 'failed';
export type BringResult = { ok: true } | { ok: false; error: ListRefusal | ListError };
export type ListResult = { ok: true } | { ok: false; error: ListError };
/**
 * `links`: each person's link to copy, shown once, where no email is sent; null where the worker sends them. `stopped`:
 * the links end before the list does, as the rest could not be made.
 */
export type SendListResult = { ok: true; links: InviteLink[] | null; stopped?: true } | { ok: false; error: ListError };

/** One person of the list as the page shows them. */
export type ListRow = {
  id: string;
  /** Their place in the list, from 1: what a row with no name and no email is called by. */
  position: number;
  name: string;
  email: string;
  /** The role the row gives, or null with the file's own word. */
  role: ListRole | null;
  roleText: string;
  groupName: string;
  problem: RowProblem | null;
  notSent: NotSentReason | null;
  /** Confirmed, and not invited yet. */
  waiting: boolean;
};

export type TeamImportData = {
  list: {
    id: string;
    fileName: string;
    sending: boolean;
    sentTotal: number;
    sentCount: number;
    asked: boolean;
    rows: ListRow[];
  } | null;
  /** The plan's places, how many this list needs, how many fit now and how many are short; null where nothing is limited. */
  places: { limit: number; used: number; need: number; first: number; short: number } | null;
};

export type ListFilter = 'all' | 'look';
/** The one dialog a row opens: its email, or its role. */
export type Fixing = { kind: 'correct' | 'chooseRole'; row: ListRow; person: string; value: string; invalid: boolean };

/** The page's view model; `useTeamImportController` builds it, `TeamImport` renders it. */
export type TeamImportPageView = TeamImportData & {
  pending: boolean;
  /** `lost`: the send's answer never came, so it may have gone through. `stopped`: not every link was made. */
  error: ListRefusal | ListError | 'lost' | 'stopped' | null;
  /** The send this page saw finish, until the next action: how many it invited. */
  finished: number | null;
  onFile: (file: File) => void;
  filter: ListFilter;
  onFilter: (filter: ListFilter) => void;
  counts: { all: number; ready: number; look: number };
  /** How many a send would invite now, the people a send left out included. */
  sendable: number;
  rows: ListRow[];
  total: number;
  page: number;
  pages: number;
  onPage: (page: number) => void;
  /** Applies a row's fix at once; resolves to whether it was saved. */
  onFix: (row: ListRow, person: string, fix: FixRowInput['fix']) => Promise<boolean>;
  /** The last fix, for the line above the list. */
  said: { what: 'leftOut' | 'corrected'; person: string } | null;
  fixing: Fixing | null;
  onFixing: (fixing: Fixing | null) => void;
  onSaveFixing: () => Promise<boolean>;
  /** The people the open preview would send, by role; null while it is closed. */
  preview: { count: number; roles: { role: ListRole; count: number }[]; after: number | null } | null;
  onPreview: () => void;
  onClosePreview: () => void;
  onConfirm: () => Promise<boolean>;
  onAsk: () => void;
  /** Where no email is sent, the links the last send made, 10 a page; null when it made none. */
  links: {
    rows: (InviteLink & { url: string; onCopy: () => void })[];
    page: number;
    pages: number;
    onPage: (page: number) => void;
    /** Whether the last "Copy" worked. */
    copied: 'copied' | 'failed' | null;
  } | null;
};
