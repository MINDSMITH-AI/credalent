// "Connect Outlook" (AIV-P2-173, ADR-034): a recruiter's own delegated, read-only connection to their mail. Microsoft is
// asked between short transactions, never inside one. No token, code, state, address or Microsoft answer is logged.
import type { Tx } from '@credalent/db';
import type { Vault } from '@credalent/db/vault';
import { JOBS_IN_REACH, type Action, type InWorkspace, type WorkspaceContext } from '@credalent/workspaces';
import { CONNECT_MINUTES, needsAdmin, type OutlookConnection } from '../domain/outlook.ts';

/** The connections over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type OutlookConnectionStore = {
  find(workspaceId: string, userId: string): Promise<OutlookConnection | null>;
  /** Stores the member's one connection, replacing an earlier one. */
  save(connection: OutlookConnection): Promise<void>;
  /** Replaces the refresh token `from` was read with (null: Microsoft ended it); one replaced meanwhile stays. */
  renew(workspaceId: string, userId: string, from: string, to: string | null): Promise<void>;
  /** False when there was nothing to delete. */
  remove(workspaceId: string, userId: string): Promise<boolean>;
};

/** Microsoft's sign-in, the only way out (infrastructure/outlookGraph.ts); every test stubs it. */
export type OutlookAuth = {
  authorizeUrl(request: { state: string; challenge: string }): string;
  exchange(grant: {
    code: string;
    verifier: string;
  }): Promise<{ accessToken: string; refreshToken: string } | 'admin_consent' | 'failed'>;
  refresh(refreshToken: string): Promise<{ accessToken: string; refreshToken: string } | 'access_ended' | 'failed'>;
};

export type OutlookState = { workspaceId: string; userId: string; challenge: string; expiresAt: number };
export type ConnectOutlookOutcome = 'connected' | 'admin_consent' | 'failed';
/** `reconnect`: Microsoft ended the access, and nothing is read until the member connects again. */
export type OutlookStatus = 'none' | 'connected' | 'reconnect';
export type OutlookAccess = { token: string } | 'none' | 'reconnect' | 'failed';

/** Runs `work` in one short transaction of the connection's workspace. */
export type InTx = <T>(work: (tx: Tx) => Promise<T>) => Promise<T>;

export type OutlookConnectionPorts = {
  connectionsFor(tx: Tx): OutlookConnectionStore;
  authorize(ctx: WorkspaceContext, action: Action, resource?: typeof JOBS_IN_REACH): Promise<void>;
  /** Undefined while the app has no Microsoft settings: nothing can be connected or read. */
  microsoft?: { auth: OutlookAuth; vault: Vault<OutlookState> } | undefined;
  audit(
    ctx: WorkspaceContext,
    action: 'intake.outlook_connected' | 'intake.outlook_disconnected',
    userId: string,
    note?: string,
  ): Promise<void>;
  /**
   * Deletes the member's folder links and turns their jobs' Outlook switch off (AIV-P2-174). Returns their
   * subscriptions (AIV-P2-175), and the audit of the switches, written once nothing else is left to change
   * (AGENTS.md 3.6).
   */
  stopLinks(
    ctx: WorkspaceContext,
    userId: string,
  ): Promise<{ subscriptionIds: string[]; audited: () => Promise<void> }>;
  unsubscribe(accessToken: string, subscriptionId: string): Promise<void>;
  /**
   * Reads the member's linked folders again after a new consent, each with a new subscription: a renewal would keep the
   * old `clientState`, which a replaced key no longer accepts. Returns the old subscription ids.
   */
  resumeLinks(ctx: WorkspaceContext): Promise<string[]>;
  now(): Date;
};

