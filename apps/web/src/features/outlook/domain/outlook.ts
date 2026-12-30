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

// The job's linked folder (AIV-P2-174), on its "Bring in candidates" page.

export type OutlookFolderOption = { id: string; path: string };
export type OutlookProblemCode = 'not_connected' | 'unreachable' | 'folder_gone' | 'already_linked';

export type JobOutlookView = {
  connection: OutlookStatus;
  link: null | {
    /** The viewer's own mailbox; a colleague's folder name is not shown. */
    folderName: string | null;
    mine: boolean;
    importing: boolean;
    processed: number;
    total: number;
    added: number;
    listed: number;
    problem: 'reconnect' | 'folder_gone' | 'unreachable' | 'owner_unavailable' | null;
    /** When the folder was last read to the end, in the workspace's time zone. */
    lastChecked: string | null;
  };
};

export type OutlookFolderAnswers = {
  folders(jobId: string): Promise<{ folders: OutlookFolderOption[] } | { problem: OutlookProblemCode }>;
  preview(
    jobId: string,
    folderId: string,
  ): Promise<{ emails: number; dailyCap: number } | { problem: OutlookProblemCode }>;
  link(jobId: string, folderId: string): Promise<{ problem: OutlookProblemCode } | null>;
  unlink(jobId: string): Promise<void>;
};

/** The "Link a folder" dialog. */
export type LinkDialogView = {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Null while Outlook is being asked. */
  folders: OutlookFolderOption[] | null;
  folderId: string;
  onFolderChange(folderId: string): void;
  preview: { emails: number; dailyCap: number } | null;
  confirmed: boolean;
  onConfirmedChange(confirmed: boolean): void;
  pending: boolean;
  problem: OutlookProblemCode | 'failed' | null;
  onImport(): void;
};
