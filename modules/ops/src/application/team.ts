// What the console does to the operator team (AIV-P2-202, AIV-P2-203): invitations, a role change, a pause, a removal
// with its hand-over, and signing a person out. Every use case reads the acting person's role from their own locked row
// and asks the team rules (domain/teamRules.ts) before it writes, so no caller can skip them; each is audited last.
import type { Tx } from '@credalent/db/client';
import {
  hashToken,
  invitationExpiry,
  invitationOpen,
  invitationPending,
  newToken,
  type OperatorInvitation,
} from '../domain/invitations.ts';
import { OperatorError, teamRole, type Operator } from '../domain/operators.ts';
import type { OperatorRole } from '../domain/permissions.ts';
import {
  isConfiguredOwner,
  mayReceiveWork,
  teamRule,
  type TeamActor,
  type TeamRuling,
  type TeamTarget,
} from '../domain/teamRules.ts';
import { operatorUseCases, type OperatorPorts, type OperatorStore, type TeamMember } from './operators.ts';

/**
 * `agreed`: a second person's agreement (`ApprovalsContract.agree`), run in the change's transaction before its writes;
 * a change the rules allow only with one is refused (`second_person`) without it. `check`: run the change and roll it
 * back, to learn whether it would be refused before a second person is asked; nothing is written, sent or audited.
 */
export type TeamOptions = { agreed?: (tx: Tx) => Promise<void>; check?: true };

export type InviteInput = { actorId: string; emails: readonly string[]; role: OperatorRole; lastDay: string | null };
/** `token` is the link's secret, given once; null when the address already held an open invitation (nothing was sent). */
export type Invited = { invitation: OperatorInvitation; token: string | null };
/** Runs in the invitation's transaction with its new link, before the audit entry: where its email is queued. */
export type WithLink = (tx: Tx, invitation: OperatorInvitation, token: string) => Promise<void>;

/** One person on the team for their own page: when they joined, and the user id their sessions belong to. */
export type TeamPerson = TeamMember & { joinedAt: Date };

const DRY_RUN = Symbol('dry run');

/** Throws the rules' refusal; a change that needs a second person runs their agreement, or is refused without one. */
const allow = async (store: OperatorStore, ruling: TeamRuling, { agreed, check }: TeamOptions) => {
  if ('refused' in ruling) throw new OperatorError(ruling.refused);
  if (ruling.secondPerson && !agreed && !check) throw new OperatorError('second_person');
  await agreed?.(store.tx);
};

const invitationValues = ({ role, lastDay }: Pick<OperatorInvitation, 'role' | 'lastDay'>) => ({
  operatorRole: role,
  ...(lastDay !== null && { operatorLastDay: lastDay }),
});
const subject = (invitation: Pick<OperatorInvitation, 'id'>) =>
  ({ type: 'operator_invitation', id: invitation.id }) as const;

