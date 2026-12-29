// The console's "Support access" panel (AIV-P5-060, ADR-030). Pure: no React, no I/O (ADR-003).
import { supportReasonSchema, type SupportAccess } from '@credalent/workspaces';
import { z } from 'zod';

export type AccessState = 'none' | 'requested' | 'approved' | 'refused' | 'ended' | 'taken_back' | 'lapsed' | 'expired';

export type SupportAccessPanel = {
  workspaceId: string;
  state: AccessState;
  /** While waiting or granted, when it ends; for one that ran out, when it did. */
  until: Date | null;
  /** The admins' names, to say whom the request went to; one with no name is left out. */
  admins: string[];
  /** The signed-in operator asked: they may take it back. */
  mine: boolean;
  /** The workspace is active and has an admin: only then can anyone approve, so only then is asking offered. */
  canAsk: boolean;
  /** It is active but no admin has joined yet, so there is nobody to ask. */
  noAdmin: boolean;
};

export function accessPanelOf(
  workspaceId: string,
  access: SupportAccess | null,
  operatorId: string,
  admins: (string | null)[],
  active: boolean,
): SupportAccessPanel {
  const state: AccessState = !access
    ? 'none'
    : access.status !== 'ended'
      ? access.status
      : access.endedBy === null
        ? 'expired'
        : access.endedBy === access.operatorId
          ? 'taken_back'
          : 'ended';
  return {
    workspaceId,
    state,
    until: access && ['requested', 'approved', 'expired'].includes(state) ? access.expiresAt : null,
    admins: admins.filter((name) => name !== null),
    mine: access?.operatorId === operatorId,
    canAsk: active && admins.length > 0,
    noAdmin: active && admins.length === 0,
  };
}

export const askAccessSchema = z.object({ workspaceId: z.uuid(), reason: supportReasonSchema });
export const askFromRequestSchema = z.object({ requestId: z.uuid(), reason: supportReasonSchema });

export type AccessResult = {
  error?: 'reason_required' | 'already_open' | 'not_open' | 'not_available' | 'no_admin' | 'failed';
};

/** What the panel does: ask with a reason, or take it back. */
export type AccessView = {
  busy: boolean;
  error: AccessResult['error'] | undefined;
  onAsk: (reason: string) => void;
  onTakeBack: () => void;
};
