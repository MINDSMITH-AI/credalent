// The moderation queue's rules over a published listing (AIV-P5-026, #530). Pure. The rules are suggestions only: they
// put a listing in front of a person and never change it (AGENTS.md 1.5).
import { z } from 'zod';
import { JobError } from './job.ts';
import { ageLimitIn, asksApplicantsToPay, asksForPhoto, publicWords, type PublicWords } from './seo.ts';

/** What a rule found: a photo request, an upper age limit, or a request that applicants pay. */
export type ListingFlag = { rule: 'photo' } | { rule: 'age'; limit: number } | { rule: 'pay' };

/** Every rule that matches the listing's public words, in the order the suggestion fixes them; empty when none does. */
export function listingFlags(job: PublicWords): ListingFlag[] {
  const text = publicWords(job);
  const limit = ageLimitIn(text);
  const flags: ListingFlag[] = [];
  if (asksForPhoto(text)) flags.push({ rule: 'photo' });
  if (limit !== null) flags.push({ rule: 'age', limit });
  if (asksApplicantsToPay(text)) flags.push({ rule: 'pay' });
  return flags;
}

/** The flags a person was shown, sent back with their decision so a listing changed since is refused. */
export const shownFlagsSchema = z.array(
  z.discriminatedUnion('rule', [
    z.strictObject({ rule: z.literal('photo') }),
    z.strictObject({ rule: z.literal('age'), limit: z.int().min(18).max(70) }),
    z.strictObject({ rule: z.literal('pay') }),
  ]),
);

/** Whether the listing still reads as the person saw it: the same rules, in the same order, with the same age. */
export const sameFlags = (a: readonly ListingFlag[], b: readonly ListingFlag[]): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** A person's decision, stored on the listing until it next changes. `public_job_moderation_check` lists these. */
export const MODERATION_DECISIONS = ['no_problem', 'fix_asked', 'removed'] as const;
export type ModerationDecision = (typeof MODERATION_DECISIONS)[number];

/** "Ask for a fix" and "Remove" carry the message and the reason the owner is sent; "No problem" carries neither. */
export const moderationDecisionSchema = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('no_problem') }),
  z.strictObject({
    decision: z.enum(['fix_asked', 'removed']),
    message: z.string().trim().min(1).max(1000),
    reason: z.string().trim().min(1).max(500),
  }),
]);
export type ModerationDecisionInput = z.infer<typeof moderationDecisionSchema>;

/** The decisions an owner may appeal, each stored as a `listing_decision` row. `listing_decision_check` lists these. */
export const APPEALABLE_DECISIONS = ['fix_asked', 'removed'] as const satisfies readonly ModerationDecision[];
export type AppealableDecision = (typeof APPEALABLE_DECISIONS)[number];

/** What a person decides on an appeal: the owner was right, or the decision stays. `listing_decision_outcome_check`. */
export const APPEAL_OUTCOMES = ['accepted', 'kept'] as const;
export type AppealOutcome = (typeof APPEAL_OUTCOMES)[number];

/** How long after a decision its owner may appeal it (AIV-P5-062). */
export const APPEAL_DAYS = 30;
const DAY_MS = 86_400_000;

/** The last moment an appeal of a decision made at `decidedAt` is taken. */
export const appealUntil = (decidedAt: Date): Date => new Date(decidedAt.getTime() + APPEAL_DAYS * DAY_MS);

/** Throws unless the decision may still be appealed at `now`: once, and within APPEAL_DAYS. */
export function assertAppealable(decision: { decidedAt: Date; appealedAt: Date | null }, now: Date): void {
  if (decision.appealedAt) throw new JobError('already_appealed');
  if (now > appealUntil(decision.decidedAt)) throw new JobError('appeal_window');
}

/** The owner's appeal: why the decision should change. */
export const appealSchema = z.strictObject({ explanation: z.string().trim().min(1).max(1000) });

/** An operator's decision on an appeal: the reason is always sent to the owner. */
export const appealDecisionSchema = z.strictObject({
  outcome: z.enum(APPEAL_OUTCOMES),
  reason: z.string().trim().min(1).max(500),
});
export type AppealDecisionInput = z.infer<typeof appealDecisionSchema>;
