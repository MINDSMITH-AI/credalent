import { invitationExpiry, invitationState, type Invitation } from '../domain/invitation.ts';
import { withDefaults } from '../domain/settings.ts';
import { recruits } from '../domain/permissions.ts';
import { onTeam, WorkspaceError, type Role } from '../domain/workspace.ts';
import { hashToken, newToken } from './invitations.ts';
import type { WorkspaceStore } from './workspaces.ts';

/**
 * What an operator may read of a company's people (AIV-P2-204, ADR-029 point 7): opaque user ids, each one's workspace
 * role, and the invitations nobody accepted yet. No job, grant, client or candidate; names come from identity by id.
 */
export type CompanyPeople = {
  /**
   * The people on the team, oldest first: active, or paused. `usesPlace`: the owner, admins and recruiters use a place;
   * hiring owners and interviewers are free (ADR-029 point 12, the rule `seatsUsed` counts by).
   */
  members: { userId: string; role: Role; paused: boolean; usesPlace: boolean }[];
  /** Invitations neither accepted nor taken back, newest first; `expired`: its link no longer opens anything. */
  invitations: { id: string; email: string; role: Role; invitedBy: string; sentAt: Date; expired: boolean }[];
};

/** The one way into a workspace nobody has joined (AIV-P5-084). `expired`: its link no longer opens anything. */
export type FirstAdminInvitation = { id: string; email: string; expiresAt: Date; expired: boolean };

export type CompanyPeoplePorts<Tx> = {
  inWorkspace<T>(workspaceId: string, work: (store: WorkspaceStore, tx: Tx) => Promise<T>): Promise<T>;
  newId(): string;
  now(): Date;
};

/** An operator's own id comes from the session, never the form; the member and the invitation are named by opaque id. */
export type SignInHelpInput = { operatorId: string; workspaceId: string; userId: string };
export type ResendInvitationInput = { operatorId: string; workspaceId: string; invitationId: string };
/** `channel`: `link` where no email is sent, so the operator is given the link once. */
export type FirstAdminInput = ResendInvitationInput & { channel: 'email' | 'link' };
/**
 * `joined`: someone is a member already. `changed`: not the invitation the operator saw (a second press, or another
 * operator). Nothing changed in either.
 */
export type FirstAdminResult = 'sent' | 'not_active' | 'joined' | 'changed';

/** Anyone who ever joined, removed and paused included: from then on the company manages its own invitations. */
const joined = async (store: WorkspaceStore, workspaceId: string) => (await store.listMembers(workspaceId)).length > 0;
const firstAdminOf = async (store: WorkspaceStore, workspaceId: string) =>
  (await store.listInvitations(workspaceId)).find((i) => i.role === 'admin');

/**
 * A company's people for the operator console (AIV-P2-204). Every call runs inside withWorkspace(<that workspace>) as
 * the app role, under the unchanged tenant policies (ADR-012 point 6). Callers check the platformOperator policy first.
 */
