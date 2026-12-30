import type { ConnectOutlookOutcome, OutlookStatus } from '@credalent/intake';

/** What Settings, Integrations says of the member's own Outlook (AIV-P2-173). */
export type OutlookView = {
  /** The environment has the app registration and the key. */
  available: boolean;
  status: OutlookStatus;
  /** Set on the way back from Microsoft. */
  outcome: ConnectOutlookOutcome | null;
};

const OUTCOMES = ['connected', 'admin_consent', 'failed'] as const satisfies readonly ConnectOutlookOutcome[];

/** The word the callback puts in the address; anything else says nothing. */
export const outlookOutcomeOf = (value: string | string[] | undefined): ConnectOutlookOutcome | null =>
  OUTCOMES.find((outcome) => outcome === value) ?? null;

export type DisconnectView = { open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => Promise<void> };
