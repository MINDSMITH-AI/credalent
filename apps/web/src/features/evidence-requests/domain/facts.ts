import type { FactAsk } from '@credalent/evidence';
import { z } from 'zod';
import { FACT_PARTS } from '@/features/candidate-apply/domain/practicalDetails.ts';

// AIV-P2-163: the "Practical facts" block a recruiter adds to an evidence request draft. Pure. The block names which
// facts the candidate is asked; her answers go to the application's practical facts as hers, never scored, never sent
// to the AI and never mapped (facts-not-ranking).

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

/** The block's view model: each tick shows at once and is saved on the draft, none lost to one still saving; nothing is sent. */
export type FactsBlockView = {
  chosen: FactAsk[];
  status: 'saving' | 'saved' | FactsError | null;
  onToggle: (part: FactAsk, on: boolean) => void;
};
