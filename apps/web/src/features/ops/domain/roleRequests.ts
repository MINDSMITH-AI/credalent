// The website's role requests in the console (AIV-P5-016). Pure: no React, no I/O (ADR-003). The URL holds a filter and
// a page number only, and a request is named by its opaque id (AGENTS.md 1.2).
import {
  DECLINE_NOTE_MIN,
  ROLE_REQUEST_STATUSES,
  type RoleRequestRecord,
  type RoleRequestStatus,
} from '@credalent/ops';
import { z } from 'zod';

export const ROLE_REQUEST_PAGE_SIZE = 10;
export const DECLINE_NOTE_MAX = 500;

export const roleRequestParamsSchema = z.object({
  filter: z.enum(ROLE_REQUEST_STATUSES).catch('open'),
  page: z.coerce.number().int().min(1).catch(1),
});

export const roleRequestsHref = (filter: RoleRequestStatus, page = 1) => {
  const query = new URLSearchParams();
  if (filter !== 'open') query.set('filter', filter);
  if (page > 1) query.set('page', String(page));
  return `/ops/requests${query.size ? `?${query}` : ''}` as const;
};

export const handleSchema = z.strictObject({ id: z.uuid() });
export const declineSchema = z.strictObject({
  id: z.uuid(),
  note: z.string().trim().min(DECLINE_NOTE_MIN).max(DECLINE_NOTE_MAX),
});

export type RoleRequestList = {
  filter: RoleRequestStatus;
  page: number;
  counts: Record<RoleRequestStatus, number>;
  rows: RoleRequestRecord[];
};

/** One open request's two actions. */
export type RoleRequestActionsView = {
  handling: boolean;
  onHandle: () => void;
  failed: boolean;
  declineOpen: boolean;
  onDeclineOpenChange: (open: boolean) => void;
  note: string;
  onNoteChange: (note: string) => void;
  canDecline: boolean;
  onDecline: () => Promise<void>;
};

export const canDecline = (note: string) => declineSchema.shape.note.safeParse(note).success;
