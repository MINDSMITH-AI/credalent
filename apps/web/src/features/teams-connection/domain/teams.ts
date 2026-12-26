import type { AllowOutcome, ConnectOutcome } from '@credalent/interviews';

const OUTCOMES = ['connected', 'admin_consent', 'expired', 'failed'] as const satisfies readonly ConnectOutcome[];

/** What the account page shows of the member's own Microsoft Teams (AIV-P1-198). */
export type TeamsView = {
  /** Whether this environment has Credalent's Microsoft app registration. */
  available: boolean;
  /** The organisation's name in Microsoft 365, when Microsoft gave it; null when not connected. */
  connection: { organisation: string | null } | null;
  /** How the last "Connect Microsoft Teams" ended, on the way back from Microsoft. */
  outcome: ConnectOutcome | null;
};

/** The callback's word in the address; anything else says nothing. */
export const outcomeOf = (word: unknown): ConnectOutcome | null => OUTCOMES.find((each) => each === word) ?? null;

/** What Settings shows of the workspace's Teams transcripts (AIV-P2-100). */
export type TranscriptsView = {
  available: boolean;
  allowed: boolean;
  /** Only a workspace admin starts it. */
  canEdit: boolean;
  outcome: AllowOutcome | null;
};

const ALLOW_OUTCOMES = ['allowed', 'refused', 'expired'] as const satisfies readonly AllowOutcome[];
export const allowOutcomeOf = (word: unknown): AllowOutcome | null =>
  ALLOW_OUTCOMES.find((each) => each === word) ?? null;
