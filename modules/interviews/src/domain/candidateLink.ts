// The candidate's interview page (AIV-P1-199): a signed link, `/i/<token>`, to the time, the meeting link and the
// guidelines. Pure.

/** The wording version the candidate ticks; the words live in `packages/i18n` under this version. A new wording is a new version. */
export const GUIDELINES_VERSION = 'interview-guidelines@1';

/** The link closes this long after the scheduled time. */
const OPEN_AFTER_HOURS = 2;

/**
 * An interview's link: only the SHA-256 of the token is stored. It closes by itself at `expiresAt`, and is revoked when
 * the interview is moved, cancelled or its scorecard submitted. Issuing a new one revokes the old.
 */
export type CandidateLink = {
  id: string;
  workspaceId: string;
  /** The interview whose page the link opens; moves to a remaining panellist's when its interviewer is withdrawn. */
  interviewId: string;
  /** With `round`, what the link belongs to (AIV-P1-316): one open link per candidate application and round. */
  applicationId: string;
  round: number;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  /** When the candidate ticked "I have read the guidelines", and the wording version they read; null before. */
  guidelinesReadAt: Date | null;
  guidelinesVersion: string | null;
};

/** 2 hours after the interview's scheduled time. */
export const linkExpiry = (scheduledAt: Date) => new Date(scheduledAt.getTime() + OPEN_AFTER_HOURS * 3_600_000);

/** The candidate's page for the link: the random token only (AGENTS.md 1.2). */
export const joinPath = (token: string) => `/i/${token}`;
