// A Teams call's transcript, fetched instead of uploaded (AIV-P2-100, ADR-020). A member asks for it, or it follows
// fifteen minutes after the interview ends; the worker asks Graph between its transactions and stores the lines as
// AIV-P2-099 stores an upload's. It changes no score, rating or note. No join link, name or line is ever logged.
import type { Tx } from '@credalent/db';
import type { Steps } from '@credalent/db/consumer';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { vttToCues } from '../domain/cues.ts';
import { effectiveStatus, InterviewError, type Interview } from '../domain/interview.ts';
import { meetingToolOf } from '../domain/meetingLink.ts';
import {
  BEGINS_WITHIN_MS,
  FETCH_AFTER_MINUTES,
  linesOf,
  meetingExpired,
  speakerRoles,
  type FetchStatus,
  type Participant,
} from '../domain/teamsTranscript.ts';
import {
  keptLines,
  purgeAfter,
  transcriptionWindow,
  transcriptLinesSchema,
  type ConsentAnswer,
  type Transcript,
} from '../domain/transcript.ts';
import { draftOpen, scorecardHolder, type InterviewStore, type Ports } from './interviews.ts';
import type { TeamsStore } from './teams.ts';
import type { TranscriptStore } from './transcripts.ts';

export type FetchStore = {
  find(workspaceId: string, interviewId: string): Promise<{ status: FetchStatus; at: Date } | null>;
  /** Sets the interview's status; a received transcript's stays. */
  set(row: { workspaceId: string; interviewId: string; status: FetchStatus; at: Date }): Promise<void>;
};

/** What the scorecard shows of the fetch: its status, and the speakers to choose the candidate from when unknown. */
export type TeamsTranscriptView = {
  status: FetchStatus | null;
  lines: number;
  /** Each speaker by number with their first words, while nobody has said which is the candidate; never a name. */
  speakers: { speaker: number; says: string }[];
};

type Stores = {
  /** Asks the worker to fetch it, not before `at`; asked twice with one `key`, it is fetched once. */
  requestFetch(tx: Tx, workspaceId: string, interviewId: string, key: string, at: Date): Promise<void>;
  fetchesFor(tx: Tx): FetchStore;
  transcriptsFor(tx: Tx): TranscriptStore;
};

/** A request the worker has not answered by now was lost: the page says so and offers it again. */
const STALLED_MS = 30 * 60_000;

/**
 * Whether the transcript may be asked about at all: the candidate agrees now, or did when the call was to start. The answer
 * that counts is read again once Graph has said when the transcript really began.
 */
const mayAsk = (answers: readonly ConsentAnswer[], scheduledAt: Date | null) =>
  transcriptionWindow(answers, null).agreed || transcriptionWindow(answers, scheduledAt).agreed;

/** A Teams call that has started: before that there is nothing to fetch. */
const held = (interview: Interview, now: Date) =>
  interview.meetingUrl !== null &&
  meetingToolOf(interview.meetingUrl) === 'teams' &&
  ['in_progress', 'scorecard_due'].includes(effectiveStatus(interview, now));

export type TeamsTranscriptPorts = Stores &
  Pick<Ports, 'storeFor' | 'jobResource' | 'authorize' | 'now'> & {
    /** The Microsoft tenant whose admin allowed Teams transcripts for this workspace, or null. */
    allowedTenant(ctx: WorkspaceContext): Promise<string | null>;
  };

