import { z } from 'zod';

// AIV-P1-199: the candidate's interview page at /i/[token]: the time, the guidelines and, once they are ticked, the call's
// link. Pure.

/** What the tick posts: the link's token, checked by the interviews module, and the wording version that was shown. */
export const confirmSchema = z.strictObject({ token: z.string().max(100), version: z.string().max(60) });

/** The guideline lines of a wording version, in order; their words are `interviewJoin.guidelines.<version>.<line>`. */
export const GUIDELINE_LINES = [
  'quiet',
  'camera',
  'tech',
  'professional',
  'ownWords',
  'noRecording',
  'adjustment',
] as const;

/**
 * The page as the browser gets it: the job, the round and the time (ISO). Nobody is named. `meetingUrl` is null until
 * the guidelines are read, because the server does not send it before.
 */
export type JoinView = {
  jobTitle: string;
  round: number;
  roundName: string | null;
  scheduledAt: string;
  /** The workspace's time zone, which the time is shown in (AIV-P1-449). */
  timeZone: string;
  /** The wording version to show: the one the candidate read, or the current one. */
  wording: string;
  read: boolean;
  meetingTool: 'teams' | 'meet' | 'zoom' | null;
  meetingUrl: string | null;
  /** The answers in force (AIV-P1-200), or null before the first. */
  consent: { transcription: boolean; challenges: boolean; extraTime: boolean } | null;
  /** The consent wording to show: the one answered, or the current one. */
  consentWording: string;
  /** The scheduled time has come: only "Stop transcription" is left. */
  started: boolean;
};

export type JoinLoad = { status: 'open'; page: JoinView } | { status: 'gone' | 'limited' };

/** `gone`: the link is not open, whatever the reason. */
export type ConfirmResult = { status: 'read'; page: JoinView } | { status: 'gone' | 'limited' | 'failed' };

export type JoinModel = {
  page: JoinView;
  onRead: () => void;
  pending: boolean;
  result: ConfirmResult | null;
};
