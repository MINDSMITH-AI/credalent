// A second person's OK on the console home (AIV-P2-200, ADR-029 point 8). Pure: no React, no I/O (ADR-003).
import type { CatalogueChange } from '@credalent/jobs';
import type { ComposeInput } from '@credalent/notifications';
import { z } from 'zod';
import type { OwnerPreview, PlacesPreview } from './company.ts';

/** The operator team's changes that need a second person (AIV-P2-202, AIV-P2-203): each makes or removes an Owner. */
export const TEAM_REQUESTS = ['teamInvite', 'teamRole', 'teamRemove'] as const;

/** A company's places and its owner (AIV-P2-205): the second person reads what will happen before agreeing. */
export const COMPANY_REQUESTS = ['places', 'companyOwner'] as const;

/** A message to more than 500 people (AIV-P2-226): a new one, or a planned one changed. */
export const MESSAGE_REQUESTS = ['message', 'messageChange'] as const;

/** What agreeing would do: a workspace status change by its name, a team change, a message, or a master data save by its kind. */
export const REQUEST_KINDS = [
  'suspend',
  'reactivate',
  'approve',
  'reject',
  ...TEAM_REQUESTS,
  ...COMPANY_REQUESTS,
  ...MESSAGE_REQUESTS,
  'pack',
  'competency',
  'jobType',
  'family',
  'roleFamily',
  'skill',
  'platformCompetency',
  'skillAlias',
  'entryState',
  'import',
  'unknown',
] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
/** The kinds that are a master data save. */
export const MASTER_DATA_REQUESTS = REQUEST_KINDS.slice(
  4 + TEAM_REQUESTS.length + COMPANY_REQUESTS.length + MESSAGE_REQUESTS.length,
  -1,
);

/** A request waiting for a second person, as the console home lists it. Platform data only, never a candidate. */
export type WaitingRequest = {
  id: string;
  what: RequestKind;
  /** The workspace's name or the master data entry's; null when the request names none. */
  subject: string | null;
  /** The state an entry would move to, the family a job type would move to, or the role a person would get. */
  to?: string;
  /** The change is about one entry inside the kit that `subject` names (a kit's competency or regional hint), not the kit. */
  inKit?: true;
  /** The reason the person who asked gave, when the change takes one. */
  reason: string | null;
  /** The reason will be shown to the workspace's members once agreed (AIV-P2-037). */
  membersSeeReason?: true;
  askedByName: string | null;
  askedAt: Date;
  expiresAt: Date;
  /** The caller asked for it: they wait, cannot agree or refuse, and alone may take it back (ADR-029 point 8). */
  mine: boolean;
};

// The fields a master data save names its entry by, in the order to prefer them.
const NAMED_BY = [
  'name',
  'label',
  'skillKey',
  'skill',
  'competency',
  'jobTypeKey',
  'family',
  'packKey',
  'region',
  'key',
] as const;
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** What a stored change says it does: its kind, the entry it names, the asker's reason, and the workspace it is about. */
export function requestSummary(change: { kind: string; input: unknown } | null): Pick<
  WaitingRequest,
  'what' | 'subject' | 'reason' | 'to' | 'inKit' | 'membersSeeReason'
> & {
  workspaceId?: string;
  operatorId?: string;
} {
  const input = (change?.input && typeof change.input === 'object' ? change.input : {}) as Record<string, unknown>;
  const reason = text(input['reason']);
  if (change?.kind === 'status') {
    const what = REQUEST_KINDS.find((kind) => kind === input['change']) ?? 'unknown';
    const workspaceId = text(input['workspaceId']);
    const shown = input['reasonForMembers'] === true && { membersSeeReason: true as const };
    return { what, subject: null, reason, ...shown, ...(workspaceId && { workspaceId }) };
  }
  // A message is named by its title: the operator's own words, shown only to roles that may send to many.
  if (change?.kind === 'message') {
    const message = (input['message'] && typeof input['message'] === 'object' ? input['message'] : {}) as Record<
      string,
      unknown
    >;
    return { what: input['id'] ? 'messageChange' : 'message', subject: text(message['title']), reason: null };
  }
  const what = REQUEST_KINDS.find((kind) => kind === change?.kind) ?? 'unknown';
  // A team change names people: the invited addresses (employees' own), or a person by their team row's id, whom the
  // caller names. Only the roles that may make an Owner are shown these.
  if (what === 'teamInvite') {
    const emails = Array.isArray(input['emails']) ? input['emails'].flatMap((email) => text(email) ?? []) : [];
    return { what, subject: emails.join(', ') || null, reason };
  }
  if (what === 'teamRole' || what === 'teamRemove') {
    const [operatorId, role] = [text(input['operatorId']), text(input['role'])];
    return { what, subject: null, reason, ...(role && { to: role }), ...(operatorId && { operatorId }) };
  }
  // A company's places or owner: the workspace is named by the caller; the places asked for are the request's own.
  if (what === 'places' || what === 'companyOwner') {
    const [workspaceId, members] = [text(input['workspaceId']), input['members']];
    return {
      what,
      subject: null,
      reason,
      ...(typeof members === 'number' && { to: String(members) }),
      ...(workspaceId && { workspaceId }),
    };
  }
  // The second name of a change that has two: the state an entry moves to, the family a job type moves to.
  const to = what === 'entryState' ? text(input['to']) : what === 'roleFamily' ? text(input['family']) : null;
  return {
    what,
    subject: NAMED_BY.map((field) => text(input[field])).find((name) => name !== null) ?? null,
    reason,
    ...(to && { to }),
    // A kit's competency is stored by its kit and position, a regional hint by its kit and region: neither is the kit.
    ...(what === 'entryState' &&
      (typeof input['position'] === 'number' || text(input['region'])) && { inKit: true as const }),
  };
}