export function outlookConnectionUseCases(ports: OutlookConnectionPorts) {
  const { connectionsFor, microsoft, audit, now } = ports;
  // SAFETY: admins and recruiters only, each for their own mailbox: every command below acts on `ctx.userId`.
  // A job action asked over the jobs in reach: `candidate.create` refuses a recruiter in a group outright (it is candidate
  // data, ADR-029 point 11), and connecting their own mailbox reads nobody's.
  // SAFETY: mutation check: asked `candidate.create` here -> outlook.test.ts "in a group" failed
  const connecting = (ctx: WorkspaceContext) => ports.authorize(ctx, 'application.triage', JOBS_IN_REACH);
  // The same people by a read action, so they see and can end their connection while the workspace takes no new work.
  const own = (ctx: WorkspaceContext) => ports.authorize(ctx, 'file.download', JOBS_IN_REACH);

  /** What removes `ids` with the connection's own token, to run after commit. Best effort: they lapse anyway. */
  function cleanup(sealed: string | null | undefined, ids: string[]) {
    const token = sealed && microsoft?.vault.open(sealed);
    return async () => {
      if (!microsoft || !token || ids.length === 0) return;
      const access = await microsoft.auth.refresh(token);
      if (typeof access === 'string') return;
      for (const id of ids) await ports.unsubscribe(access.accessToken, id).catch(() => undefined);
    };
  }

  async function remove(ctx: WorkspaceContext, userId: string, note?: string) {
    const found = await connectionsFor(ctx.tx).find(ctx.workspaceId, userId);
    const links = await ports.stopLinks(ctx, userId);
    const removed = await connectionsFor(ctx.tx).remove(ctx.workspaceId, userId);
    await links.audited();
    if (removed) await audit(ctx, 'intake.outlook_disconnected', userId, note);
    return cleanup(found?.sealedRefreshToken, links.subscriptionIds);
  }

  return {
    available: microsoft !== undefined,

    async getOutlookStatus(ctx: WorkspaceContext): Promise<OutlookStatus> {
      await own(ctx);
      const found = await connectionsFor(ctx.tx).find(ctx.workspaceId, ctx.userId);
      return !found ? 'none' : found.sealedRefreshToken ? 'connected' : 'reconnect';
    },

    /** Where to send the browser, and the verifier it keeps; null without the Microsoft settings. */
    async startOutlookConnect(ctx: WorkspaceContext) {
      await connecting(ctx);
      if (!microsoft) return null;
      const { auth, vault } = microsoft;
      const verifier = vault.newVerifier();
      const challenge = vault.challengeOf(verifier);
      const expiresAt = now().getTime() + CONNECT_MINUTES * 60_000;
      const state = vault.sign({ workspaceId: ctx.workspaceId, userId: ctx.userId, challenge, expiresAt });
      return { url: auth.authorizeUrl({ state, challenge }), verifier };
    },

    async finishOutlookConnect(
      inWorkspace: InWorkspace,
      answer: {
        state: string;
        verifier: string;
        code?: string | undefined;
        error?: string | undefined;
        description?: string | undefined;
      },
    ): Promise<ConnectOutlookOutcome> {
      if (!microsoft) return 'failed';
      const { auth, vault } = microsoft;
      // SAFETY: only the member, workspace and browser that started it, within ten minutes: a state sent to someone else
      // would tie their Credalent account to the sender's mailbox.
      const state = vault.read(answer.state);
      const expected = await inWorkspace(async (ctx) => {
        await connecting(ctx);
        return (
          state !== null &&
          state.workspaceId === ctx.workspaceId &&
          state.userId === ctx.userId &&
          state.challenge === vault.challengeOf(answer.verifier) &&
          state.expiresAt > now().getTime()
        );
      });
      if (!expected) return 'failed';
      if (answer.error || !answer.code)
        return needsAdmin(answer.error ?? '', answer.description) ? 'admin_consent' : 'failed';
      const grant = await auth.exchange({ code: answer.code, verifier: answer.verifier });
      if (typeof grant === 'string') return grant;
      const replaced = await inWorkspace(async (ctx) => {
        await connecting(ctx);
        await connectionsFor(ctx.tx).save({
          workspaceId: ctx.workspaceId,
          userId: ctx.userId,
          sealedRefreshToken: vault.seal(grant.refreshToken),
          connectedAt: now(),
        });
        const ids = await ports.resumeLinks(ctx);
        await audit(ctx, 'intake.outlook_connected', ctx.userId);
        return ids;
      });
      // Best effort, after commit: one left behind lapses. Until then the webhook refuses it after a key change; on an
      // ordinary reconnect its notices are still accepted and only queue a read, deduplicated.
      for (const id of replaced) await ports.unsubscribe(grant.accessToken, id).catch(() => undefined);
      return 'connected';
    },

    /**
     * A short-lived access token for `userId`'s own connection, asked of Microsoft between transactions. A refused
     * refresh deletes the stored token. The caller decides whose connection this may be.
     */
    async outlookAccess(inTx: InTx, workspaceId: string, userId: string): Promise<OutlookAccess> {
      if (!microsoft) return 'none';
      const { auth, vault } = microsoft;
      const found = await inTx((tx) => connectionsFor(tx).find(workspaceId, userId));
      if (!found) return 'none';
      const { sealedRefreshToken: sealed } = found;
      if (!sealed) return 'reconnect';
      const token = vault.open(sealed);
      // A token this app can no longer open (the key was replaced) is as good as gone: connect again.
      const access = token === null ? 'access_ended' : await auth.refresh(token);
      if (access === 'failed') return 'failed';
      if (access === 'access_ended') {
        await inTx((tx) => connectionsFor(tx).renew(workspaceId, userId, sealed, null));
        return 'reconnect';
      }
      await inTx((tx) => connectionsFor(tx).renew(workspaceId, userId, sealed, vault.seal(access.refreshToken)));
      return { token: access.accessToken };
    },

    /** The caller's own subscriptions, to remove after commit. */
    async unsubscribeOwn(ctx: WorkspaceContext, ids: string[]) {
      const found = await connectionsFor(ctx.tx).find(ctx.workspaceId, ctx.userId);
      return cleanup(found?.sealedRefreshToken, ids);
    },

    /**
     * "Disconnect": the member's own stored tokens go. Applications already filed stay. Run what it returns after commit:
     * it removes their subscriptions.
     */
    async disconnectOutlook(ctx: WorkspaceContext) {
      await own(ctx);
      return remove(ctx, ctx.userId);
    },

    /** The member leaves the workspace, or no longer adds CVs: in the caller's transaction, which authorised it. */
    endOutlookConnection: (ctx: WorkspaceContext, userId: string, reason: 'membership_ended' | 'role_changed') =>
      remove(ctx, userId, reason),
  };
}
