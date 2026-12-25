import type { Strength } from '@credalent/evidence';
import { z } from 'zod';
import type { ShownProvenance, SourceChip } from './evidenceCards.ts';

// AIV-P2-063: two sources the model flagged as contradicting, both kept on the competency's card, and a person's
// resolution of them. Types only from @credalent/evidence: the browser takes this file.

export type ContradictionSide = {
  itemId: string;
  excerpt: string;
  strength: Strength;
  provenance: ShownProvenance;
  sources: SourceChip[];
  /** The source a person let stand; false while open. */
  stands: boolean;
};

export type ContradictionPair = {
  comparisonId: string;
  sides: [ContradictionSide, ContradictionSide];
  /** Null while open; `both` when a person let both stand, `one` when the other side was set aside. */
  resolved: 'one' | 'both' | null;
  /**
   * What the open flag does to the score, from the items' own provenance: `neither` source counts, or, when one is the
   * candidate's answer to a request (AIV-P1-275), only the `answer` counts zero.
   */
  effect: 'neither' | 'answer';
};

/** A person's choice, by opaque ids; the server action validates it with the same schema (AGENTS.md 3.7). */
export const resolveContradictionSchema = z.strictObject({
  comparisonId: z.uuid(),
  standingItemId: z.uuid().nullable(),
  note: z.string().trim().min(1).max(1000),
  limit: z.string().trim().min(1).max(500),
});

export type ResolveContradictionResult = { ok: boolean };

/** The radio's value for "Both stand"; any other value is the standing item's id. */
export const BOTH_STAND = 'both';

export type ContradictionForm = { standing: string; note: string; limit: string };

/** The "Resolve" dialog, one open at a time; the controller hook builds it and the component only renders it. */
export type ContradictionView = {
  /** The comparison whose dialog is open, or null. */
  openId: string | null;
  onOpenChange: (comparisonId: string, open: boolean) => void;
  form: ContradictionForm;
  onChange: (form: ContradictionForm) => void;
  /** A source is chosen and both texts are filled. */
  ready: boolean;
  pending: boolean;
  /** The last confirm was refused or failed: nothing was changed. */
  failed: boolean;
  onConfirm: () => void;
};
