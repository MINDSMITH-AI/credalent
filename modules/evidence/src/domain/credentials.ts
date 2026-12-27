// Assessments, portfolios and certifications asked for on an evidence request (AIV-P1-561) and a person's review of a
// work sample (AIV-P2-114), each with the limit it carries (AGENTS.md 1.6). Pure.
import { auditReasonSchema } from '@credalent/audit';
import { z } from 'zod';
import type { Provenance, SourceKind, Strength } from './evidence.ts';

/** What a recruiter may ask one claim or competency ask to be shown with; the answer is stored under `kind`. */
export const ASKS_FOR = {
  take_home: { kind: 'assessment', label: 'Take-home exercise', limit: 'Who did the work is not observed.' },
  test_result: {
    kind: 'assessment',
    label: 'Test result',
    limit: 'Provider-reported; method not inspected. Who took it is not observed unless the provider proctored it.',
  },
  portfolio: { kind: 'portfolio', label: 'Portfolio', limit: 'Candidate-supplied; authorship not confirmed.' },
  certificate: { kind: 'certification', label: 'Certificate', limit: 'Claim until the issuer confirms it.' },
} as const satisfies Record<string, { kind: SourceKind; label: string; limit: string }>;
export type AsksFor = keyof typeof ASKS_FOR;
export const ASKS_FOR_KEYS = Object.keys(ASKS_FOR) as [AsksFor, ...AsksFor[]];
/** Most restrictive first: a certificate is a claim at most Low, whatever else the same file was given for. */
export const ASKS_FOR_PRIORITY: readonly AsksFor[] = ['certificate', 'test_result', 'take_home', 'portfolio'];
/** The label of the source a work-sample review makes: it answers no item of the request. */
export const WORK_SAMPLE_LABEL = 'Work sample, reviewed';
export const asksForSchema = z.enum(ASKS_FOR_KEYS);

/** The kinds a candidate's answer to a request is stored under. */
export const ANSWER_KINDS = ['portal_submission', 'assessment', 'portfolio', 'certification'] as const;
export const isAnswerKind = (kind: SourceKind) => (ANSWER_KINDS as readonly SourceKind[]).includes(kind);

/** The fixed limit of a source asked for by name, told apart by the label code gave it; undefined for any other. */
export const sourceLimit = (kind: SourceKind, label: string): string | undefined =>
  Object.values(ASKS_FOR).find((a) => a.kind === kind && a.label === label)?.limit;

/** The limit a source asked for by name keeps on every link the mapping makes of it; a confirmed certificate's says so. */
export function keptLimit(source: { kind: SourceKind; label: string; checkMethod: string | null }) {
  const limit = sourceLimit(source.kind, source.label);
  return limit ? { limit: source.checkMethod === ISSUER_CONFIRMED ? ISSUER_CONFIRMED_LIMIT : limit } : {};
}

/**
 * A read item of a source asked for by name keeps that limit, and a certificate is a claim at most Low until its
 * issuer confirms it (AGENTS.md 1.6). Any other source's item passes unchanged.
 */
export function askedItem<I extends { provenance: Provenance; strength: Strength; limit: string }>(
  source: { kind: SourceKind; label: string },
  item: I,
): I {
  const limit = sourceLimit(source.kind, source.label);
  if (!limit) return item;
  return source.kind === 'certification'
    ? { ...item, provenance: 'claim', strength: 'supporting', limit }
    : { ...item, limit };
}

/** A certification source's check method once a person confirmed it on the issuer's own verification page. */
export const ISSUER_CONFIRMED = 'Confirmed by the issuer';
export const ISSUER_CONFIRMED_LIMIT =
  'Confirmed by the issuer: shows the certificate is held, not how well the skill is used.';

/**
 * What a person records of a received assessment or certificate: who issued or ran it, what it names or measured, when,
 * and, for a certificate, the issuer's verification link and whether they checked it there.
 */
export const credentialSchema = z
  .strictObject({
    issuer: z.string().trim().min(1).max(200),
    name: z.string().trim().min(1).max(200),
    awardedOn: z.iso.date().nullable(),
    verificationUrl: z
      .url({ protocol: /^https$/ })
      .max(2048)
      .nullable(),
    confirmed: z.boolean(),
    /** The one claim item the issuer's record supports (never a whole competency). */
    supportsItemId: z.uuid().nullable(),
  })
  // SAFETY: nothing is "confirmed by the issuer" without the issuer's own page to check it on (AGENTS.md 1.6).
  .refine((c) => !c.confirmed || c.verificationUrl !== null, { path: ['verificationUrl'] });
export type CredentialInput = z.infer<typeof credentialSchema>;

/** The scorecard's ratings (the assessment module's RATINGS; the web app tests they match). */
export const REVIEW_RATINGS = ['not_shown', 'partly_shown', 'clearly_shown', 'strongly_shown'] as const;
export type ReviewRating = (typeof REVIEW_RATINGS)[number];

export const QUOTE_MAX = 500;
export const workReviewSchema = z.strictObject({
  rating: z.enum(REVIEW_RATINGS),
  quote: z.string().trim().min(1).max(QUOTE_MAX),
  /** The reviewer's reason for a rating that can change a score (AGENTS.md 3.6): the deletable audit note (ADR-025). */
  note: auditReasonSchema,
});
export type WorkReviewInput = z.input<typeof workReviewSchema>;

const words = (text: string) => text.replace(/\s+/g, ' ').trim();
/** True when the quoted passage is in the answer; line breaks and runs of spaces do not count. */
export const quotesAnswer = (answer: string, quote: string) =>
  words(quote) !== '' && words(answer).includes(words(quote));

const REVIEWERS = {
  owner: 'the workspace owner',
  admin: 'an admin',
  recruiter: 'a recruiter',
  hiring_owner: 'the hiring owner',
  interviewer: 'an interviewer',
} as const;
export const reviewedLimit = (role: keyof typeof REVIEWERS) =>
  `A work sample reviewed by ${REVIEWERS[role]}: shows the work as sent, not who did it or under what conditions.`;

/**
 * The item a review stores. Clearly or Strongly shown is Medium at the level the job needs, never above 4: one reviewer
 * is not a second source. Partly or Not shown is recorded at level 0: it adds nothing, and takes nothing away from what
 * the candidate had (answering a request never makes them look worse).
 */
export function reviewedStrength(rating: ReviewRating, levelNeeded: number): { strength: Strength; level: number } {
  return rating === 'clearly_shown' || rating === 'strongly_shown'
    ? { strength: 'medium', level: Math.min(levelNeeded, 4) }
    : { strength: 'supporting', level: 0 };
}
