// A recruiter's own Outlook, read only (AIV-P2-173, ADR-034).

/** A connection is started and finished within this. */
export const CONNECT_MINUTES = 10;

export type OutlookConnection = {
  workspaceId: string;
  userId: string;
  /** Null once Microsoft ended the access: "Reconnect Outlook". */
  sealedRefreshToken: string | null;
  connectedAt: Date;
};

/** Microsoft asks for the organisation's admin to approve the app first. */
export const needsAdmin = (error: string, description = '') =>
  error === 'consent_required' || /\bAADSTS(65001|9009[45])\b/.test(description);

// The linked folder (AIV-P2-174).

/** Why the last read of a linked folder stopped. */
export const OUTLOOK_PROBLEMS = ['reconnect', 'folder_gone', 'unreachable', 'owner_unavailable'] as const;
export type OutlookProblem = (typeof OUTLOOK_PROBLEMS)[number];

/** One job's linked folder. `folderName` is the recruiter's own text: shown to them only, never logged. */
export type OutlookLink = {
  workspaceId: string;
  jobId: string;
  /** Whose mailbox: the only member whose connection reads it. */
  userId: string;
  folderId: string;
  folderName: string;
  linkedAt: Date;
  /** Microsoft's next or delta link; null before the first page. */
  cursor: string | null;
  /** Emails with attachments when linked, and how many of them the first import has read. */
  totalEmails: number;
  processedEmails: number;
  /** When the first import finished. */
  importedAt: Date | null;
  lastCheckedAt: Date | null;
  problem: OutlookProblem | null;
  /** Microsoft's change notifications for the folder (AIV-P2-175); they lapse unless renewed. */
  subscriptionId: string | null;
  subscriptionExpiresAt: Date | null;
};

/** Microsoft keeps a mail subscription for at most 7 days: ask for 6, and renew with a day left. */
export const SUBSCRIPTION_MS = 6 * 24 * 60 * 60_000;
export const RENEW_WITHIN_MS = 24 * 60 * 60_000;
/** Whether a subscription is to be made or renewed now. */
export const renewalDue = (expiresAt: Date | null, now: Date) =>
  !expiresAt || expiresAt.getTime() - now.getTime() < RENEW_WITHIN_MS;

/** What Microsoft Graph could not do: the kind only, as its answers hold mail (AGENTS.md 1.2). */
export class OutlookMailError extends Error {
  override name = 'OutlookMailError';
  readonly kind: 'gone' | 'stale' | 'busy' | 'conflict' | 'failed';
  readonly retryAfterSeconds: number;
  constructor(kind: OutlookMailError['kind'], retryAfterSeconds = 300) {
    super(kind);
    this.kind = kind;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/** A name over the arrivals' 255 characters keeps its extension, so it is still read for what it is. */
export function fitFileName(name: string): string {
  const trimmed = name.trim() || 'attachment';
  if (trimmed.length <= 255) return trimmed;
  const dot = trimmed.lastIndexOf('.');
  const extension = dot < 0 ? '' : trimmed.slice(dot).slice(0, 11);
  return trimmed.slice(0, 255 - extension.length) + extension;
}

/** Microsoft's folder ids are base64. Anything else, `..` above all, could name the whole mailbox in the address. */
export const OUTLOOK_FOLDER_ID = /^[A-Za-z0-9_=-]+$/;
