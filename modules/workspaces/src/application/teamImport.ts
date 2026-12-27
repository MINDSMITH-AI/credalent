// "Add many at once" (AIV-P2-210, AIV-P2-211): the workspace's one list of new people, checked, corrected and sent. The
// owner and admins only (`member.invite`, asked by every use case). The uploaded file never reaches this module.
import {
  checkRows,
  isSending,
  listGroup,
  listPlaces,
  listRole,
  TEAM_IMPORT_MAX,
  type ListedPerson,
  type ListRole,
  type NotSentReason,
  type PreparedEmails,
  type RowProblem,
  type TeamImport,
  type TeamImportRow,
} from '../domain/teamImport.ts';
import { invitationState, type Invitation } from '../domain/invitation.ts';
import { onTeam } from '../domain/workspace.ts';
import type { WorkspaceContext, WorkspacesContract } from '../contracts/index.ts';

/** The list's two tables over a workspace-scoped transaction. */
export type TeamImportStore = {
  /** The list and its rows in order; `lock` holds the list until commit, so one change or one invitation runs at a time. */
  find(workspaceId: string, lock?: 'lock'): Promise<{ list: TeamImport; rows: TeamImportRow[] } | null>;
  /** Stores a new list in place of the one there. */
  replace(workspaceId: string, list: { id: string; fileName: string; keptSince: Date }, rows: NewRow[]): Promise<void>;
  update(workspaceId: string, change: Partial<Omit<TeamImport, 'id' | 'fileName'>>): Promise<void>;
  updateRows(workspaceId: string, rowIds: readonly string[], change: Partial<Omit<TeamImportRow, 'id'>>): Promise<void>;
  deleteRow(workspaceId: string, rowId: string): Promise<void>;
};
type NewRow = ListedPerson & { id: string };

const MESSAGES = {
  changed: 'The list has changed. Look at it again.',
  sending: 'The list is being sent.',
  places: 'There are not enough places.',
  too_many: 'The list has too many people.',
} as const;
/** A refused step; nothing was written. The message never holds a name or an email. */
export class TeamImportError extends Error {
  readonly code: keyof typeof MESSAGES;
  constructor(code: keyof typeof MESSAGES) {
    super(MESSAGES[code]);
    this.name = 'TeamImportError';
    this.code = code;
  }
}

/** A row's fix: the corrected email, the role, no group, or leaving the person out of the list. */
export type RowFix = { email: string } | { role: ListRole } | { groupName: '' } | { leaveOut: true };

export type TeamImportView = {
  id: string;
  fileName: string;
  /** A send is running: nothing can be changed until it ends. */
  sending: boolean;
  sentTotal: number;
  sentCount: number;
  askedPlaces: number | null;
  rows: (Omit<TeamImportRow, 'sending'> & { problem: RowProblem | null; waiting: boolean })[];
};

/** Queues one invitation's email from the sealed one its role was confirmed with, in the invitation's transaction. */
export type SendPrepared = (
  ctx: WorkspaceContext,
  email: { sealed: string; to: string; causedBy: string; token: string },
) => Promise<void>;

export type TeamImportPorts = {
  workspaces: Pick<
    WorkspacesContract,
    'authorize' | 'inviteMembers' | 'listGroups' | 'listInvitations' | 'listMembers'
  >;
  storeFor(ctx: WorkspaceContext): TeamImportStore;
  /** These people's emails, read in the context's transaction (identity holds them). */
  emailsOf(ctx: WorkspaceContext, userIds: string[]): Promise<string[]>;
  /** The places left, null where nothing is limited. `claim` holds the count to the end of the transaction. */
  placesFree(ctx: WorkspaceContext, options?: { claim: true }): Promise<number | null>;
  /** Writes TeamInvitationRequested.v1 for the row: the worker makes its invitation. */
  request(ctx: WorkspaceContext, rowId: string, at: Date): Promise<void>;
  newId(): string;
  now(): Date;
};

/** Keeps one waiting row in the list with why it was not sent; a row already handled is not touched. */
export async function keepRow(
  store: TeamImportStore,
  workspaceId: string,
  rowId: string,
  notSent: NotSentReason,
): Promise<void> {
  const waiting = (await store.find(workspaceId, 'lock'))?.rows.filter((row) => row.sending) ?? [];
  if (!waiting.some((row) => row.id === rowId)) return;
  await store.updateRows(workspaceId, [rowId], { sending: false, notSent });
  // The last one: the prepared emails are needed no more.
  if (waiting.length === 1) await store.update(workspaceId, { emails: null });
}

