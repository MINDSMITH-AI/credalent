import type { FactAsk } from '@credalent/evidence';
import { z } from 'zod';

// AIV-P2-163: the "Practical facts" block a recruiter adds to an evidence request draft. Pure. The block names which
// facts the candidate is asked; her answers go to the application's practical facts as hers, never scored, never sent
// to the AI and never mapped (facts-not-ranking).

/**
 * The block's parts, in the order the upload page asks them: the evidence module's FACT_ASKS (held equal by a test). A
 * copy, so the candidate apply page's bundle does not take in the evidence module's contracts for five names.
 */
export const FACT_PARTS = [
  'salary',
  'notice',
  'rightToWork',
  'location',
  'shifts',
] as const satisfies readonly FactAsk[];

/** "Save" of the block: the parts chosen, checked again by the evidence module (`factAsksSchema`). */
export const saveFactsInput = z.strictObject({
  requestId: z.uuid(),
  facts: z.array(z.enum(FACT_PARTS)).max(FACT_PARTS.length),
});
export type FactsError = 'alreadySent' | 'failed';
export type SaveFactsOutcome = { ok: true; facts: FactAsk[] } | { ok: false; error: FactsError };

/** The parts after ticking or unticking one, in the block's order. */
export const toggled = (chosen: readonly FactAsk[], part: FactAsk, on: boolean): FactAsk[] =>
  FACT_PARTS.filter((p) => (p === part ? on : chosen.includes(p)));

/** The block's view model: each tick is saved on the draft at once; nothing is sent. */
export type FactsBlockView = {
  chosen: FactAsk[];
  status: 'saving' | 'saved' | FactsError | null;
  onToggle: (part: FactAsk, on: boolean) => void;
};