export function teamUseCases(ports: OperatorPorts) {
  const { inTransaction, configuredOwners, now, handOver } = ports;
  const { within, list } = operatorUseCases(ports);

  const asTarget = (row: Operator): TeamTarget => ({
    userId: row.userId,
    role: isConfiguredOwner(row, configuredOwners()) ? 'owner' : row.role,
    configured: isConfiguredOwner(row, configuredOwners()),
  });

  /**
   * Who acts, from their own row: the Owner rows are locked first (as every team change does, so two changes take
   * turns), then theirs is read under a lock, so the role the rules see is the role they hold when the change commits.
   */
  const actor = async (store: OperatorStore, actorId: string): Promise<TeamActor> => {
    await store.lockOwners();
    const row = await store.byUserId(actorId);
    const role = row ? teamRole(row, configuredOwners(), now()) : null;
    if (!role) throw new OperatorError('role_refused');
    return { userId: actorId, role };
  };

  /** One transaction; with `check`, rolled back whatever happens, and its refusal still thrown. */
  const run = async <T>(options: TeamOptions, work: (store: OperatorStore) => Promise<T>): Promise<T | undefined> => {
    if (!options.check) return inTransaction(work);
    try {
      await inTransaction(async (store) => {
        await work(store);
        throw DRY_RUN;
      });
    } catch (error) {
      if (error !== DRY_RUN) throw error;
    }
    return undefined;
  };

  /** The pending invitation, locked, once the rules let the actor act on it. */
  const pending = async (
    store: OperatorStore,
    actorId: string,
    invitationId: string,
    action: 'resend' | 'take_back',
  ) => {
    const me = await actor(store, actorId);
    const invitation = await store.invitation({ id: invitationId });
    if (!invitation || !invitationPending(invitation)) throw new OperatorError('invitation_invalid');
    await allow(store, teamRule(me, action, { userId: null, role: invitation.role, configured: false }), {});
    return invitation;
  };

  return {
    /**
     * One invitation per address, all or none, each with a new single-use link valid 7 days; `withLink` queues its
     * email. An address that already holds an open invitation gets no second one (`token: null`); an expired one is
     * closed and replaced. Throws `already_on_team`, the rules' refusal, or `second_person`.
     */
    async invite(
      { actorId, emails, role, lastDay }: InviteInput,
      options: TeamOptions & { withLink?: WithLink } = {},
    ): Promise<Invited[]> {
      const addresses = [...new Set(emails.map((email) => email.trim().toLowerCase()))].toSorted();
      const invited = await run(options, async (store) => {
        const me = await actor(store, actorId);
        await allow(store, teamRule(me, 'invite', { userId: null, role, configured: false }, { lastDay }), options);
        const at = now();
        const done: Invited[] = [];
        // Every address is checked before the first invitation is written, so one refusal sends nothing.
        for (const email of addresses) {
          const onTeam = await store.byEmail(email);
          // The left-over row of an Owner taken off the configured list is nobody on the team (operators.ts `add`).
          if (configuredOwners().has(email) || (onTeam && !onTeam.fromConfig))
            throw new OperatorError('already_on_team');
        }
        for (const email of addresses) {
          const token = newToken();
          const fresh = { email, role, lastDay, invitedBy: actorId, createdAt: at, expiresAt: invitationExpiry(at) };
          let invitation = await store.insertInvitation({ ...fresh, tokenHash: hashToken(token) });
          if (!invitation) {
            const waiting = await store.invitation({ pendingEmail: email });
            if (waiting && invitationOpen(waiting, at)) {
              done.push({ invitation: waiting, token: null });
              continue;
            }
            if (waiting) await store.closeInvitation(waiting.id, 'revokedAt', at);
            invitation = await store.insertInvitation({ ...fresh, tokenHash: hashToken(token) });
            if (!invitation) throw new Error('ops.operator_invitation: no row after closing the expired one');
          }
          await options.withLink?.(store.tx, invitation, token);
          await store.recordPlatform({
            actorId,
            action: 'operator.invited',
            subject: subject(invitation),
            after: invitationValues(invitation),
          });
          done.push({ invitation, token });
        }
        return done;
      });
      return invited ?? [];
    },

    /** "Send again": a new link, the old one ends, the 7 days restart. Throws `invitation_invalid` or the rules' refusal. */
    resendInvitation(input: { actorId: string; invitationId: string }, withLink?: WithLink): Promise<Invited> {
      return inTransaction(async (store) => {
        const invitation = await pending(store, input.actorId, input.invitationId, 'resend');
        const token = newToken();
        const expiresAt = invitationExpiry(now());
        if (!(await store.replaceInvitationLink(invitation.id, hashToken(token), expiresAt)))
          throw new OperatorError('invitation_invalid');
        const sent = { ...invitation, expiresAt };
        await withLink?.(store.tx, sent, token);
        await store.recordPlatform({
          actorId: input.actorId,
          action: 'operator.invitation_resent',
          subject: subject(invitation),
          after: invitationValues(invitation),
        });
        return { invitation: sent, token };
      });
    },

    /** "Take back": the link stops working at once. Throws `invitation_invalid` or the rules' refusal. */
    async takeBackInvitation(input: { actorId: string; invitationId: string }): Promise<void> {
      await inTransaction(async (store) => {
        const invitation = await pending(store, input.actorId, input.invitationId, 'take_back');
        await store.closeInvitation(invitation.id, 'revokedAt', now());
        await store.recordPlatform({
          actorId: input.actorId,
          action: 'operator.invitation_withdrawn',
          subject: subject(invitation),
          before: invitationValues(invitation),
        });
      });
    },

    /** Invitations neither accepted nor taken back, oldest first, for the team list. Holds employees' emails. */
    invitations: (): Promise<OperatorInvitation[]> => inTransaction((store) => store.pendingInvitations()),

    /** The invitation behind a link and whether it can still be used, for the accept page; null for a link that matches none. */
    findInvitation(token: string): Promise<{ invitation: OperatorInvitation; open: boolean } | null> {
      return inTransaction(async (store) => {
        const invitation = await store.invitation({ tokenHash: hashToken(token) });
        return invitation && { invitation, open: invitationOpen(invitation, now()) };
      });
    },

    /**
     * The signed-in person accepts: their verified email must be the invited one and their sign-in must have proven a
     * second factor. In one transaction they join the team with the invited role and last day (the `add` write, audited
     * `operator.added` in the inviter's name), the link is used up, and `operator.invitation_accepted` is last. It grants
     * nothing in any workspace. Throws `invitation_invalid` (no such link, expired, taken back or used),
     * `invitation_email`, `second_factor` or `already_on_team`.
     */
    acceptInvitation(user: { userId: string; email: string; mfaAt: Date | null }, token: string): Promise<void> {
      return inTransaction(async (store) => {
        const invitation = await store.invitation({ tokenHash: hashToken(token) });
        if (!invitation || !invitationOpen(invitation, now())) throw new OperatorError('invitation_invalid');
        if (invitation.email !== user.email.trim().toLowerCase()) throw new OperatorError('invitation_email');
        if (user.mfaAt === null) throw new OperatorError('second_factor');
        const { email, role, lastDay, invitedBy } = invitation;
        const operatorId = await within.add(store, { actorId: invitedBy, email, role, lastDay });
        await store.update(operatorId, { userId: user.userId, mfaAt: user.mfaAt });
        if (!(await store.closeInvitation(invitation.id, 'acceptedAt', now())))
          throw new OperatorError('invitation_invalid');
        await store.recordPlatform({
          actorId: user.userId,
          action: 'operator.invitation_accepted',
          subject: subject(invitation),
          after: invitationValues(invitation),
        });
      });
    },

    /** One person for their page; null when they are not on the team (or are a configured Owner yet to sign in). */
    async person(operatorId: string): Promise<TeamPerson | null> {
      const member = (await list()).find((each) => each.id === operatorId);
      const joinedAt = member && (await inTransaction((store) => store.joinedAt(operatorId)));
      return member && joinedAt ? { ...member, joinedAt } : null;
    },

    /**
     * A new role for a person, audited `operator.changed` last; `told` queues their email in the same transaction.
     * Throws the rules' refusal, `second_person`, `not_found`, `unchanged` or `two_owners`.
     */
    async changeRole(
      input: { actorId: string; operatorId: string; role: OperatorRole },
      options: TeamOptions & { told?: (tx: Tx, person: Operator) => Promise<void> } = {},
    ): Promise<void> {
      await run(options, (store) =>
        within.change(store, input, async (target) => {
          const me = await actor(store, input.actorId);
          await allow(store, teamRule(me, 'change_role', asTarget(target), { role: input.role }), options);
          await options.told?.(store.tx, target);
        }),
      );
    },

    /** "Pause access" and its undo: a paused person's next request is refused, and resuming gives the same role back. */
    async setPaused(input: { actorId: string; operatorId: string; paused: boolean }): Promise<void> {
      await inTransaction((store) =>
        within.change(store, input, async (target) => {
          const me = await actor(store, input.actorId);
          await allow(store, teamRule(me, input.paused ? 'pause' : 'resume', asTarget(target)), {});
        }),
      );
    },

    /**
     * Removes a person, audited `operator.removed` last. The open work they hold (the `handOver` port) moves first, in
     * the same transaction, to `toUserId`, who must be on the team now with a role that may take it (`receiver_gone`
     * otherwise, and nothing changes); with open work and nobody named it is refused (`hand_over_first`). Throws the
     * rules' refusal, `second_person`, `not_found` or `two_owners`.
     */
    async remove(
      input: { actorId: string; operatorId: string; toUserId: string | null },
      options: TeamOptions = {},
    ): Promise<void> {
      const { actorId, operatorId, toUserId } = input;
      await run(options, (store) =>
        within.remove(store, { actorId, operatorId }, async (target) => {
          const me = await actor(store, actorId);
          await allow(store, teamRule(me, 'remove', asTarget(target)), options);
          if (toUserId !== null) {
            const receiver = await store.byUserId(toUserId);
            const role = receiver && receiver.id !== target.id ? teamRole(receiver, configuredOwners(), now()) : null;
            if (!mayReceiveWork(role)) throw new OperatorError('receiver_gone');
          }
          if (!handOver || !target.userId) return;
          const held = await handOver(store.tx, { actorId, fromUserId: target.userId, toUserId });
          if (held > 0 && toUserId === null) throw new OperatorError('hand_over_first');
        }),
      );
    },

    /**
     * "Sign out everywhere": `revoke` ends every session of the person (identity's `revokeSessions`), then
     * `operator.signed_out` is audited. False, doing nothing, for a person who has never signed in. Throws the rules'
     * refusal or `not_found`.
     * shortcut: `revoke` commits on its own connection before the audit entry does, so a failed audit write leaves the
     * sessions ended and tells the caller it failed; give identity a transaction to join when one is needed elsewhere.
     */
    signOut(
      input: { actorId: string; operatorId: string },
      revoke: (userId: string) => Promise<void>,
    ): Promise<boolean> {
      return inTransaction(async (store) => {
        const me = await actor(store, input.actorId);
        const target = await store.byId(input.operatorId);
        if (!target) throw new OperatorError('not_found');
        await allow(store, teamRule(me, 'sign_out', asTarget(target)), {});
        if (!target.userId) return false;
        await revoke(target.userId);
        await store.recordPlatform({
          actorId: input.actorId,
          action: 'operator.signed_out',
          subject: { type: 'operator', id: target.id },
        });
        return true;
      });
    },
  };
}