export function teamsTranscriptUseCases(ports: TeamsTranscriptPorts) {
  const { fetchesFor, transcriptsFor, now } = ports;

  // SAFETY: as the upload (AIV-P2-099): only who holds the scorecard, on a job they reach, asks for or reads it.
  async function open(ctx: WorkspaceContext, interviewId: string) {
    const interview = await scorecardHolder(ports, ctx, interviewId);
    draftOpen(interview);
    return interview;
  }
  const agreed = async (ctx: WorkspaceContext, interview: Interview) =>
    mayAsk(await transcriptsFor(ctx.tx).consentAnswers(ctx.workspaceId, interview.id), interview.scheduledAt);

  return {
    async requestTeamsTranscript(ctx: WorkspaceContext, interviewId: string): Promise<void> {
      const interview = await open(ctx, interviewId);
      if (!held(interview, now())) throw new InterviewError('interview_not_held');
      if (!(await agreed(ctx, interview))) throw new InterviewError('no_transcription_consent');
      const at = now();
      await fetchesFor(ctx.tx).set({ workspaceId: ctx.workspaceId, interviewId, status: 'waiting', at });
      await ports.requestFetch(ctx.tx, ctx.workspaceId, interviewId, at.toISOString(), at);
    },

    async followTeamsTranscript(ctx: WorkspaceContext, interviewId: string): Promise<void> {
      const interview = await open(ctx, interviewId);
      // Nothing to say when it could not come: the person asked for no transcript, only ended the interview.
      if (!held(interview, now()) || !(await ports.allowedTenant(ctx)) || !(await agreed(ctx, interview))) return;
      if ((await fetchesFor(ctx.tx).find(ctx.workspaceId, interviewId)) !== null) return;
      const at = new Date(now().getTime() + FETCH_AFTER_MINUTES * 60_000);
      await ports.requestFetch(ctx.tx, ctx.workspaceId, interviewId, 'after', at);
    },

    async getTeamsTranscript(ctx: WorkspaceContext, interviewId: string): Promise<TeamsTranscriptView | null> {
      const interview = await open(ctx, interviewId).catch((error: unknown) => {
        if (error instanceof InterviewError || error instanceof ForbiddenError) return null;
        throw error;
      });
      if (!interview || !held(interview, now())) return null;
      const fetched = await fetchesFor(ctx.tx).find(ctx.workspaceId, interviewId);
      const stalled = fetched?.status === 'waiting' && now().getTime() - fetched.at.getTime() > STALLED_MS;
      const store = transcriptsFor(ctx.tx);
      const transcript =
        fetched?.status === 'received' ? await store.latest(ctx.workspaceId, interviewId, 'teams') : null;
      // Its lines are deleted after the retention period, and the fetch's status says nothing more.
      if (transcript?.purgedAt) return null;
      return {
        status: stalled ? 'failed' : (fetched?.status ?? null),
        lines: transcript ? (await store.lines(ctx.workspaceId, transcript.id)).length : 0,
        speakers: transcript ? await store.speakers(ctx.workspaceId, transcript.id) : [],
      };
    },

    async nameTranscriptCandidate(ctx: WorkspaceContext, interviewId: string, speaker: number): Promise<void> {
      await open(ctx, interviewId);
      const store = transcriptsFor(ctx.tx);
      const transcript = await store.latest(ctx.workspaceId, interviewId, 'teams');
      if (!transcript || !(await store.nameCandidate(ctx.workspaceId, transcript.id, speaker)))
        throw new InterviewError('transcript_not_found');
    },
  };
}

/** What Graph gave for one meeting, or why it gave nothing. */
export type MeetingTranscript =
  | { id: string; startedAt: Date; vtt: string; people: Participant[] }
  | Extract<FetchStatus, 'no_transcript' | 'access_removed' | 'not_shared'>;

/** Graph asked for a pause (429): try again after this many seconds. */
export class MicrosoftBusy extends Error {
  override name = 'MicrosoftBusy';
  readonly seconds: number;
  constructor(seconds: number) {
    super('Microsoft asked to wait');
    this.seconds = seconds;
  }
}

export type FetchPorts = Stores & {
  storeFor(tx: Tx): Pick<InterviewStore, 'find' | 'othersOnLink'>;
  teamsFor(tx: Tx): Pick<TeamsStore, 'inTenant'>;
  allowedTenant(tx: Tx, workspaceId: string): Promise<string | null>;
  /** Undefined while the worker has no Microsoft settings. */
  meetingTranscript?:
    | ((meeting: {
        tenantId: string;
        organisers: string[];
        joinUrl: string;
        /** Only a transcript that began between these. */
        from: Date;
        to: Date;
      }) => Promise<MeetingTranscript>)
    | undefined;
  newId(): string;
  now(): Date;
};