export function companyPeopleUseCases<Tx>({ inWorkspace, newId, now }: CompanyPeoplePorts<Tx>) {
  const linkEnd = async (store: WorkspaceStore, workspaceId: string) =>
    invitationExpiry(now(), withDefaults(await store.readSettings(workspaceId)).invitationDays);

  /**
   * One change to the first admin's invitation. The workspace row is held, so two operators' presses run one after the
   * other (an accept takes only a key share). `replace` writes the invitation's row, which waits for an accept in flight
   * and then finds it accepted; membership is asked again after it, so a join at the same moment rolls everything back.
   * `replace` answers null when the invitation is not the one the operator saw; audited last in both logs.
   */
  function onFirstAdmin(
    { operatorId, workspaceId }: FirstAdminInput,
    action: 'invitation.link_reissued' | 'invitation.address_changed',
    replace: (store: WorkspaceStore, tx: Tx) => Promise<{ invitationId: string; replaced?: string } | null>,
  ): Promise<FirstAdminResult> {
    return inWorkspace(workspaceId, async (store, tx): Promise<FirstAdminResult> => {
      if ((await store.lockWorkspace(workspaceId))?.status !== 'active') return 'not_active';
      if (await joined(store, workspaceId)) return 'joined';
      const done = await replace(store, tx);
      // SAFETY: asked again once the invitation's row is written, so an accept that committed meanwhile wins.
      if (await joined(store, workspaceId)) throw new WorkspaceError('already_member');
      if (!done) return 'changed';
      await store.operatorAudit(workspaceId, operatorId, {
        action,
        subject: { type: 'invitation', id: done.invitationId },
        after: { workspaceId, ...(done.replaced && { replacedInvitationId: done.replaced }) },
      });
      return 'sent';
    }).catch((error: unknown) => {
      if (error instanceof WorkspaceError && error.code === 'already_member') return 'joined' as const;
      throw error;
    });
  }

  return {
    /** The first admin's invitation while the workspace is active and has no member; null otherwise. */
    firstAdminInvitation(workspaceId: string): Promise<FirstAdminInvitation | null> {
      return inWorkspace(workspaceId, async (store) => {
        if ((await store.findWorkspace(workspaceId))?.status !== 'active') return null;
        if (await joined(store, workspaceId)) return null;
        const found = await firstAdminOf(store, workspaceId);
        if (!found) return null;
        const { id, email, expiresAt } = found;
        return { id, email, expiresAt, expired: invitationState(found, now()) === 'expired' };
      });
    },

    /**
     * "Send again" for a workspace nobody has joined (AIV-P5-084): a new link to the same address, the old one opens
     * nothing. `seen` is the link's end the operator confirmed, so a second press sends nothing. No place is claimed:
     * with no member and this the one invitation, the company's places are all free.
     */
    resendFirstAdmin(
      input: FirstAdminInput & { seen: Date },
      send: (tx: Tx, invitation: Invitation, token: string) => Promise<void>,
    ): Promise<FirstAdminResult> {
      const { workspaceId, invitationId, seen, channel } = input;
      return onFirstAdmin(input, 'invitation.link_reissued', async (store, tx) => {
        const before = await firstAdminOf(store, workspaceId);
        if (before?.id !== invitationId || before.expiresAt.getTime() !== seen.getTime()) return null;
        const token = newToken(workspaceId);
        const invitation = await store.replaceInvitationToken(
          workspaceId,
          invitationId,
          hashToken(token),
          await linkEnd(store, workspaceId),
          channel,
        );
        if (!invitation) return null;
        await send(tx, invitation, token);
        return { invitationId };
      });
    },

    /**
     * "Change address" (AIV-P5-084): the old invitation is taken back and a new one made and sent, in one transaction,
     * so the old link opens nothing from the moment the new one exists.
     */
    changeFirstAdmin(
      input: FirstAdminInput & { email: string },
      send: (tx: Tx, invitation: Invitation, token: string) => Promise<void>,
    ): Promise<FirstAdminResult> {
      const { operatorId, workspaceId, invitationId, email, channel } = input;
      return onFirstAdmin(input, 'invitation.address_changed', async (store, tx) => {
        if ((await firstAdminOf(store, workspaceId))?.id !== invitationId) return null;
        // SAFETY: the old link ends here, in the new one's transaction.
        if (!(await store.closeInvitation(workspaceId, invitationId, 'revokedAt', now()))) return null;
        const token = newToken(workspaceId);
        const invitation = await store.insertInvitation(workspaceId, {
          id: newId(),
          email: email.trim().toLowerCase(),
          name: null,
          role: 'admin',
          title: null,
          jobIds: [],
          clientIds: [],
          groupId: null,
          channel,
          words: null,
          invitedBy: operatorId,
          expiresAt: await linkEnd(store, workspaceId),
          tokenHash: hashToken(token),
        });
        await send(tx, invitation, token);
        return { invitationId: invitation.id, replaced: invitationId };
      });
    },

    /** Null when there is no such workspace. Only the fields `CompanyPeople` names leave the transaction. */
    listPeople(workspaceId: string): Promise<CompanyPeople | null> {
      return inWorkspace(workspaceId, async (store) => {
        if (!(await store.findWorkspace(workspaceId))) return null;
        const at = now();
        const members = (await store.listMembers(workspaceId)).filter(onTeam);
        const invitations = await store.listInvitations(workspaceId);
        // shortcut: the last send is worked out from the link's end under today's `invitationDays`, so when the setting
        // changed since that send it is off by the difference (never after now, but possibly before the invitation was
        // made); store the time of a send if operators need it exact.
        const linkMs = withDefaults(await store.readSettings(workspaceId)).invitationDays * 86_400_000;
        return {
          members: members.map(({ userId, role, status }) => ({
            userId,
            role,
            paused: status === 'paused',
            usesPlace: recruits(role),
          })),
          invitations: invitations.map((i) => ({
            id: i.id,
            email: i.email,
            role: i.role,
            invitedBy: i.invitedBy,
            sentAt: new Date(Math.min(at.getTime(), i.expiresAt.getTime() - linkMs)),
            expired: invitationState(i, at) === 'expired',
          })),
        };
      });
    },

    /**
     * "Help to sign in", for an active member of an active workspace: `send` queues the email in this transaction and
     * answers false when it sent none (the person had one within the hour); then nothing is audited. Audited last, in
     * the workspace's log as the operator and in the platform log. `not_active`: the workspace is suspended, not
     * approved or still waiting, so nobody signs in to it. Throws `WorkspaceError('not_found')` for anyone who is not an
     * active member here: a paused or removed person is refused on sign-in, and the worker sends them no email.
     */
    helpToSignIn(
      { operatorId, workspaceId, userId }: SignInHelpInput,
      send: (tx: Tx) => Promise<boolean>,
    ): Promise<'sent' | 'limited' | 'not_active'> {
      return inWorkspace(workspaceId, async (store, tx) => {
        // Held to commit like every request context, so a suspension waits.
        if ((await store.shareWorkspace(workspaceId))?.status !== 'active') return 'not_active';
        if ((await store.findMember(workspaceId, userId))?.status !== 'active') throw new WorkspaceError('not_found');
        if (!(await send(tx))) return 'limited';
        await store.operatorAudit(workspaceId, operatorId, {
          action: 'member.sign_in_help_sent',
          subject: { type: 'member', id: userId },
          after: { workspaceId },
        });
        return 'sent';
      });
    },

    /**
     * "Send again", in an active workspace: a new link replaces the invitation's (the old one opens nothing), its days
     * restart, and `send` queues the email with the new token in this transaction. The token goes to `send` and
     * nowhere else. An invitation whose link ended takes a place again when its role uses one (ADR-029 point 12), as the
     * company's own "Send again" does: `placesFull` claims the members limit in this transaction, before anything is
     * written, and `places_full` answers when there is none. `inviterActive` tells `send` whether the inviter is still
     * an active member, so an email is not signed by someone who left. Audited last in both logs. Throws
     * `invitation_invalid` for an unknown, accepted or taken-back invitation, or one of another workspace.
     */
    resendInvitation(
      { operatorId, workspaceId, invitationId }: ResendInvitationInput,
      send: (tx: Tx, invitation: Invitation, token: string, inviterActive: boolean) => Promise<void>,
      placesFull: (tx: Tx) => Promise<boolean>,
    ): Promise<'sent' | 'places_full' | 'not_active'> {
      return inWorkspace(workspaceId, async (store, tx) => {
        if ((await store.shareWorkspace(workspaceId))?.status !== 'active') return 'not_active';
        const before = (await store.listInvitations(workspaceId)).find((i) => i.id === invitationId);
        if (!before) throw new WorkspaceError('invitation_invalid');
        // SAFETY: an open invitation holds its place already; an expired one is counted again, so it is claimed first.
        if (invitationState(before, now()) !== 'open' && recruits(before.role) && (await placesFull(tx)))
          return 'places_full';
        const token = newToken(workspaceId);
        const days = withDefaults(await store.readSettings(workspaceId)).invitationDays;
        const invitation = await store.replaceInvitationToken(
          workspaceId,
          invitationId,
          hashToken(token),
          invitationExpiry(now(), days),
          'email',
        );
        if (!invitation) throw new WorkspaceError('invitation_invalid');
        const inviter = await store.findMember(workspaceId, invitation.invitedBy);
        await send(tx, invitation, token, inviter?.status === 'active');
        await store.operatorAudit(workspaceId, operatorId, {
          action: 'invitation.link_reissued',
          subject: { type: 'invitation', id: invitationId },
          after: { workspaceId },
        });
        return 'sent';
      });
    },
  };
}
