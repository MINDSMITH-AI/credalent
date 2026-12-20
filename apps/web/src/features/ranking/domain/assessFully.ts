import { z } from 'zod';

// AIV-P2-161: "Assess fully" from the ranking and a profile, always after a preview (AGENTS.md 1.5). It reads and
// scores; it rejects and contacts nobody.

/** The most people one confirm assesses; a longer list runs its first `ASSESS_MAX`, then the rest. */
export const ASSESS_MAX = 100;

export const assessSchema = z.strictObject({
  targets: z
    .array(z.strictObject({ candidateId: z.uuid(), jobId: z.uuid() }))
    .min(1)
    .max(ASSESS_MAX)
    // Each person and job once: a repeat would be queued and audited twice.
    .refine((targets) => new Set(targets.map((t) => `${t.candidateId}:${t.jobId}`)).size === targets.length),
});

export type AssessResult = { ok: true } | { ok: false; error: 'invalid' | 'refused' | 'failed' };

/** Opaque ids and the name the preview shows. */
export type AssessTarget = { candidateId: string; jobId: string; name: string | null };

/** What the person asked for that waits on the assessment: the preview says why. */
export type AssessWhy = 'interview' | 'request';

/** What the "Assess fully" controller gives the ranking and the profile. */
export type AssessFullyView = {
  /** The open preview, or null. */
  preview: { targets: readonly AssessTarget[]; why?: AssessWhy | undefined } | null;
  /** Confirmed from this page: the row says so and offers no second run. */
  queued: ReadonlySet<string>;
  /** How many the last confirm moved; null before one. */
  done: number | null;
  /** Someone left the job since the preview: nothing ran. */
  refused: boolean;
  onOpen: (targets: readonly AssessTarget[], why?: AssessWhy) => void;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
};
