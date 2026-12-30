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
