// A second person's OK on the console home (AIV-P2-200, ADR-029 point 8). Pure: no React, no I/O (ADR-003).
import { z } from 'zod';

/** What agreeing would do: a workspace status change by its name, or a master data save by its kind. */
export const REQUEST_KINDS = [
  'suspend',
  'reactivate',
  'approve',
  'reject',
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
export const MASTER_DATA_REQUESTS = REQUEST_KINDS.slice(4, -1);

/** A request waiting for a second person, as the console home lists it. Platform data only, never a candidate. */
export type WaitingRequest = {
  id: string;
  what: RequestKind;
  /** The workspace's name or the master data entry's; null when the request names none. */
  subject: string | null;
  /** The reason the person who asked gave, when the change takes one. */
  reason: string | null;
  askedByName: string | null;
  askedAt: Date;
  expiresAt: Date;
  /** The caller asked for it: they wait, and cannot agree or refuse (ADR-029 point 8). */
  mine: boolean;
};

// The fields a master data save names its entry by, in the order to prefer them.
const NAMED_BY = ['name', 'label', 'alias', 'skill', 'competency', 'family', 'jobTypeKey', 'key'] as const;
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** What a stored change says it does: its kind, the entry it names, the asker's reason, and the workspace it is about. */
export function requestSummary(
  change: { kind: string; input: unknown } | null,
): Pick<WaitingRequest, 'what' | 'subject' | 'reason'> & { workspaceId?: string } {
  const input = (change?.input && typeof change.input === 'object' ? change.input : {}) as Record<string, unknown>;
  const reason = text(input['reason']);
  if (change?.kind === 'status') {
    const what = REQUEST_KINDS.find((kind) => kind === input['change']) ?? 'unknown';
    const workspaceId = text(input['workspaceId']);
    return { what, subject: null, reason, ...(workspaceId && { workspaceId }) };
  }
  const what = REQUEST_KINDS.find((kind) => kind === change?.kind) ?? 'unknown';
  return { what, subject: NAMED_BY.map((field) => text(input[field])).find((name) => name !== null) ?? null, reason };
}

/** What "Agree" and "Refuse" send: the request's opaque id. */
export const decideRequestSchema = z.object({ requestId: z.uuid() });

/** What a decision answers: done, or why nothing changed. */
export type DecideResult = { ok: true } | { ok: false; error: 'not_usable' | 'asker_gone' | 'failed' };

/** The list's view model: the rows, the open preview and its decision. */
export type SecondPersonView = {
  /** Null when the requests could not be read. */
  requests: WaitingRequest[] | null;
  onRetry: () => void;
  /** The request whose preview is open, with what would be sent. */
  open: { request: WaitingRequest; decision: 'agree' | 'refuse' } | null;
  onOpen: (request: WaitingRequest, decision: 'agree' | 'refuse') => void;
  onClose: () => void;
  /** Resolves to `false` when the server refused: the card then says why and stays open. */
  onConfirm: () => Promise<boolean>;
  error: Extract<DecideResult, { ok: false }>['error'] | null;
};