/** The worker's fetch for one request: reads and gates, then Graph with no transaction open, then the write. */
export async function fetchTeamsTranscript(
  ports: FetchPorts,
  steps: Steps,
  workspaceId: string,
  interviewId: string,
  last: boolean,
): Promise<void> {
  const { now } = ports;
  const end = (status: FetchStatus, heldAt: Date | null = null) => {
    const old = (status === 'not_shared' || status === 'no_transcript') && meetingExpired(heldAt, now());
    return steps.write((tx) =>
      ports.fetchesFor(tx).set({ workspaceId, interviewId, status: old ? 'expired' : status, at: now() }),
    );
  };

  const ready = await steps.read(async (tx) => {
    const interview = await ports.storeFor(tx).find(workspaceId, interviewId);
    if (!interview || interview.status === 'completed' || interview.status === 'cancelled') return null;
    if ((await ports.fetchesFor(tx).find(workspaceId, interviewId))?.status === 'received') return null;
    // SAFETY: consent first. Without it nothing about this call is asked of Microsoft, not even whether it exists.
    const answers = await ports.transcriptsFor(tx).consentAnswers(workspaceId, interviewId);
    if (!mayAsk(answers, interview.scheduledAt)) return 'no_consent' as const;
    const tenantId = await ports.allowedTenant(tx, workspaceId);
    if (!tenantId) return 'not_allowed' as const;
    // SAFETY: only accounts that connected themselves here, in the tenant whose admin agreed, are ever looked up.
    const connected = await ports.teamsFor(tx).inTenant(workspaceId, tenantId);
    const { scheduledAt, meetingUrl: joinUrl } = interview;
    if (!held(interview, now()) || !scheduledAt || !joinUrl) return 'not_shared' as const;
    const within = (at: Date, ms: number) => Math.abs(at.getTime() - scheduledAt.getTime()) < ms;
    // SAFETY: one link can serve several calls. Another candidate's on it, close enough that the transcript could be theirs,
    // means nobody's is fetched: their words need their own consent, and their own scorecard.
    const others = await ports.storeFor(tx).othersOnLink(workspaceId, joinUrl, interview.candidateId);
    if (others.some((at) => within(at, 2 * BEGINS_WITHIN_MS))) return 'not_shared' as const;
    if (!connected.length) return { status: 'not_shared' as const, heldAt: scheduledAt };
    return {
      interview,
      heldAt: scheduledAt,
      meeting: {
        tenantId,
        organisers: connected.map((c) => c.objectId),
        joinUrl,
        from: new Date(scheduledAt.getTime() - BEGINS_WITHIN_MS),
        to: new Date(scheduledAt.getTime() + BEGINS_WITHIN_MS),
      },
      interviewer: connected.find((c) => c.userId === interview.interviewerUserId)?.objectId ?? null,
    };
  });
  if (ready === null) return;
  if (typeof ready === 'string') return end(ready);
  if ('status' in ready) return end(ready.status, ready.heldAt);
  if (!ports.meetingTranscript) return end('failed');

  const { interview, heldAt, meeting, interviewer } = ready;
  let found: MeetingTranscript;
  try {
    found = await ports.meetingTranscript(meeting);
  } catch (error) {
    if (error instanceof MicrosoftBusy) {
      const at = new Date(now().getTime() + error.seconds * 1000);
      return steps.write(async (tx) => {
        const fetches = ports.fetchesFor(tx);
        const asked = await fetches.find(workspaceId, interviewId);
        const waiting = asked?.status === 'waiting';
        // It waits as long as the page does, then says it could not: Graph is not asked for ever.
        if (waiting && now().getTime() - asked.at.getTime() > STALLED_MS)
          return fetches.set({ workspaceId, interviewId, status: 'failed', at: now() });
        if (!waiting) await fetches.set({ workspaceId, interviewId, status: 'waiting', at: now() });
        return ports.requestFetch(tx, workspaceId, interviewId, at.toISOString(), at);
      });
    }
    if (last) return end('failed');
    throw error;
  }
  if (typeof found === 'string') return end(found, heldAt);

  const { id: externalId, startedAt, vtt, people } = found;
  const cues = vttToCues(vtt);
  const speakers = [...new Set(cues.flatMap((cue) => cue.speaker ?? []))];
  // The organiser comes first.
  const interviewers = new Set([interviewer, people[0]?.id].flatMap((account) => account ?? []));
  const lines = linesOf(cues, speakerRoles(speakers, people, interviewers));
  await steps.write(async (tx) => {
    const store = ports.transcriptsFor(tx);
    // Submitted or cancelled while Graph answered: a closed scorecard takes no transcript.
    const current = await ports.storeFor(tx).find(workspaceId, interviewId);
    if (!current || !held(current, now())) return;
    // SAFETY: read again, against when the transcript really began: an answer changed meanwhile, or during the call, counts.
    const window = transcriptionWindow(await store.consentAnswers(workspaceId, interviewId), startedAt);
    const set = (status: FetchStatus) => ports.fetchesFor(tx).set({ workspaceId, interviewId, status, at: now() });
    if (!window.agreed) return set('no_consent');
    const kept = keptLines(lines, window.cutOffMs);
    if (!kept.length) return set('no_transcript');
    // The upload's own bounds (AIV-P2-099); a longer call is never cut short unseen.
    if (!transcriptLinesSchema.safeParse(kept.map(({ speaker: _speaker, ...line }) => line)).success)
      return set('too_long');
    const at = now();
    const transcript: Transcript = {
      id: ports.newId(),
      workspaceId,
      interviewId,
      source: 'teams',
      externalId,
      createdBy: interview.interviewerUserId,
      createdAt: at,
      purgeAfter: purgeAfter(at),
      purgedAt: null,
    };
    await store.insertFetched(transcript, kept);
    await set('received');
  });
}
