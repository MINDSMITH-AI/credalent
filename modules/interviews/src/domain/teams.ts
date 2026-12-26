// A recruiter's own Microsoft Teams connection and the calendar event it creates (AIV-P1-198, ADR-020). Pure.

/** How long "Connect Microsoft Teams" may take at Microsoft before it starts again. */
export const CONNECT_MINUTES = 10;

export type TeamsConnection = {
  workspaceId: string;
  userId: string;
  /** The Microsoft tenant and the account's object id (AIV-P2-100 names the organiser by it): opaque ids. */
  tenantId: string;
  objectId: string;
  /** The organisation's name in Microsoft 365, null when Microsoft did not give one. Never the account's name or email. */
  organisation: string | null;
  sealedRefreshToken: string;
  connectedAt: Date;
};

/** What Microsoft answers when the tenant's admin must approve the app first: a code in its error or its description. */
export const needsAdmin = (error: string, description = '') =>
  error === 'consent_required' || /\bAADSTS(65001|90094)\b/.test(description);

// Graph takes a wall-clock time beside its zone, so the instant goes as UTC without its "Z".
const utc = (at: Date) => ({ dateTime: at.toISOString().slice(0, 19), timeZone: 'UTC' });

/**
 * Credalent's own mark on the event, holding the interview's opaque id: a repeat Microsoft refuses as a duplicate finds
 * the first event by it, and no other event is ever read.
 */
export const EVENT_MARK = 'String {5d0a3c52-8f0e-4b57-9f0b-3f6f3a0c1b98} Name CredalentInterview';

/** The body of Graph's `POST /me/events`. */
export type TeamsEvent = ReturnType<typeof teamsEvent>;

/**
 * The calendar event with its Teams meeting: the round and the job in the subject, an empty body, nobody invited (so
 * Microsoft emails nobody, AGENTS.md 1.5), and no recording or transcription setting, which stay the organisation's.
 * `transactionId` is the interview's opaque id, so a retry makes no second event.
 */
export function teamsEvent(event: { interviewId: string; subject: string; start: Date; minutes: number }) {
  return {
    subject: event.subject,
    body: { contentType: 'text', content: '' },
    start: utc(event.start),
    end: utc(new Date(event.start.getTime() + event.minutes * 60_000)),
    attendees: [],
    isOnlineMeeting: true,
    onlineMeetingProvider: 'teamsForBusiness',
    transactionId: event.interviewId,
    singleValueExtendedProperties: [{ id: EVENT_MARK, value: event.interviewId }],
  };
}
