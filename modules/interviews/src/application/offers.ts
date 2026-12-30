import type { Tx } from '@credalent/db';
import { JOB_SCOPED_ROLES, JOBS_IN_REACH, type JobResource, type WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { InterviewError, type Interview } from '../domain/interview.ts';
import {
  OFFER_CHANNELS,
  OFFER_TIMES_MAX,
  offerExpiry,
  takesInterviews,
  type OfferChannel,
  type TimeOffer,
} from '../domain/offer.ts';
import type { Ports } from './interviews.ts';
import { slotRules, type Scope, type SlotPorts } from './slot.ts';

// The candidate picks the interview time (AIV-P1-312): a recruiter offers one to three times, and the candidate books one
// of them through a signed link, with no account.

/** The offers over one workspace-scoped transaction. Every method filters by `workspaceId`. */
export type OfferStore = {
  /** Stores the interview's offer, replacing an earlier one and with it its link. */
  save(offer: TimeOffer): Promise<void>;
  find(workspaceId: string, interviewId: string): Promise<TimeOffer | null>;
  findByHash(workspaceId: string, tokenHash: string): Promise<TimeOffer | null>;
  /** Deletes the interview's offer, and with it its link. */
  remove(workspaceId: string, interviewId: string): Promise<void>;
  markPicked(workspaceId: string, interviewId: string, at: Date): Promise<void>;
  /** Marks the offer whose email was not delivered; false for one replaced since. */
  markUndelivered(workspaceId: string, offerId: string, at: Date): Promise<boolean>;
  list(workspaceId: string): Promise<TimeOffer[]>;
  /** Moves an offer nobody has picked from yet to another interviewer (AIV-P2-213); false when there is none of theirs. */
  setInterviewer(workspaceId: string, interviewId: string, from: string, to: string): Promise<boolean>;
};

export type OfferPorts = Ports & {
  offersFor(tx: Tx): OfferStore;
  /** Where the interview's job and application stand (`takesInterviews`); null for a job the context cannot see. */
  stages(ctx: WorkspaceContext, interview: Interview): Promise<Parameters<typeof takesInterviews>[0] | null>;
  /**
   * The stage of each of these applications, by id, in one read (intake's `applicationStages`); one a duplicate merge
   * emptied is absent. Undefined in an app that cannot list offers.
   */
  applicationStages?(tx: Tx, workspaceId: string, applicationIds: readonly string[]): Promise<Map<string, string>>;
  /** `canInterview` for any member and job, from one read of the members and their job grants. */
  interviewers(ctx: WorkspaceContext): Promise<(userId: string, job: JobResource) => boolean>;
  /** 32 random bytes, URL-safe, and their SHA-256 hex. */
  newToken(): { token: string; hash: string };
  /** Appends `interview.times_offered` in the caller's transaction. Undefined in an app that cannot offer times. */
  auditTimesOffered?(
    ctx: WorkspaceContext,
    entry: { interviewId: string; times: Date[]; channel: OfferChannel; expiresAt: Date },
  ): Promise<void>;
  /** Appends `interview.times_withdrawn` in the caller's transaction. Undefined in an app that cannot offer times. */
  auditTimesWithdrawn?(ctx: WorkspaceContext, entry: { interviewId: string; times: Date[] }): Promise<void>;
};

const timesSchema = z.strictObject({
  interviewId: z.uuid(),
  interviewerUserId: z.uuid(),
  times: z
    .array(z.date())
    .min(1)
    .max(OFFER_TIMES_MAX)
    .refine((times) => new Set(times.map((t) => t.getTime())).size === times.length, 'duplicate_time'),
});
export type CheckTimesInput = z.input<typeof timesSchema>;
/** What `offerTimes` would do, with nothing written. */
export type CheckTimesResult = { status: 'ready'; expiresAt: Date } | { status: 'clash'; at: Date; clashAt: Date };

export const offerTimesInputSchema = timesSchema.extend({
  /** Made with the preview, so confirming twice is one offer. */
  offerId: z.uuid(),
  channel: z.enum(OFFER_CHANNELS),
});
export type OfferTimesInput = z.input<typeof offerTimesInputSchema>;

/** A stored offer and its token, which exists only here: the caller puts it in the link once. */
export type OfferedTimes = {
  offerId: string;
  interview: Interview;
  times: Date[];
  token: string;
  expiresAt: Date;
  /** The offer this one replaced, whose link is dead: an email of it still waiting should not leave. */
  replacedId: string | null;
};
/** Offered; or not: the interviewer has an interview at `clashAt`, within the hour of `at`, and nothing was written. */
export type OfferTimesResult =
  | ({ status: 'offered' } & OfferedTimes)
  /** This offer was already emailed: a repeated confirm, and nothing was written. */
  | { status: 'repeated' }
  | { status: 'clash'; at: Date; clashAt: Date };

/** An offered time, and whether it can no longer be booked: never why, or who has it. */
export type OfferedTime = { at: Date; gone: boolean };

/** Where an interview's offer stands, for those who schedule. */
export type TimeOfferView = {
  interviewId: string;
  offeredBy: string;
  channel: OfferChannel;
  offeredAt: Date;
  expiresAt: Date;
} & (
  | { state: 'waiting' | 'undelivered' | 'allGone' | 'expired'; times: OfferedTime[] }
  /** The candidate chose `at`, and nobody has moved it since. */
  | { state: 'picked'; at: Date }
);

export function offerUseCases(ports: OfferPorts) {
  const { storeFor, offersFor, jobResource, authorize, now } = ports;
  const { openSlotClash } = slotRules(ports);

  /** The interview and its job, for who may schedule it; with `lock`, read again once the round is held (`lockRound`). */
  async function schedulable(ctx: WorkspaceContext, interviewId: string, lock = false) {
    const store = storeFor(ctx.tx);
    const found = await store.find(ctx.workspaceId, interviewId);
    // The job comes from the stored interview; one the context cannot see hides the interview.
    const job = found && (await jobResource(ctx, found.jobId));
    if (!found || !job) throw new InterviewError('interview_not_found');
    await authorize(ctx, 'interview.schedule', job);
    await ports.jobOpen(ctx, job.jobId);
    if (!lock) return { interview: found, job };
    await store.lockRound(ctx.workspaceId, found.applicationId, found.round);
    // SAFETY: read again under the lock: a pick through the old link may have booked it, and then nothing is sent.
    const interview = await store.find(ctx.workspaceId, interviewId);
    if (!interview) throw new InterviewError('interview_not_found');
    return { interview, job };
  }

  /** The times, soonest first, or the first that clashes; throws when the interview or the interviewer cannot take one. */
  async function checked(
    ctx: WorkspaceContext,
    { interview, job }: Awaited<ReturnType<typeof schedulable>>,
    input: Pick<z.output<typeof timesSchema>, 'times' | 'interviewerUserId'>,
  ) {
    const stages = await ports.stages(ctx, interview);
    if (!stages || !takesInterviews(stages)) throw new InterviewError('not_interviewing');
    const times = input.times.toSorted((x, y) => x.getTime() - y.getTime());
    for (const at of times) {
      const slot = { scheduledAt: at, interviewerUserId: input.interviewerUserId };
      const [clash] = await openSlotClash(ctx, job, interview, slot);
      if (clash) return { status: 'clash' as const, at, clashAt: clash.clashAt };
    }
    return { status: 'ready' as const, times };
  }

  return {
    async checkTimes(ctx: WorkspaceContext, raw: CheckTimesInput): Promise<CheckTimesResult> {
      const input = timesSchema.parse(raw);
      const result = await checked(ctx, await schedulable(ctx, input.interviewId), input);
      return result.status === 'clash' ? result : { status: 'ready', expiresAt: offerExpiry(result.times, now()) };
    },

    async offerTimes(
      ctx: WorkspaceContext,
      raw: OfferTimesInput,
      alongside?: (offered: OfferedTimes) => Promise<void>,
    ): Promise<OfferTimesResult> {
      if (!ports.auditTimesOffered) throw new Error('The time offer audit is not wired in this app');
      const input = offerTimesInputSchema.parse(raw);
      const { offerId: id, channel, interviewId, interviewerUserId } = input;
      const found = await schedulable(ctx, interviewId, true);
      const before = await offersFor(ctx.tx).find(ctx.workspaceId, interviewId);
      // SAFETY: an emailed offer confirmed twice sends one email, whose link stays good. A link to copy is shown once and
      // only its hash is kept, so a repeat, whose first answer was lost, makes a new link for the same offer.
      if (before?.id === id && before.channel === 'email') return { status: 'repeated' };
      // SAFETY: held before the check, so no times are offered with someone who is being removed (AIV-P2-213). The round is
      // held already (`schedulable`).
      await storeFor(ctx.tx).lockInterviewers(ctx.workspaceId, [interviewerUserId]);
      const result = await checked(ctx, found, input);
      if (result.status === 'clash') return result;
      const { times } = result;
      const { interview } = found;
      const { token, hash } = ports.newToken();
      const createdAt = now();
      const expiresAt = offerExpiry(times, createdAt);
      await offersFor(ctx.tx).save({
        id,
        workspaceId: ctx.workspaceId,
        interviewId,
        interviewerUserId,
        times,
        tokenHash: hash,
        channel,
        offeredBy: ctx.userId,
        createdAt,
        expiresAt,
        pickedAt: null,
        undeliveredAt: null,
      });
      const offered = { offerId: id, interview, times, token, expiresAt, replacedId: before?.id ?? null };
      await alongside?.(offered);
      // The last write (AGENTS.md 3.6).
      await ports.auditTimesOffered(ctx, { interviewId, times, channel, expiresAt });
      return { status: 'offered', ...offered };
    },

    async withdrawTimes(
      ctx: WorkspaceContext,
      interviewId: string,
      alongside?: (offerId: string) => Promise<void>,
    ): Promise<void> {
      if (!ports.auditTimesWithdrawn) throw new Error('The time offer audit is not wired in this app');
      // SAFETY: under the round's lock a pick through the link takes too: one of the two happens, never both.
      const { interview } = await schedulable(ctx, interviewId, true);
      // Chosen, booked or started meanwhile: there is no open offer to take back, and the booking stands.
      if (interview.status !== 'to_schedule') throw new InterviewError('not_schedulable');
      const offer = await offersFor(ctx.tx).find(ctx.workspaceId, interviewId);
      // Withdrawn already, by a second press or another recruiter: what was asked for is so.
      if (!offer) return;
      await offersFor(ctx.tx).remove(ctx.workspaceId, interviewId);
      await alongside?.(offer.id);
      // The last write (AGENTS.md 3.6).
      await ports.auditTimesWithdrawn(ctx, { interviewId, times: offer.times });
    },

    async listTimeOffers(ctx: WorkspaceContext): Promise<TimeOfferView[]> {
      if (!ports.applicationStages) throw new Error('Listing time offers is not wired in this app');
      if (JOB_SCOPED_ROLES.includes(ctx.role)) return [];
      await authorize(ctx, 'interview.view', JOBS_IN_REACH);
      const offers = await offersFor(ctx.tx).list(ctx.workspaceId);
      if (offers.length === 0) return [];
      const open = new Map(
        (await storeFor(ctx.tx).list(ctx.workspaceId, ['to_schedule', 'scheduled'])).map((i) => [i.id, i]),
      );
      const waiting = offers.flatMap((o) => open.get(o.interviewId) ?? []).filter((i) => !i.scheduledAt);
      // Every offer's job, not only the waiting ones': a picked time on a job the caller cannot see is not shown either.
      const offered = offers.flatMap((o) => open.get(o.interviewId) ?? []);
      const jobs = await ports.jobsFor(ctx, 'job.view', [...new Set(offered.map((i) => i.jobId))]);
      const applications = await ports.applicationStages(
        ctx.tx,
        ctx.workspaceId,
        waiting.map((i) => i.applicationId),
      );
      // The slot rules over what every offer needs, read once: the members' jobs, the interviewers' bookings, the drafts.
      const mayInterview = await ports.interviewers(ctx);
      // A recruiter outside any group already sees every job (scoped roles returned above): no scope switch to pay for.
      const taken = await storeFor(ctx.tx).bookings(ctx.workspaceId, undefined, !ctx.reach);
      const booked = Map.groupBy(taken, (i) => i.interviewerUserId);
      const drafts = await storeFor(ctx.tx).listDrafts(
        ctx.workspaceId,
        waiting.map((i) => i.id),
      );
      const { slotGone } = slotRules<WorkspaceContext>({
        now,
        canInterview: async (_ctx, userId, job) => mayInterview(userId, job),
        storeFor: () => ({
          bookings: async (_workspaceId, interviewerUserId) => booked.get(interviewerUserId ?? '') ?? [],
          findDraft: async (_workspaceId, interviewId) => drafts.get(interviewId) ?? null,
        }),
      });
      const views: TimeOfferView[] = [];
      for (const {
        interviewId,
        interviewerUserId,
        offeredBy,
        channel,
        createdAt,
        expiresAt,
        pickedAt,
        undeliveredAt,
        times,
      } of offers) {
        const interview = open.get(interviewId);
        const offer = { interviewId, offeredBy, channel, offeredAt: createdAt, expiresAt };
        if (interview?.scheduledAt) {
          if (jobs.has(interview.jobId) && pickedAt && interview.timesMoved === 0 && interview.scheduledAt > now())
            views.push({ ...offer, state: 'picked', at: interview.scheduledAt });
          continue;
        }
        const job = interview && jobs.get(interview.jobId);
        // With the job closed or the candidate out of it, there is nothing left to offer or wait for.
        if (
          !job ||
          !takesInterviews({ job: job.stage, application: applications.get(interview.applicationId) ?? null })
        )
          continue;
        const shown: OfferedTime[] = [];
        for (const at of times)
          shown.push({ at, gone: await slotGone(ctx, job, interview, { scheduledAt: at, interviewerUserId }) });
        const state =
          expiresAt <= now()
            ? 'expired'
            : shown.every((t) => t.gone)
              ? 'allGone'
              : undeliveredAt
                ? 'undelivered'
                : 'waiting';
        views.push({ ...offer, state, times: shown });
      }
      return views;
    },
  };
}

/** The system's reads and writes behind a link: no member, so each is named here and nothing else is reachable. */
export type PickPorts = Omit<SlotPorts<Scope>, 'storeFor'> & {
  storeFor: Ports['storeFor'];
  offersFor(tx: Tx): OfferStore;
  hash(token: string): string;
  /** The workspace of the offer with this token hash, or null: the one read outside a workspace's scope. */
  findWorkspace(tokenHash: string): Promise<string | null>;
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** False while the workspace takes no new work (suspended). */
  workspaceActive(tx: Tx, workspaceId: string): Promise<boolean>;
  readJob(scope: Scope, jobId: string): Promise<{ title: string; stage: string; resource: JobResource } | null>;
  /** The workspace's time zone (AIV-P1-449): the page shows the offered times in it. */
  timeZone(tx: Tx, workspaceId: string): Promise<string>;
  /** The application's stage, or null for one a duplicate merge emptied. */
  applicationStage(scope: Scope, applicationId: string): Promise<string | null>;
  publishInterviewScheduled(tx: Tx, interview: Interview): Promise<void>;
  /** Appends `interview.time_picked` in the pick's transaction, by the candidate. */
  auditPicked(scope: Scope, entry: { interviewId: string; candidateId: string; at: Date }): Promise<void>;
};

/** What the link shows: the job, the round and the times. No person, the candidate and the interviewer included. */
export type PickPage = {
  jobTitle: string;
  round: number;
  roundName: string | null;
  /** The workspace's time zone, which the times are shown in. */
  timeZone: string;
  times: OfferedTime[];
};

/** `taken`: the time is gone (or was never offered), and nothing was written; the page as it stands now. */
export type PickOutcome = { status: 'booked'; at: Date } | { status: 'taken'; page: PickPage };

/** The candidate's own booking, for the caller's emails. */
export type Picked = { offerId: string; interview: Interview; at: Date; offeredBy: string; jobTitle: string };

const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** The candidate's side of an offer. No session: the link's token is the only credential. */
export function pickUseCases(p: PickPorts) {
  const { storeFor, offersFor, now } = p;
  const { slotGone } = slotRules(p);

  /** Runs `work` in the link's workspace; null for a link of none, or of one that takes no new work (suspended). */
  async function scoped<T>(
    token: string,
    work: (ctx: Scope, tokenHash: string) => Promise<T | null>,
  ): Promise<T | null> {
    if (!tokenSchema.safeParse(token).success) return null;
    const tokenHash = p.hash(token);
    const workspaceId = await p.findWorkspace(tokenHash);
    if (!workspaceId) return null;
    return p.inWorkspace(workspaceId, async (tx) =>
      (await p.workspaceActive(tx, workspaceId)) ? work({ tx, workspaceId }, tokenHash) : null,
    );
  }

  /** The link's open offer with its own interview; null once it expired, was replaced or the interview moved on. */
  async function openOffer(ctx: Scope, tokenHash: string) {
    const offer = await offersFor(ctx.tx).findByHash(ctx.workspaceId, tokenHash);
    if (!offer || offer.expiresAt <= now()) return null;
    // SAFETY: the interview is the offer's, never one the request names: a link reaches its own interview only.
    const interview = await storeFor(ctx.tx).find(ctx.workspaceId, offer.interviewId);
    if (interview?.status !== 'to_schedule') return null;
    const job = await p.readJob(ctx, interview.jobId);
    if (!job) return null;
    const application = await p.applicationStage(ctx, interview.applicationId);
    if (!takesInterviews({ job: job.stage, application })) return null;
    return { offer, interview, job: job.resource, jobTitle: job.title };
  }
  type Open = NonNullable<Awaited<ReturnType<typeof openOffer>>>;

  async function pageOf(ctx: Scope, { offer, interview, job, jobTitle }: Open): Promise<PickPage> {
    const { interviewerUserId } = offer;
    const times: OfferedTime[] = [];
    for (const at of offer.times)
      times.push({ at, gone: await slotGone(ctx, job, interview, { scheduledAt: at, interviewerUserId }) });
    const timeZone = await p.timeZone(ctx.tx, ctx.workspaceId);
    return { jobTitle, round: interview.round, roundName: interview.roundName, timeZone, times };
  }

  /**
   * A press repeated for the time this link already booked (its first answer was lost) is told so again, writing nothing:
   * it confirms only the time the caller names. Null for any other time, or once the booking was moved or is past.
   */
  async function alreadyBooked(ctx: Scope, tokenHash: string, at: Date): Promise<PickOutcome | null> {
    const offer = await offersFor(ctx.tx).findByHash(ctx.workspaceId, tokenHash);
    const interview = offer?.pickedAt ? await storeFor(ctx.tx).find(ctx.workspaceId, offer.interviewId) : null;
    const stands =
      interview?.status === 'scheduled' &&
      // Moved since, the candidate learns the new time from the recruiter, never by asking this link.
      interview.timesMoved === 0 &&
      interview.scheduledAt?.getTime() === at.getTime() &&
      at > now();
    return stands ? { status: 'booked', at } : null;
  }

  return {
    openPick: (token: string): Promise<PickPage | null> =>
      scoped(token, async (ctx, tokenHash) => {
        const open = await openOffer(ctx, tokenHash);
        return open && pageOf(ctx, open);
      }),

    pickTime: (
      token: string,
      at: Date,
      alongside?: (ctx: Scope, picked: Picked) => Promise<void>,
    ): Promise<PickOutcome | null> =>
      scoped(token, async (ctx, tokenHash): Promise<PickOutcome | null> => {
        const store = storeFor(ctx.tx);
        const seen = await openOffer(ctx, tokenHash);
        if (!seen) return alreadyBooked(ctx, tokenHash, at);
        const { interviewerUserId } = seen.offer;
        // SAFETY: the round, then the interviewer's bookings, are held until commit, and the offer is read again: another
        // candidate's pick of the same time, a recruiter's booking or new offer, or a second press waits here, then finds
        // the time or the link gone.
        await store.lockRound(ctx.workspaceId, seen.interview.applicationId, seen.interview.round);
        await store.lockInterviewers(ctx.workspaceId, [interviewerUserId]);
        const open = await openOffer(ctx, tokenHash);
        if (!open) return alreadyBooked(ctx, tokenHash, at);
        const { offer, interview, job, jobTitle } = open;
        const slot = { scheduledAt: at, interviewerUserId };
        const offered = offer.times.some((t) => t.getTime() === at.getTime());
        if (!offered || (await slotGone(ctx, job, interview, slot)))
          return { status: 'taken', page: await pageOf(ctx, open) };
        if (!(await store.schedule(ctx.workspaceId, interview.id, 'to_schedule', at, interviewerUserId))) return null;
        await offersFor(ctx.tx).markPicked(ctx.workspaceId, interview.id, now());
        const booked: Interview = { ...interview, ...slot, status: 'scheduled' };
        await p.publishInterviewScheduled(ctx.tx, booked);
        await alongside?.(ctx, { offerId: offer.id, interview: booked, at, offeredBy: offer.offeredBy, jobTitle });
        // The last write (AGENTS.md 3.6).
        await p.auditPicked(ctx, { interviewId: interview.id, candidateId: interview.candidateId, at });
        return { status: 'booked', at };
      }),
  };
}

/** EmailNotDelivered.v1 as this module reads it (the notifications module's event, passed in by the worker). */
export type NotDelivered = { causedBy: string; template: string };

/** On EmailNotDelivered.v1: the offer whose email never arrived is marked, so the recruiter sees it. True when it was. */
export const recordNotDelivered = (
  { offersFor }: Pick<OfferPorts, 'offersFor'>,
  { tx, workspaceId }: Scope,
  { causedBy, template }: NotDelivered,
  at: Date,
): Promise<boolean> =>
  template === 'interview-times' ? offersFor(tx).markUndelivered(workspaceId, causedBy, at) : Promise.resolve(false);