/** A message as the second person reads it before agreeing: who it is for, how many that is now, and all its words. */
export type MessagePreview = Omit<ComposeInput, 'problemId' | 'workspaceIds'> & {
  /** The workspaces chosen from the list (scope `chosen`), by name; the id only keys the row. Empty for another scope. */
  workspaces: { id: string; name: string }[];
  /** The known problem (scope `problem`), fixed or not; null when it no longer exists, or for any other scope. */
  problem: { title: string; fixed: boolean } | null;
  /** For a change: the planned message it replaces, as it is stored now. `held`: its time has passed and it waits. */
  replaces: { title: string; sendAt: Date; held: boolean } | null;
  /** The people it reaches, counted on the server when the preview opened (observed). */
  count: number;
};

/**
 * What agreeing would change, read from the server when the preview opens: a master data save's changes against the
 * live version (null for a change that is not master data), a message in full, or `refused` when it would no longer go
 * through.
 */
export type RequestPreview = {
  changes: CatalogueChange[] | null;
  refused: boolean;
  message?: MessagePreview;
  /** More places for a company: before and after, read now. */
  places?: PlacesPreview;
  /** A change of a company's owner: who the owner is, when they were last active, and who would replace them. */
  owner?: OwnerPreview;
};

/** The audience cannot be named: the known problem it was chosen by no longer exists. It can only be refused. */
export const audienceUnnamed = (message: Pick<MessagePreview, 'scope' | 'problem'>) =>
  message.scope === 'problem' && message.problem === null;

/**
 * Whether Agree may be pressed: never before the second person can see what a master data save would change, or all of
 * a message and who it is for, by name.
 */
export const mayAgree = (request: Pick<WaitingRequest, 'what'>, preview: RequestPreview | 'loading' | 'failed') => {
  const shown = typeof preview === 'object' && !preview.refused ? preview : null;
  // A message to the workspaces a problem hit, whose problem no longer exists, has no audience anyone can name.
  if (MESSAGE_REQUESTS.some((kind) => kind === request.what))
    return shown?.message !== undefined && !audienceUnnamed(shown.message);
  // SAFETY: a company's places or owner is never agreed to before the second person can read what will happen.
  if (COMPANY_REQUESTS.some((kind) => kind === request.what)) return !!(shown?.places ?? shown?.owner);
  return !MASTER_DATA_REQUESTS.some((kind) => kind === request.what) || (shown !== null && shown.changes !== null);
};

/** What "Agree", "Refuse" and "Take back" send: the request's opaque id. */
export const decideRequestSchema = z.object({ requestId: z.uuid() });

/** What a decision answers: done, or why nothing changed. */
export type DecideResult = { ok: true } | { ok: false; error: 'not_usable' | 'asker_gone' | 'failed' };

/** What a preview on the list confirms: a second person's agree or refuse, or the asker's own take back. */
export type RequestDecision = 'agree' | 'refuse' | 'withdraw';

/** The list's view model: the rows, the open preview and its decision. */
export type SecondPersonView = {
  /** Null when the requests could not be read. */
  requests: WaitingRequest[] | null;
  onRetry: () => void;
  /** The request whose preview is open, with what would be sent. */
  open: { request: WaitingRequest; decision: RequestDecision } | null;
  /** What the open request would change: being read, read, or not readable. */
  preview: RequestPreview | 'loading' | 'failed';
  onOpen: (request: WaitingRequest, decision: RequestDecision) => void;
  onClose: () => void;
  /** Resolves to `false` when the server refused: the card then says why and stays open. */
  onConfirm: () => Promise<boolean>;
  error: Extract<DecideResult, { ok: false }>['error'] | null;
};
