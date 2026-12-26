// Fetching a Teams call's transcript (AIV-P2-100, ADR-020). Pure: what Graph said about the meeting becomes speaker
// roles, and each refusal a word the scorecard has a sentence for.
import type { Cue } from './cues.ts';
import type { SpeakerRole, TranscriptLine } from './transcript.ts';

/** How long after "End interview and review" the transcript is fetched by itself: Teams needs a while to finish it. */
export const FETCH_AFTER_MINUTES = 15;

/** Microsoft gives no transcript of a meeting this long after it took place. */
const EXPIRES_DAYS = 60;

export const FETCH_STATUSES = [
  /** Asked for; the worker has not answered yet. */
  'waiting',
  'received',
  'no_consent',
  /** Teams transcripts are not allowed in the workspace's settings. */
  'not_allowed',
  'no_transcript',
  /** The customer's admin took the app's access away. */
  'access_removed',
  /** Not on the organiser's calendar, or the organiser is not a connected member. */
  'not_shared',
  'expired',
  /** More lines or words than a kept transcript may have (AIV-P2-099). */
  'too_long',
  'failed',
] as const;
export type FetchStatus = (typeof FETCH_STATUSES)[number];

/** A transcript belongs to the interview it began within this long of, either side: the hour a booking holds. */
export const BEGINS_WITHIN_MS = 60 * 60_000;

export const meetingExpired = (heldAt: Date | null, now: Date) =>
  heldAt !== null && now.getTime() - heldAt.getTime() > EXPIRES_DAYS * 86_400_000;

/** Someone Graph says took part: `id` is their account's object id in the organisation, null for a guest. */
export type Participant = { id: string | null; name: string | null };

/**
 * Each speaker label's role, or null when any cannot be told or none is the candidate: the interviewer's connected account and the organiser are
 * the interviewer, the one guest is the candidate, anyone else is another person. Names are compared and forgotten.
 */
// SAFETY: a role is never guessed: two guests, two people of one name or a speaker Graph does not list leave every line
// unclear, and the interviewer says who the candidate is (AIV-P2-099).
export function speakerRoles(
  speakers: readonly string[],
  people: readonly Participant[],
  interviewers: ReadonlySet<string>,
): Map<string, SpeakerRole> | null {
  if (people.filter((p) => p.id === null).length !== 1) return null;
  const roles = new Map<string, SpeakerRole>();
  for (const speaker of speakers) {
    const [person, ...others] = people.filter((p) => p.name === speaker);
    if (!person || others.length) return null;
    roles.set(speaker, person.id === null ? 'candidate' : interviewers.has(person.id) ? 'interviewer' : 'other');
  }
  return [...roles.values()].includes('candidate') ? roles : null;
}

/** The lines to store: roles where they are known, else each speaker's number in order of speaking, never a label. */
export function linesOf(
  cues: readonly Cue[],
  roles: ReadonlyMap<string, SpeakerRole> | null,
): (TranscriptLine & { speaker: number | null })[] {
  const order = [...new Set(cues.flatMap((cue) => (cue.speaker ? [cue.speaker] : [])))];
  return cues.map(({ speaker, startMs, endMs, text }) => ({
    role: (speaker !== null && roles?.get(speaker)) || 'unclear',
    speaker: roles || speaker === null ? null : order.indexOf(speaker) + 1,
    startMs,
    endMs,
    text,
  }));
}