export function teamImportUseCases(ports: TeamImportPorts) {
  const { workspaces, storeFor, now } = ports;

  const checked = async (ctx: WorkspaceContext, rows: readonly ListedPerson[]) =>
    checkRows(
      rows,
      // Someone paused is still on the team (AIV-P2-212): they are not invited a second time.
      await ports.emailsOf(
        ctx,
        (await workspaces.listMembers(ctx)).filter(onTeam).map((m) => m.userId),
      ),
      (await workspaces.listInvitations(ctx)).filter((i) => invitationState(i, now()) === 'open').map((i) => i.email),
      (await workspaces.listGroups(ctx)).map((group) => group.name),
    );

  /** The locked list the caller is looking at, while nothing is being sent from it. */
  async function editing(ctx: WorkspaceContext, listId: string) {
    // SAFETY: the owner and admins only, before the list is read.
    await workspaces.authorize(ctx, 'member.invite');
    const store = storeFor(ctx);
    const found = await store.find(ctx.workspaceId, 'lock');
    if (found?.list.id !== listId) throw new TeamImportError('changed');
    if (isSending(found.list, found.rows, now())) throw new TeamImportError('sending');
    return { store, ...found };
  }

  return {
    /** The list with what is wrong with each row now, or null when there is none. */
    async read(ctx: WorkspaceContext): Promise<TeamImportView | null> {
      await workspaces.authorize(ctx, 'member.invite');
      const found = await storeFor(ctx).find(ctx.workspaceId);
      if (!found) return null;
      const { list, rows } = found;
      const sending = isSending(list, rows, now());
      const problems = await checked(ctx, rows);
      return {
        id: list.id,
        fileName: list.fileName,
        sending,
        sentTotal: list.sentTotal,
        sentCount: list.sentCount,
        askedPlaces: list.askedPlaces,
        rows: rows.map(({ sending: marked, ...row }, i) => ({
          ...row,
          problem: problems[i] ?? null,
          waiting: marked && sending,
          // Its message was lost: the person was not invited, and can be sent again.
          notSent: marked && !sending ? 'failed' : row.notSent,
        })),
      };
    },

    /** Stores the people read from a file as the workspace's list, in place of the one there. Nobody is invited. */
    async bring(ctx: WorkspaceContext, input: { fileName: string; people: readonly ListedPerson[] }): Promise<void> {
      await workspaces.authorize(ctx, 'member.invite');
      if (input.people.length === 0 || input.people.length > TEAM_IMPORT_MAX) throw new TeamImportError('too_many');
      const store = storeFor(ctx);
      const at = now();
      const found = await store.find(ctx.workspaceId, 'lock');
      if (found && isSending(found.list, found.rows, at)) throw new TeamImportError('sending');
      await store.replace(
        ctx.workspaceId,
        { id: ports.newId(), fileName: input.fileName.slice(0, 200), keptSince: at },
        input.people.map((person) => ({
          id: ports.newId(),
          name: person.name.slice(0, 200),
          // A cell this long is no address or role: it is stored cut, and the check says so.
          email: person.email.slice(0, 320),
          role: person.role.slice(0, 100),
          groupName: person.groupName.slice(0, 100),
        })),
      );
    },

    /** One row's fix. Throws `changed` for a row or list that is gone. */
    async fix(ctx: WorkspaceContext, input: { listId: string; rowId: string; fix: RowFix }): Promise<void> {
      const { store, rows } = await editing(ctx, input.listId);
      if (!rows.some((row) => row.id === input.rowId)) throw new TeamImportError('changed');
      if ('leaveOut' in input.fix) return store.deleteRow(ctx.workspaceId, input.rowId);
      await store.updateRows(ctx.workspaceId, [input.rowId], { ...input.fix, sending: false, notSent: null });
    },

    /**
     * Confirmed in the preview: exactly these rows are sent, all of them ready and with a place each, or none. With
     * `emails` the worker makes each invitation; without (no email leaves here) the caller does, with `invite`.
     */
    async start(
      ctx: WorkspaceContext,
      input: { listId: string; rowIds: readonly string[]; emails: PreparedEmails | null },
    ): Promise<void> {
      const { store, rows } = await editing(ctx, input.listId);
      const problems = await checked(ctx, rows);
      const chosen = new Set(input.rowIds);
      const ready = rows.filter((row, i) => chosen.has(row.id) && problems[i] === null);
      if (chosen.size === 0 || ready.length !== chosen.size) throw new TeamImportError('changed');
      const free = await ports.placesFree(ctx, { claim: true });
      if (free !== null && ready.length > free) throw new TeamImportError('places');
      const at = now();
      await store.update(ctx.workspaceId, {
        sentBy: ctx.userId,
        sentAt: at,
        sentTotal: ready.length,
        sentCount: 0,
        emails: input.emails,
        keptSince: at,
      });
      // What an earlier send left behind is no part of this one.
      await store.updateRows(
        ctx.workspaceId,
        rows.map((row) => row.id),
        { sending: false, notSent: null },
      );
      await store.updateRows(
        ctx.workspaceId,
        ready.map((row) => row.id),
        { sending: true },
      );
      if (input.emails) for (const row of ready) await ports.request(ctx, row.id, at);
    },

    /**
     * Invites one confirmed row, as the person who confirmed the send, in the caller's transaction: the row leaves the
     * list, its invitation and email are stored, and the audit entry is written last. Everything is asked again first:
     * the caller's right (throws, writing nothing), the row and the places. Null when the row was handled already or is
     * not sent; it then stays in the list and says why.
     */
    async invite(
      ctx: WorkspaceContext,
      rowId: string,
      send?: SendPrepared,
    ): Promise<{ invitation: Invitation; token: string | null } | null> {
      // SAFETY: the sender's right at send time: someone who stopped being an admin invites nobody.
      await workspaces.authorize(ctx, 'member.invite');
      const store = storeFor(ctx);
      const found = await store.find(ctx.workspaceId, 'lock');
      const waiting = found?.rows.filter((row) => row.sending) ?? [];
      const at = waiting.findIndex((row) => row.id === rowId);
      const row = waiting[at];
      // SAFETY: once per row: an invited row is gone from the list, in the transaction that invited it.
      if (!found || !row) return null;
      const role = listRole(row.role);
      const group = listGroup(row.groupName, await workspaces.listGroups(ctx));
      // SAFETY: a named group that is gone since the check keeps the row: sent without it they would see every job.
      if (!role || (await checked(ctx, [row]))[0] !== null || (row.groupName.trim() !== '' && !group)) {
        await keepRow(store, ctx.workspaceId, rowId, 'check');
        return null;
      }
      // SAFETY: the limit at send time, in list order: the rows before this one that still wait come first.
      const free = await ports.placesFree(ctx, { claim: true });
      if (free !== null && at + 1 > free) {
        await keepRow(store, ctx.workspaceId, rowId, 'places');
        return null;
      }
      await store.deleteRow(ctx.workspaceId, rowId);
      await store.update(ctx.workspaceId, {
        sentCount: found.list.sentCount + 1,
        ...(waiting.length === 1 && { emails: null }),
      });
      const sealed = found.list.emails?.[role];
      if (send && !sealed) throw new Error('no prepared email for this role');
      const [made] = await workspaces.inviteMembers(
        ctx,
        {
          emails: [row.email],
          name: row.name || null,
          role,
          title: null,
          jobIds: [],
          clientIds: [],
          groupId: group?.id ?? null,
          // The database holds one invitation per key and address too (`invitation_request_key`).
          requestKey: rowId,
        },
        send && sealed
          ? (invitation, token) => send(ctx, { sealed, to: invitation.email, causedBy: invitation.id, token })
          : undefined,
      );
      return made ?? null;
    },

    /** The caller could not invite a confirmed row (where no worker does): it stays in the list and says so. */
    async giveUp(ctx: WorkspaceContext, rowId: string): Promise<void> {
      await workspaces.authorize(ctx, 'member.invite');
      await keepRow(storeFor(ctx), ctx.workspaceId, rowId, 'failed');
    },

    /**
     * "Ask for 3 more places": `raise` makes the one support request, last in the transaction. A list that asked
     * already asks nothing again. Throws `changed` when the list is not short of places any more.
     */
    async askForPlaces(
      ctx: WorkspaceContext,
      listId: string,
      raise: (places: number, listId: string) => Promise<unknown>,
    ): Promise<void> {
      const { store, list, rows } = await editing(ctx, listId);
      if (list.askedPlaces !== null) return;
      const ready = (await checked(ctx, rows)).filter((problem) => problem === null).length;
      const { short } = listPlaces(ready, await ports.placesFree(ctx));
      if (short === 0) throw new TeamImportError('changed');
      await store.update(ctx.workspaceId, { askedPlaces: short, keptSince: now() });
      await raise(short, list.id);
    },
  };
}
