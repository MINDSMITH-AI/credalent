// The moderation queue's rules over a published listing (AIV-P5-026, #530). Pure. The rules are suggestions only: they
// put a listing in front of a person and never change it (AGENTS.md 1.5).
import { z } from 'zod';
import type { PublicJob } from './public-job.ts';
import { ageLimitIn, asksApplicantsToPay, asksForPhoto, publicWords } from './seo.ts';

/** What a rule found: a photo request, an upper age limit, or a request that applicants pay. */
export type ListingFlag = { rule: 'photo' } | { rule: 'age'; limit: number } | { rule: 'pay' };

/** Every rule that matches the listing's public words, in the order the suggestion fixes them; empty when none does. */
export function listingFlags(job: PublicJob): ListingFlag[] {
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
