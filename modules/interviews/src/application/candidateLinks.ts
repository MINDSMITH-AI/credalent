import type { Tx } from '@credalent/db';
import { ForbiddenError, type JobResource, type WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { GUIDELINES_VERSION, linkExpiry, type CandidateLink } from '../domain/candidateLink.ts';
import {
  CONSENT_VERSION,
  consentAnswersSchema,
  consentInForce,
  type Consent,
  type ConsentAnswers,
} from '../domain/consent.ts';
import { effectiveStatus, InterviewError, type Interview } from '../domain/interview.ts';
import { meetingToolOf, type MeetingTool } from '../domain/meetingLink.ts';
import type { ConsentStore } from './consent.ts';
import { visibleInterview, type Ports } from './interviews.ts';
import type { Scope } from './slot.ts';

// The candidate's interview page (AIV-P1-199): the invitation carries a signed link to it, and it shows the time, the
// guidelines and, once the candidate has ticked them, the meeting link. No account: the link's token is the only credential.

/** The links over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type LinkStore = {
  /**
   * Locks the round's interviews, then stores the link and revokes the round's earlier ones, so one link is open
   * per round (two issues at once queue; the unique index is the last guard). Null, storing nothing, when the locked row is no longer a
   * scheduled interview at `scheduledAt` (a reschedule, withdrawal or cancel got there first); else true when an earlier
   * open link was revoked.
   */
  issue(link: CandidateLink, at: Date, scheduledAt: Date): Promise<boolean | null>;
  /** Which of these interviews are of a round that has a link open at `at`: not revoked, not expired. */
  openFor(workspaceId: string, interviewIds: string[], at: Date): Promise<string[]>;
  findByHash(workspaceId: string, tokenHash: string): Promise<CandidateLink | null>;
  /** Stores the tick once: false when it was already stored. */
  markRead(workspaceId: string, linkId: string, at: Date, version: string): Promise<boolean>;
  /** Stamps the page as open now (AIV-P2-102). */
  markSeen(workspaceId: string, linkId: string, at: Date): Promise<void>;
  /**
   * When the page of the round this interview belongs to last asked for a task, over the round's link that is open at
   * `at`: null before it ever did, undefined when no link is open (the candidate has no page).
   */
  seenAt(workspaceId: string, interviewId: string, at: Date): Promise<Date | null | undefined>;
};

export type LinkPorts = Pick<Ports, 'storeFor' | 'authorize' | 'jobResource' | 'jobOpen' | 'newId' | 'now'> & {
  linksFor(tx: Tx): LinkStore;
  /** 32 random bytes, URL-safe, and their SHA-256 hex. */
  newToken(): { token: string; hash: string };
};

/** The link as issued: the token exists only here, so the caller puts it in the invitation once. `replaced`: an open link was revoked. */
export type IssuedLink = { token: string; expiresAt: Date; replaced: boolean };

export function linkUseCases(ports: LinkPorts) {
  const { storeFor, linksFor, authorize, jobResource, now } = ports;
  return {
    /**
     * Issues the interview's page link for its invitation (AIV-P1-199): admins and recruiters on the job, for a booked
     * interview whose time is still to come. It replaces the earlier link and opens when issued, closing 2 hours after
     * the scheduled time. Writes nothing else: the invitation's own audit entry covers the send.
     */
    async issueCandidateLink(ctx: WorkspaceContext, interviewId: string): Promise<IssuedLink> {
      const interview = await storeFor(ctx.tx).find(ctx.workspaceId, interviewId);
      const job = interview && (await jobResource(ctx, interview.jobId));
      if (!interview || !job) throw new InterviewError('interview_not_found');
      await authorize(ctx, 'interview.schedule', job);
      await ports.jobOpen(ctx, job.jobId);
      const { scheduledAt } = interview;
      if (interview.status !== 'scheduled' || !scheduledAt || scheduledAt <= now())
        throw new InterviewError('not_schedulable');
      const { token, hash } = ports.newToken();
      const createdAt = now();
      const expiresAt = linkExpiry(scheduledAt);
      const replaced = await linksFor(ctx.tx).issue(
        {
          id: ports.newId(),
          workspaceId: ctx.workspaceId,
          interviewId,
          applicationId: interview.applicationId,
          round: interview.round,
          tokenHash: hash,
          createdAt,
          expiresAt,
          revokedAt: null,
          guidelinesReadAt: null,
          guidelinesVersion: null,
        },
        createdAt,
        scheduledAt,
      );
      // SAFETY: the status and time read above are only trusted once the row is locked; a change in between refuses.
      if (replaced === null) throw new InterviewError('not_schedulable');
      return { token, expiresAt, replaced };
    },

    /**
     * Which of these interviews have an open page link (AIV-P1-307): for admins and recruiters on the interview's job, who
     * may create one; nothing for anyone else, and for an interview they may not see. Reads the link rows only: no hash,
     * no token.
     */
    async listOpenLinks(ctx: WorkspaceContext, interviewIds: string[]): Promise<string[]> {
      const mine: string[] = [];
      for (const id of new Set(interviewIds)) {
        const found = await visibleInterview(ports, ctx, id);
        if (!found) continue;
        try {
          await authorize(ctx, 'interview.schedule', found.job);
        } catch (error) {
          if (error instanceof ForbiddenError) continue;
          throw error;
        }
        mine.push(id);
      }
      return linksFor(ctx.tx).openFor(ctx.workspaceId, mine, now());
    },
  };
}

