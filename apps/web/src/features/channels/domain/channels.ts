import type { Channel, ReviewItem } from '@credalent/intake';

/** As `CHANNEL_DAILY_CAP` in @credalent/intake (services/channels.test.ts): a value from that entry pulls node:crypto into the page. */
export const DAILY_CAP = 100;
export const REVIEW_PAGE_SIZE = 10;
/** How many waiting CVs one "Add" takes, as intake's limit. */
export const MAX_ADD = 1000;

/** One Needs review row, its arrival time already in the workspace's zone. `fileName` is candidate data: shown only. */
export type ReviewRow = {
  id: string;
  fileName: string | null;
  fileType: string;
  channel: Channel;
  arrived: string;
  reason: ReviewItem['reason'];
  /** Its CV is stored and clean, so a person may add it. */
  addable: boolean;
  /** It could be added but its channel is off. */
  blockedByOff: boolean;
};

/** What the job's page reads: the API switch, today's cap, and the list, or null when it could not be loaded. */
export type ChannelsData = {
  apiOn: boolean;
  /** The plan has no `api.access` (AIV-P5-043): the calls answer 403, and the channel cannot be turned on. */
  apiLocked?: boolean;
  capReached: boolean;
  review: ReviewRow[] | null;
};

/** What the channel cards show and do; the controller hook builds it and the components render it. */
export type ChannelsController = {
  jobId: string;
  apiOn: boolean;
  apiLocked: boolean;
  capReached: boolean;
  turnOnOpen: boolean;
  onTurnOnOpenChange: (open: boolean) => void;
  confirmed: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
  pending: boolean;
  failed: boolean;
  onTurnOn: () => void;
  turnOffOpen: boolean;
  onTurnOffOpenChange: (open: boolean) => void;
  onConfirmTurnOff: () => Promise<unknown>;
  copied: boolean | null;
  onCopyJobId: () => void;
  review: {
    /** Null: it could not be loaded. */
    rows: ReviewRow[] | null;
    total: number;
    page: number;
    pages: number;
    onPage: (page: number) => void;
    onRetry: () => void;
    addable: number;
    /** A CV waits for its channel to be turned on again. */
    blockedByOff: boolean;
    adding: boolean;
    onAddingChange: (open: boolean) => void;
    onConfirmAdd: () => Promise<unknown>;
    dismissing: ReviewRow | null;
    onDismiss: (row: ReviewRow) => void;
    onDismissClose: () => void;
    onConfirmDismiss: () => Promise<unknown>;
  };
};
