// A company's places and its owner, from its people page in the console (AIV-P2-205, ADR-029 points 6 and 10). Pure:
// no React, no I/O (ADR-003). Types only from the modules: this file reaches the browser.
import type { Money, SubscriptionErrorCode } from '@credalent/billing';
import type { WorkspaceErrorCode } from '@credalent/workspaces';
import { z } from 'zod';

/** `MIN_REASON_LENGTH` of `@credalent/workspaces`, which the server applies; `company.test.ts` holds them equal. */
export const MIN_REASON = 10;
const reason = z.string().trim().min(MIN_REASON).max(500);
/** Whether a reason is long enough to send; here, not from `workspaces.ts`, which brings the module into the browser. */
export const reasonReady = (text: string) => text.trim().length >= MIN_REASON;

/**
 * The Places card: places used and places the company has; `alone` when the caller's role needs no second person, and
 * `tells` when the company's owner gets an email about more places. `waiting`: the places a request that waits for a
 * second person asks for, or null.
 */
export type CompanyPlaces = { used: number; places: number; alone: boolean; tells: boolean; waiting: number | null };

/** What more places would do, computed on the server. `amounts` only for a role that sees plans and prices. */
export type PlacesPreview = {
  used: number;
  from: number;
  to: number;
  basedOn: number;
  /** The next renewal's invoice before VAT, without the change and with it. */
  amounts: { currentNext: Money; next: Money; renewsOn: string } | null;
};

export const previewPlacesSchema = z.object({ workspaceId: z.uuid(), members: z.number().int().min(1).max(10_000) });
/** No amount, plan or day is ever sent: the server reads them. */
export const givePlacesSchema = previewPlacesSchema.extend({
  requestKey: z.uuid(),
  basedOn: z.number().int().min(0),
  reason,
});
export type GivePlacesRequest = z.input<typeof givePlacesSchema>;
/** The most places the card's "one place more" goes to; the schema's own limit. */
export const MAX_PLACES = 10_000;

export type PlacesRefusal = SubscriptionErrorCode | 'failed';
export type PlacesResult<T> = { ok: true; value: T } | { ok: false; error: PlacesRefusal; seats?: number | undefined };

/** Why "Change owner" cannot be asked for now, as the workspace's own rules say it. */
export type OwnerRefusal = Extract<
  WorkspaceErrorCode,
  | 'status_conflict'
  | 'no_owner'
  | 'not_admin'
  | 'undo_open'
  | 'owner_change_waiting'
  | 'owner_not_told'
  | 'reason_required'
>;

/** The "Change the owner" card: names only, of the admins who could become the owner. */
export type CompanyOwnerCard = {
  admins: { id: string; name: string }[];
  /** A change two people agreed to, which the owner can still stop. */
  waiting: { to: string | null; applyAt: Date } | null;
  unavailable: OwnerRefusal | null;
  waitDays: number;
  /** A request to change the owner waits for a second person. */
  asked: boolean;
  /** Who that request would make the owner, so a second asker sees it is not their own choice that waits. */
  askedFor: string | null;
};

export const changeOwnerSchema = z.object({ workspaceId: z.uuid(), toUserId: z.uuid(), reason });
export type OwnerInput = z.infer<typeof changeOwnerSchema>;
export type OwnerResult = { ok: true } | { ok: false; error: OwnerRefusal | 'not_found' | 'failed' };

/** What a second person reads before agreeing to a change of owner. */
export type OwnerPreview = {
  /** The owner now and when they were last active; null for a workspace with none. `lastActiveAt` null: never seen. */
  current: { name: string; lastActiveAt: Date | null } | null;
  next: string | null;
  waitDays: number;
};

/** What "Save 12 places" did: given at once, or asked of a second person (an operator Admin). */
export type PlacesGiven = 'given' | 'waiting';

/** The Places card as its controller holds it. `places` null: "Not available for this workspace." */
export type PlacesCardView = {
  places: CompanyPlaces | null;
  /** The places chosen with "one place less" and "one place more": never below what the company has. */
  members: number;
  onLess: () => void;
  onMore: () => void;
  reason: string;
  onReason: (reason: string) => void;
  /** The preview is being read. */
  pending: boolean;
  /** Reads the preview and opens it. */
  onSave: () => void;
  preview: PlacesPreview | null;
  onClosePreview: () => void;
  /** Resolves false when nothing was given, with `error` set. */
  onConfirm: () => Promise<boolean>;
  error: PlacesRefusal | null;
  done: PlacesGiven | null;
};

/** The "Change the owner" card as its controller holds it. */
export type OwnerCardView = {
  card: CompanyOwnerCard;
  /** The admin chosen in the list: the first until another is picked. */
  toUserId: string;
  onChoose: (userId: string) => void;
  reason: string;
  onReason: (reason: string) => void;
  pending: boolean;
  onAsk: () => void;
  error: Extract<OwnerResult, { ok: false }>['error'] | null;
  /** A second person was asked in this visit. */
  asked: boolean;
};