/** The system's reads and writes behind a link: no member, so each is named here and nothing else is reachable. */
export type JoinPorts = Pick<Ports, 'storeFor' | 'now' | 'newId'> & {
  linksFor(tx: Tx): LinkStore;
  consentsFor(tx: Tx): ConsentStore;
  hash(token: string): string;
  /** The workspace of the link with this token hash, or null: the one read outside a workspace's scope. */
  findWorkspace(tokenHash: string): Promise<string | null>;
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** False while the workspace takes no new work (suspended). */
  workspaceActive(tx: Tx, workspaceId: string): Promise<boolean>;
  readJob(scope: Scope, jobId: string): Promise<{ title: string; resource: JobResource } | null>;
  /** The workspace's time zone (AIV-P1-449): the page shows the interview's time in it. */
  timeZone(tx: Tx, workspaceId: string): Promise<string>;
  /** Appends `interview.guidelines_read` in the tick's transaction, by the candidate. */
  auditGuidelinesRead(
    scope: Scope,
    entry: { interviewId: string; candidateId: string; version: string },
  ): Promise<void>;
  /** Appends `interview.consent_recorded` in the answer's transaction, by the candidate. */
  auditConsentRecorded(
    scope: Scope,
    entry: { interviewId: string; candidateId: string; version: string },
  ): Promise<void>;
};

/**
 * What the link shows: the job, the round and the time, never a person. `meetingUrl` holds the call's link only once the
 * guidelines are ticked: before, the response has no link in it; `meetingTool` says only which tool it is.
 */
export type JoinPage = {
  jobTitle: string;
  round: number;
  roundName: string | null;
  scheduledAt: Date;
  /** The workspace's time zone, which `scheduledAt` is shown in. */
  timeZone: string;
  /** The wording version the candidate read; null before they tick. */
  guidelinesVersion: string | null;
  meetingTool: MeetingTool | null;
  meetingUrl: string | null;
  /** The candidate's answers in force (AIV-P1-200), or null before the first. */
  consent: Pick<Consent, 'transcription' | 'challenges' | 'extraTime' | 'wordingVersion'> | null;
  /** The scheduled time has come: from then on the candidate can only stop the transcript. */
  started: boolean;
};

const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** Booked and not ended: not cancelled or submitted. */
const live = (interview: Interview, at: Date) =>
  interview.scheduledAt !== null &&
  // Stored status first: a scorecard in before its time still reads scheduled (AIV-P1-487) but its link is closed.
  interview.status !== 'completed' &&
  ['scheduled', 'scorecard_due', 'in_progress'].includes(effectiveStatus(interview, at));

