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
import { OperatorError, teamRole, utcDay, type Operator } from '../domain/operators.ts';
import type { OperatorRole } from '../domain/permissions.ts';
import {
  isConfiguredOwner,
  mayReceiveWork,
  resendNeedsAsking,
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
/** The person an invitation is for, as the rules see them: nobody on the team yet, with the invited role. */
const invitee = (role: OperatorRole): TeamTarget => ({ userId: null, role, configured: false });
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

  /** A last day is today (UTC, on the injected clock) or later: access works through it. */
  const notPast = (lastDay: string | null) => {
    if (lastDay !== null && lastDay < utcDay(now())) throw new OperatorError('last_day_past');
  };

  /**
   * Whether the person who sent an invitation could still send it now: on the team, not paused, inside their last
   * day, with a role the rules let invite that role (an Owner invitation: still an Owner, as a second person's
   * agreement needs of its asker). An invitation outlives none of its inviter's access. Their row is read under a
   * lock, or with none for a page that only shows (`'read'`).
   */
  const inviterStillMay = async (store: OperatorStore, invitation: OperatorInvitation, lock?: 'read') => {
    const row = await store.byUserId(invitation.invitedBy, lock);
    const role = row ? teamRole(row, configuredOwners(), now()) : null;
    if (!role) return false;
    const { invitedBy: userId, lastDay } = invitation;
    return !('refused' in teamRule({ userId, role }, 'invite', invitee(invitation.role), { lastDay }));
  };

  /**
   * Whether a pending invitation's link can be used now: inside its 7 days, sent by someone who could still send it,
   * and not for an access whose last day has already passed.
   */
  const usable = async (store: OperatorStore, invitation: OperatorInvitation, lock?: 'read') =>
    invitationOpen(invitation, now()) &&
    (invitation.lastDay === null || invitation.lastDay >= utcDay(now())) &&
    (await inviterStillMay(store, invitation, lock));

  /**
   * An invitation with everything a change to it needs locked, in the one order every team change takes: the Owner
   * rows (the caller's, through `actor` or `store.lockOwners`), then the inviter's row, then the invitation. It is
   * found without a lock first, only to learn who sent it; every change holds the Owner rows' lock, so the inviter
   * cannot be replaced in between.
   */
  const locked = async (store: OperatorStore, by: Parameters<OperatorStore['invitation']>[0]) => {
    const seen = await store.invitation(by, 'read');
    if (!seen) return null;
    await store.byUserId(seen.invitedBy);
    const invitation = await store.invitation({ id: seen.id });
    return invitation && { invitation, usable: await usable(store, invitation) };
  };

  /** Ends a pending invitation, audited `operator.invitation_withdrawn` in the name of who ended it. */
  const withdraw = async (store: OperatorStore, actorId: string, invitation: OperatorInvitation) => {
    await store.closeInvitation(invitation.id, 'revokedAt', now());
    await store.recordPlatform({
      actorId,
      action: 'operator.invitation_withdrawn',
      subject: subject(invitation),
      before: invitationValues(invitation),
    });
  };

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
    const found = await locked(store, { id: invitationId });
    if (!found || !invitationPending(found.invitation)) throw new OperatorError('invitation_invalid');
    const { invitation } = found;
    await allow(store, teamRule(me, action, invitee(invitation.role)), {});
    // One Owner alone never brings an Owner invitation back: its agreement ran out with its link, or with the standing
    // of the Owner who asked for it.
    if (action === 'resend' && resendNeedsAsking(invitation.role, found.usable))
      throw new OperatorError('invitation_expired');
    return invitation;
  };

  return {
    /**
     * One invitation per address, all or none, each with a new single-use link valid 7 days; `withLink` queues its
     * email. An address that already holds the same open invitation gets no second one (`token: null`); one on other
     * terms is refused (`already_invited`); an expired one is taken back under the rules, audited, and replaced. Throws
     * `already_on_team`, `already_invited`, `last_day_past`, the rules' refusal, or `second_person`.
     */
    async invite(
      { actorId, emails, role, lastDay }: InviteInput,
      options: TeamOptions & { withLink?: WithLink } = {},
    ): Promise<Invited[]> {
      const addresses = [...new Set(emails.map((email) => email.trim().toLowerCase()))].toSorted();
      const invited = await run(options, async (store) => {
        const me = await actor(store, actorId);
        notPast(lastDay);
        await allow(store, teamRule(me, 'invite', invitee(role), { lastDay }), options);
        const at = now();
        // Every address is checked before the first invitation is written, so one refusal sends nothing.
        const waiting = new Map<string, { invitation: OperatorInvitation; usable: boolean }>();
        for (const email of addresses) {
          const onTeam = await store.byEmail(email);
          // The left-over row of an Owner taken off the configured list is nobody on the team (operators.ts `add`).
          if (configuredOwners().has(email) || (onTeam && !onTeam.fromConfig))
            throw new OperatorError('already_on_team');
          const found = await locked(store, { pendingEmail: email });
          if (!found) continue;
          const held = found.invitation;
          waiting.set(email, found);
          if (found.usable) {
            // The same invitation again sends nothing; other terms never replace an open one silently, so an agreed
            // Owner invitation cannot be spent on nothing.
            if (held.role !== role || held.lastDay !== lastDay) throw new OperatorError('already_invited');
          } else {
            // One whose link no longer works (expired, its inviter gone, its last day passed) is taken back to make
            // room: only by someone the rules let take it back.
            const ruling = teamRule(me, 'take_back', invitee(held.role));
            if ('refused' in ruling) throw new OperatorError(ruling.refused);
          }
        }
        const done: Invited[] = [];
        for (const email of addresses) {
          const held = waiting.get(email);
          if (held?.usable) {
            done.push({ invitation: held.invitation, token: null });
            continue;
          }
          if (held) await withdraw(store, actorId, held.invitation);
          const token = newToken();
          const invitation = await store.insertInvitation({
            email,
            role,
            lastDay,
            invitedBy: actorId,
            createdAt: at,
            expiresAt: invitationExpiry(at),
            tokenHash: hashToken(token),
          });
          // Every team change holds the Owner rows' lock, so nobody else invited this address since it was read.
          if (!invitation) throw new OperatorError('already_invited');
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
        // A last day that has passed cannot be sent again: invite the person again with a new one.
        notPast(invitation.lastDay);
        const token = newToken();
        // The person who sends it again answers for it from now on, so the link is as good as their access, not the
        // first sender's. An Owner invitation keeps the Owner who asked for it: their agreement is what it rests on.
        const link = {
          tokenHash: hashToken(token),
          expiresAt: invitationExpiry(now()),
          invitedBy: invitation.role === 'owner' ? invitation.invitedBy : input.actorId,
        };
        if (!(await store.replaceInvitationLink(invitation.id, link))) throw new OperatorError('invitation_invalid');
        const sent = { ...invitation, expiresAt: link.expiresAt, invitedBy: link.invitedBy };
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
        await withdraw(store, input.actorId, await pending(store, input.actorId, input.invitationId, 'take_back'));
      });
    },

    /**
     * Invitations neither accepted nor taken back, oldest first, for the team list, each with whether its link still
     * works. Holds employees' emails.
     */
    invitations: (): Promise<(OperatorInvitation & { usable: boolean })[]> =>
      inTransaction(async (store) => {
        const listed = [];
        // No lock: the list only shows whether each link still works (in time, its inviter still able, its last day ahead).
        for (const invitation of await store.pendingInvitations())
          listed.push({ ...invitation, usable: await usable(store, invitation, 'read') });
        return listed;
      }),

    /** The invitation behind a link and whether it can still be used, for the accept page; null for a link that matches none. */
    findInvitation(token: string): Promise<{ invitation: OperatorInvitation; open: boolean } | null> {
      return inTransaction(async (store) => {
        // The public page's read: no lock at all, so opening a link never waits on, or blocks, a team change.
        const invitation = await store.invitation({ tokenHash: hashToken(token) }, 'read');
        return invitation && { invitation, open: await usable(store, invitation, 'read') };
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
        // The one lock order of every team change: the Owner rows, the inviter's row, then the invitation.
        await store.lockOwners();
        const found = await locked(store, { tokenHash: hashToken(token) });
        // Expired, taken back, used, its last day passed, or its inviter removed, paused, ended or moved to a role
        // that may not invite this one: the link is dead.
        if (!found?.usable) throw new OperatorError('invitation_invalid');
        const { invitation } = found;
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
          await allow(
            store,
            teamRule(me, 'change_role', asTarget(target), { role: input.role, lastDay: target.lastDay }),
            options,
          );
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
     * Sets or clears a person's last day (a UTC day, today or later; an Owner has none), audited `operator.changed`
     * last. Throws the rules' refusal, `last_day_past`, `not_found` or `unchanged`.
     */
    async setLastDay(input: { actorId: string; operatorId: string; lastDay: string | null }): Promise<void> {
      await inTransaction((store) =>
        within.change(store, input, async (target) => {
          const me = await actor(store, input.actorId);
          notPast(input.lastDay);
          await allow(store, teamRule(me, 'set_last_day', asTarget(target), { lastDay: input.lastDay }), {});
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
          if (!target.userId) return;
          // The invitations they sent and nobody accepted end with their access, each audited.
          for (const invitation of await store.pendingInvitations())
            if (invitation.invitedBy === target.userId) await withdraw(store, actorId, invitation);
          if (!handOver) return;
          const held = await handOver(store.tx, { actorId, fromUserId: target.userId, toUserId });
          if (held > 0 && toUserId === null) throw new OperatorError('hand_over_first');
        }),
      );
    },

    /**
     * "Sign out everywhere": the rules are asked under the team's locks, then, with that transaction committed and no
     * lock or connection held, `revoke` ends every session of the person (identity's `revokeSessions`, on its own
     * connection), and `operator.signed_out` is audited after it. False, doing nothing, for a person who has never
     * signed in. Throws the rules' refusal or `not_found`. The revoke commits before its audit entry (named in AGENTS.md
     * 3.6): a failed audit write leaves the sessions ended and tells the caller it failed, never the other way round.
     */
    async signOut(
      input: { actorId: string; operatorId: string },
      revoke: (userId: string) => Promise<void>,
    ): Promise<boolean> {
      const target = await inTransaction(async (store) => {
        const me = await actor(store, input.actorId);
        const row = await store.byId(input.operatorId);
        if (!row) throw new OperatorError('not_found');
        await allow(store, teamRule(me, 'sign_out', asTarget(row)), {});
        return row;
      });
      if (!target.userId) return false;
      await revoke(target.userId);
      try {
        await inTransaction((store) =>
          store.recordPlatform({
            actorId: input.actorId,
            action: 'operator.signed_out',
            subject: { type: 'operator', id: target.id },
          }),
        );
      } catch {
        // The sessions have ended: say exactly that, so nobody is told that nothing changed.
        throw new OperatorError('signed_out_unrecorded');
      }
      return true;
    },
  };
}
