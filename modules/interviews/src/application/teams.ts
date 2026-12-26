// "Connect Microsoft Teams" and the meeting it creates when a video round is scheduled (AIV-P1-198, ADR-020). Microsoft is
// asked between short transactions, never inside one. No token, code, state, join link or Microsoft answer is logged.
import type { Tx } from '@credalent/db';
import type { InWorkspace, WorkspaceContext } from '@credalent/workspaces';
import { allKept } from '../domain/interview.ts';
import { meetingToolOf, meetingUrlSchema } from '../domain/meetingLink.ts';
import { CONNECT_MINUTES, needsAdmin, teamsEvent, type TeamsConnection, type TeamsEvent } from '../domain/teams.ts';
import type { interviewUseCases, Ports, ScheduleInterviewInput } from './interviews.ts';

/** The connections store over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type TeamsStore = {
  find(workspaceId: string, userId: string): Promise<TeamsConnection | null>;
  /** Stores the member's one connection, replacing an earlier one. */
  save(connection: TeamsConnection): Promise<void>;
  /** Replaces the refresh token `from` was read with; one replaced or deleted meanwhile stays as it is. */
  renew(workspaceId: string, userId: string, from: string, to: string): Promise<void>;
  /** Deletes it, only while its token is still `sealed` when given; false when there was nothing to delete. */
  remove(workspaceId: string, userId: string, sealed?: string): Promise<boolean>;
};

/** Microsoft's sign-in and Graph, the only way out (infrastructure/microsoft.ts); every test stubs it. */
export type Microsoft = {
  authorizeUrl(request: { state: string; challenge: string }): string;
  exchange(grant: {
    code: string;
    verifier: string;
  }): Promise<
    { tenantId: string; objectId: string; accessToken: string; refreshToken: string } | 'admin_consent' | 'failed'
  >;
  refresh(refreshToken: string): Promise<{ accessToken: string; refreshToken: string } | 'access_ended' | 'failed'>;
  organisation(accessToken: string): Promise<string | null>;
  /** The created event's join link, or null when Graph refused or gave none. */
  createEvent(accessToken: string, event: TeamsEvent): Promise<string | null>;
};

export type ConnectState = { workspaceId: string; userId: string; challenge: string; expiresAt: number };

/** The column key's uses (infrastructure/teamsVault.ts): the sealed refresh token, the signed state, and PKCE. */
export type TeamsVault = {
  seal(value: string): string;
  /** The value, or null when it was changed or sealed with another key. */
  open(sealed: string): string | null;
  sign(state: ConnectState): string;
  /** The state, or null when it is not one this app signed. */
  read(signed: string): ConnectState | null;
  newVerifier(): string;
  challengeOf(verifier: string): string;
};

export type ConnectOutcome = 'connected' | 'admin_consent' | 'expired' | 'failed';
export type MeetingAttempt = { joinUrl?: string; problem?: 'not_created' | 'reconnect' };

export type TeamsPorts = Pick<Ports, 'authorize' | 'now'> &
  Pick<ReturnType<typeof interviewUseCases>, 'checkSchedule' | 'getInterview'> & {
    teamsFor(tx: Tx): TeamsStore;
    /** Undefined while the app has no Microsoft settings: nothing can be connected or created. */
    microsoft?: { api: Microsoft; vault: TeamsVault } | undefined;
    jobTitle(ctx: WorkspaceContext, jobId: string): Promise<string | null>;
    /** "Interview · Round 1 · Senior AI Engineer". It takes no candidate, so it cannot name one. */
    subject(of: { round: number; roundName: string | null; jobTitle: string }): Promise<string>;
    minutes: number;
    audit(
      ctx: WorkspaceContext,
      action: 'teams.connected' | 'teams.disconnected',
      userId: string,
      note?: string,
    ): Promise<void>;
  };