export function joinUseCases(p: JoinPorts) {
  const { storeFor, linksFor, now } = p;

  /** Runs `work` in the link's workspace; null for a link of none, or of one that takes no new work (suspended). */
  async function scoped<T>(token: string, work: (ctx: Scope, tokenHash: string) => Promise<T | null>) {
    if (!tokenSchema.safeParse(token).success) return null;
    const tokenHash = p.hash(token);
    const workspaceId = await p.findWorkspace(tokenHash);
    if (!workspaceId) return null;
    return p.inWorkspace(workspaceId, async (tx) =>
      (await p.workspaceActive(tx, workspaceId)) ? work({ tx, workspaceId }, tokenHash) : null,
    );
  }

  /** The link's open interview; null once the link expired or was revoked, or the interview ended (one answer for all). */
  async function openLink(ctx: Scope, tokenHash: string) {
    const link = await linksFor(ctx.tx).findByHash(ctx.workspaceId, tokenHash);
    // SAFETY: an expired or revoked link opens nothing, whatever else is true of its interview.
    if (!link || link.revokedAt || link.expiresAt <= now()) return null;
    // SAFETY: the interview is the link's, never one the request names: a link reaches its own interview only.
    const interview = await storeFor(ctx.tx).find(ctx.workspaceId, link.interviewId);
    if (!interview || !live(interview, now())) return null;
    const job = await p.readJob(ctx, interview.jobId);
    const consent = consentInForce(await p.consentsFor(ctx.tx).forInterviews(ctx.workspaceId, [interview.id]));
    const timeZone = await p.timeZone(ctx.tx, ctx.workspaceId);
    return job && { link, interview, jobTitle: job.title, consent, timeZone };
  }
  type Open = NonNullable<Awaited<ReturnType<typeof openLink>>>;

  function pageOf({ link, interview, jobTitle, consent, timeZone }: Open): JoinPage {
    return {
      jobTitle,
      round: interview.round,
      roundName: interview.roundName,
      // `live` has checked a time exists.
      scheduledAt: interview.scheduledAt as Date,
      timeZone,
      guidelinesVersion: link.guidelinesVersion,
      meetingTool: interview.meetingUrl === null ? null : meetingToolOf(interview.meetingUrl),
      // SAFETY: the meeting link leaves the server only after the candidate has ticked the guidelines.
      meetingUrl: link.guidelinesReadAt ? interview.meetingUrl : null,
      consent: consent && {
        transcription: consent.transcription,
        challenges: consent.challenges,
        extraTime: consent.extraTime,
        wordingVersion: consent.wordingVersion,
      },
      started: (interview.scheduledAt as Date) <= now(),
    };
  }

  return {
    openJoin: (token: string): Promise<JoinPage | null> =>
      scoped(token, async (ctx, tokenHash) => {
        const open = await openLink(ctx, tokenHash);
        return open && pageOf(open);
      }),

    /**
     * The candidate ticks "I have read the guidelines": the time and the wording version are stored once on the link, and
     * `interview.guidelines_read` is audited last, by the candidate. A repeated tick stores and audits nothing and answers
     * the page as it stands. Null for a link that is not open, or for a wording that is not the current one. It changes no
     * score, rank or stage and nothing reads it for them.
     */
    confirmGuidelines: (token: string, version: string): Promise<JoinPage | null> =>
      scoped(token, async (ctx, tokenHash) => {
        if (version !== GUIDELINES_VERSION) return null;
        const open = await openLink(ctx, tokenHash);
        if (!open) return null;
        const at = now();
        if (!(await linksFor(ctx.tx).markRead(ctx.workspaceId, open.link.id, at, version))) return pageOf(open);
        // The last write (AGENTS.md 3.6).
        await p.auditGuidelinesRead(ctx, {
          interviewId: open.interview.id,
          candidateId: open.interview.candidateId,
          version,
        });
        return pageOf({ ...open, link: { ...open.link, guidelinesReadAt: at, guidelinesVersion: version } });
      }),

    /**
     * The candidate's answers (AIV-P1-200): a transcript, live tasks and extra time, stored as a new row with the time and
     * the wording version, and `interview.consent_recorded` audited last, by the candidate. The newest row is in force.
     * Until the scheduled time any answer is taken; from then on only "stop transcription", which keeps the other two as
     * they were. An answer already in force, or one that is not allowed, stores and audits nothing and answers the page as
     * it stands, with `taken` false when the answer is not allowed (after the start, anything but stopping the transcript). Null for a link that is not open, or for a wording that is not the current one. Joining never depends on it.
     */
    recordConsent: (token: string, version: string, raw: unknown): Promise<{ page: JoinPage; taken: boolean } | null> =>
      scoped(token, async (ctx, tokenHash) => {
        const answers = consentAnswersSchema.safeParse(raw);
        if (version !== CONSENT_VERSION || !answers.success) return null;
        const open = await openLink(ctx, tokenHash);
        if (!open) return null;
        const { interview, consent } = open;
        const at = now();
        const started = (interview.scheduledAt as Date) <= at;
        const next: ConsentAnswers | null = !started
          ? answers.data
          : consent?.transcription && !answers.data.transcription
            ? { ...consent, transcription: false }
            : null;
        if (
          !next ||
          (consent && (['transcription', 'challenges', 'extraTime'] as const).every((k) => consent[k] === next[k]))
        )
          return { page: pageOf(open), taken: next !== null };
        const { transcription, challenges, extraTime } = next;
        await p.consentsFor(ctx.tx).append({
          id: p.newId(),
          workspaceId: ctx.workspaceId,
          interviewId: interview.id,
          transcription,
          challenges,
          extraTime,
          wordingVersion: version,
          answeredAt: at,
        });
        // The last write (AGENTS.md 3.6).
        await p.auditConsentRecorded(ctx, {
          interviewId: interview.id,
          candidateId: interview.candidateId,
          version,
        });
        return {
          page: pageOf({ ...open, consent: { ...next, wordingVersion: version, answeredAt: at, withdrawnAt: null } }),
          taken: true,
        };
      }),
  };
}
