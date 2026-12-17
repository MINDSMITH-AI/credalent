// AIV-P1-496: "Run first pass" for one candidate on the ranking, always after a preview (AGENTS.md 1.5). It assesses;
// it rejects, moves and contacts nobody.

/** What one row's "Run first pass" runs: opaque ids and the name the preview shows. */
export type FirstPassTarget = { candidateId: string; jobId: string; name: string | null };

/** What the ranking's "Run first pass" controller gives the not-assessed list. */
export type FirstPassRowView = {
  /** The candidate whose preview is open, or null. */
  openFor: string | null;
  /** Queued from this page: the row says so and offers no second run. */
  queued: ReadonlySet<string>;
  /** Left the job since the preview: nothing ran, the row says so (as the Inbox's "refused"). */
  refused: ReadonlySet<string>;
  onOpen: (target: FirstPassTarget) => void;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
};