export function teamsUseCases(ports: TeamsPorts) {
  const { teamsFor, microsoft, now, audit } = ports;
  // SAFETY: admins and recruiters only; an interviewer or hiring owner holds no `interview.schedule` without a job.
  const allowed = (ctx: WorkspaceContext) => ports.authorize(ctx, 'interview.schedule');

  async function remove(ctx: WorkspaceContext, userId: string, note?: string, sealed?: string) {
    if (await teamsFor(ctx.tx).remove(ctx.workspaceId, userId, sealed))
      await audit(ctx, 'teams.disconnected', userId, note);
  }

  return {
    available: microsoft !== undefined,

    async getTeamsConnection(ctx: WorkspaceContext) {
      await allowed(ctx);
      const found = await teamsFor(ctx.tx).find(ctx.workspaceId, ctx.userId);
      return found && { organisation: found.organisation };
    },

    async startTeamsConnect(ctx: WorkspaceContext) {
      await allowed(ctx);
      if (!microsoft) return null;
      const { api, vault } = microsoft;
      const verifier = vault.newVerifier();
      const challenge = vault.challengeOf(verifier);
      const state = vault.sign({
        workspaceId: ctx.workspaceId,
        userId: ctx.userId,
        challenge,
        expiresAt: now().getTime() + CONNECT_MINUTES * 60_000,
      });
      return { url: api.authorizeUrl({ state, challenge }), verifier };
    },

    async finishTeamsConnect(
      inWorkspace: InWorkspace,
      answer: {
        state: string;
        verifier: string;
        code?: string | undefined;
        error?: string | undefined;
        description?: string | undefined;
      },
    ): Promise<ConnectOutcome> {
      if (!microsoft) return 'failed';
      const { api, vault } = microsoft;
      const expected = await inWorkspace(async (ctx) => {
        await allowed(ctx);
        const state = vault.read(answer.state);
        // SAFETY: only the member, workspace and browser that started it, and within ten minutes: a state sent to someone
        // else would tie their Credalent account to the sender's Teams.
        return (
          state !== null &&
          state.workspaceId === ctx.workspaceId &&
          state.userId === ctx.userId &&
          state.challenge === vault.challengeOf(answer.verifier) &&
          state.expiresAt > now().getTime()
        );
      });
      if (!expected) return 'expired';
      if (answer.error || !answer.code)
        return needsAdmin(answer.error ?? '', answer.description) ? 'admin_consent' : 'failed';
      const grant = await api.exchange({ code: answer.code, verifier: answer.verifier });
      if (typeof grant === 'string') return grant;
      const organisation = await api.organisation(grant.accessToken);
      await inWorkspace(async (ctx) => {
        await allowed(ctx);
        await teamsFor(ctx.tx).save({
          workspaceId: ctx.workspaceId,
          userId: ctx.userId,
          tenantId: grant.tenantId,
          objectId: grant.objectId,
          organisation,
          sealedRefreshToken: vault.seal(grant.refreshToken),
          connectedAt: now(),
        });
        await audit(ctx, 'teams.connected', ctx.userId);
      });
      return 'connected';
    },

    async disconnectTeams(ctx: WorkspaceContext) {
      await allowed(ctx);
      await remove(ctx, ctx.userId);
    },

    /** The member leaves the workspace, or no longer schedules interviews: in the caller's transaction, which authorised it. */
    endTeamsConnection: (ctx: WorkspaceContext, userId: string, reason: 'membership_ended' | 'role_changed') =>
      remove(ctx, userId, reason),

    async createTeamsMeeting(
      inWorkspace: InWorkspace,
      slot: Pick<ScheduleInterviewInput, 'interviewId' | 'scheduledAt' | 'interviewerUserId' | 'panel' | 'keepClashes'>,
    ): Promise<MeetingAttempt> {
      if (!microsoft) return {};
      const { api, vault } = microsoft;
      const { interviewId, scheduledAt, interviewerUserId, panel = [], keepClashes = [] } = slot;
      const ready = await inWorkspace(async (ctx) => {
        // The refusals scheduling would give come first, so no event is made for an interview that cannot be scheduled.
        const { clashes } = await ports.checkSchedule(ctx, { interviewId }, { scheduledAt, interviewerUserId, panel });
        const interview = await ports.getInterview(ctx, interviewId);
        const jobTitle = interview && (await ports.jobTitle(ctx, interview.jobId));
        if (!allKept(clashes, keepClashes) || interview?.roundFormat !== 'video_call' || !jobTitle) return null;
        const { round, roundName } = interview;
        return {
          // SAFETY: the scheduling member's own connection, never another's.
          connection: await teamsFor(ctx.tx).find(ctx.workspaceId, ctx.userId),
          subject: await ports.subject({ round, roundName, jobTitle }),
        };
      });
      if (!ready) return {};
      const { connection, subject } = ready;
      if (!connection) return { problem: 'reconnect' };
      const { sealedRefreshToken: sealed } = connection;
      const token = vault.open(sealed);
      // A token this app can no longer open (the key was replaced) is as good as gone: connect again.
      const access = token === null ? 'access_ended' : await api.refresh(token);
      if (access === 'failed') return { problem: 'not_created' };
      if (access === 'access_ended') {
        await inWorkspace((ctx) => remove(ctx, ctx.userId, 'access ended', sealed));
        return { problem: 'reconnect' };
      }
      await inWorkspace((ctx) =>
        teamsFor(ctx.tx).renew(ctx.workspaceId, ctx.userId, sealed, vault.seal(access.refreshToken)),
      );
      // shortcut: scheduling refused after this (someone booked the interview or the interviewer in that second) leaves
      // the event in the recruiter's calendar, and a later try at another time may get it back at its first time; delete
      // or move the event when rescheduling learns to change it.
      const joinUrl = await api.createEvent(
        access.accessToken,
        teamsEvent({ interviewId, subject, start: scheduledAt, minutes: ports.minutes }),
      );
      const usable = joinUrl && meetingUrlSchema.safeParse(joinUrl).success && meetingToolOf(joinUrl) === 'teams';
      return usable ? { joinUrl } : { problem: 'not_created' };
    },
  };
}
