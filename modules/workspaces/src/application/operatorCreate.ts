import { newTrialEnd, TRIAL_SEATS } from '../domain/trial.ts';
import { invitationExpiry, type Invitation } from '../domain/invitation.ts';
import { withDefaults } from '../domain/settings.ts';
import { WorkspaceError, type WorkspaceType } from '../domain/workspace.ts';
import { hashToken, newToken } from './invitations.ts';
import type { WorkspaceStore } from './workspaces.ts';

export type OperatorCreatePorts<Tx> = {
  inWorkspace<T>(workspaceId: string, work: (store: WorkspaceStore, tx: Tx) => Promise<T>): Promise<T>;
  /** Whether any workspace on the platform has this name, ignoring case. */
  nameTaken(name: string): Promise<boolean>;
  newId(): string;
  now(): Date;
};

/** `requestKey` is the new workspace's id, so a request sent twice creates one (the primary key). */
export type OperatorCreateInput = {
  operatorId: string;
  requestKey: string;
  name: string;
  type: WorkspaceType;
  adminEmail: string;
};

export type OperatorCreated<Tx> = { tx: Tx; invitation: Invitation; token: string };

/**
 * A workspace created for a customer from the operator console (AIV-P5-056): on trial, empty, with an invitation for its
 * first admin and no member at all (ADR-012 point 3). Callers check the operator policy.
 */
export function operatorCreateUseCases<Tx>({ inWorkspace, nameTaken, newId, now }: OperatorCreatePorts<Tx>) {
  const exists = (id: string) => inWorkspace(id, async (store) => (await store.findWorkspace(id)) !== null);
  return {
    /**
     * `alongside` queues the invitation email in the same transaction. Returns the link's token, or null for a request
     * already applied. Throws `WorkspaceError` (`name_taken`).
     */
    async createForCustomer(
      { operatorId, requestKey: id, name, type, adminEmail }: OperatorCreateInput,
      alongside?: (created: OperatorCreated<Tx>) => Promise<void>,
    ): Promise<{ token: string; expiresAt: Date } | null> {
      if (await exists(id)) return null;
      // shortcut: two operators creating the same name at the same moment both pass; add a unique index when
      // self sign-up also refuses a taken name.
      if (await nameTaken(name)) {
        // The name may be this request's own, committed since the check above.
        if (await exists(id)) return null;
        throw new WorkspaceError('name_taken');
      }
      try {
        return await inWorkspace(id, async (store, tx) => {
          await store.insertWorkspace({
            id,
            type,
            name,
            company: name,
            hiringFocus: '',
            hiringFocusOther: null,
            synthetic: false,
            status: 'active',
            trialEndsOn: newTrialEnd(now()),
            trialSeats: TRIAL_SEATS,
          });
          const token = newToken(id);
          const invitation = await store.insertInvitation(id, {
            id: newId(),
            email: adminEmail.trim().toLowerCase(),
            name: null,
            role: 'admin',
            title: null,
            jobIds: [],
            clientIds: [],
            groupId: null,
            channel: alongside ? 'email' : 'link',
            words: null,
            invitedBy: operatorId,
            expiresAt: invitationExpiry(now(), withDefaults(null).invitationDays),
            tokenHash: hashToken(token),
          });
          await alongside?.({ tx, invitation, token });
          // The invitation by id, never its address (AGENTS.md 1.2). Last (AGENTS.md 3.6).
          await store.operatorAudit(id, operatorId, {
            action: 'workspace.created_by_operator',
            subject: { type: 'workspace', id },
            note: 'Created from the console',
            after: { invitationId: invitation.id },
          });
          return { token, expiresAt: invitation.expiresAt };
        });
      } catch (error) {
        // The same request sent at the same moment loses on the primary key.
        if (await exists(id)) return null;
        throw error;
      }
    },
  };
}
