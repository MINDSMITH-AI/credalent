// A match run (AIV-P2-021): who is due, and what has not been checked and why. Pure; ids only.

export const BATCH_SIZE = 50;
export const CHECK_STATES = ['waiting', 'queued', 'checked', 'failed'] as const;
/** `budget`: today's AI budget is used up. `changed`: the guide or job moved under the run, or it stalled. */
export const STOP_REASONS = ['budget', 'changed'] as const;
export type StopReason = (typeof STOP_REASONS)[number];
/** A run with no progress this long is taken to have lost its messages, so a start replaces it. */
export const STALLED_AFTER_MS = 60 * 60_000;

export type MatchCheck = {
  jobId: string;
  candidateId: string;
  runId: string;
  rubricVersionId: string;
  state: (typeof CHECK_STATES)[number];
  /** The evidence the check was queued on; null until queued. */
  signature: string | null;
  updatedAt: Date;
};

export type NotCheckedReason = 'waiting' | 'budget_used_up' | 'could_not_read';

/** Checked already: a result on this guide version from the evidence they have now. Anything else is due. */
export const isChecked = (check: MatchCheck | undefined, versionId: string, signature: string | undefined) =>
  check?.state === 'checked' && check.rubricVersionId === versionId && check.signature === signature;

/** Each eligible person as checked or not yet checked with why, so nobody is silently left off. */
export function matchStates(
  candidateIds: readonly string[],
  checks: ReadonlyMap<string, MatchCheck>,
  versionId: string,
  signatures: ReadonlyMap<string, string>,
  stopped: StopReason | null,
): { candidateId: string; state: 'checked' | NotCheckedReason }[] {
  return candidateIds.map((candidateId) => {
    const check = checks.get(candidateId);
    const signature = signatures.get(candidateId);
    if (isChecked(check, versionId, signature)) return { candidateId, state: 'checked' };
    // A failure stands until their evidence changes: nothing readable has no signature, as when it was tried.
    const failed =
      check?.state === 'failed' && check.rubricVersionId === versionId && check.signature === (signature ?? null);
    return { candidateId, state: failed ? 'could_not_read' : stopped === 'budget' ? 'budget_used_up' : 'waiting' };
  });
}
