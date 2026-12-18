// The candidate site's read model of a published job (AIV-P3-002): the allow-listed listing (AIV-P1-015) plus its
// public address and posted date. Nothing here may carry a weight, the client's name, a candidate, a score or an id.
import { z } from 'zod';
import { CATALOGUE_KEY } from './catalogue.ts';
import { CONTRACTS, WORK_PATTERNS, type PublicListing } from './job.ts';

export type PublicJob = Omit<PublicListing, 'descriptor'> & {
  /** Always set: a job is published only with one. */
  descriptor: string;
  /** The public address, e.g. "senior-ai-engineer-3f9a1c0b2d4e"; never the internal id. */
  slug: string;
  postedAt: Date;
  /**
   * A person chose "No problem" in moderation (#530) for the listing as it reads now: the payment rule no longer keeps
   * it from search engines. Never leaves in `toPublicJobJson`.
   */
  searchCleared?: true;
  /** A recruiter hid the job (AIV-P1-668): it is not on the list or the sitemap, its page is `noindex`, its link works. */
  unlisted?: true;
};

/**
 * What a slug lookup finds: an open job; one not open, with `job` only when its close day has passed (AIV-P3-017: its
 * page still says when applications closed), none when it was taken down ("no longer open"); or nothing, also for a job
 * whose applications have not opened yet.
 */
export type PublicJobLookup = { open: true; job: PublicJob } | { open: false; job?: PublicJob } | null;

/** A slug: lowercase letters, digits and hyphens. Anything else is not a job address. */
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_TITLE_MAX = 60;

/** "Senior Product Manager, Payments" + "3f9a1c0b2d4e" -> "senior-product-manager-payments-3f9a1c0b2d4e". */
export const slugFor = (title: string, suffix: string): string => {
  const words = title
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .slice(0, SLUG_TITLE_MAX)
    .replaceAll(/^-+|-+$/g, '');
  return words ? `${words}-${suffix}` : suffix;
};

/**
 * The public contract as JSON, the shape every public response is parsed through on its way out. `strict`, so a
 * field added to the read model by mistake (a weight, a client name) fails the response instead of leaking.
 */
export const publicJobJson = z.strictObject({
  slug: z.string().regex(SLUG),
  title: z.string(),
  jobType: z.string().regex(CATALOGUE_KEY),
  descriptor: z.string(),
  location: z.string().nullable(),
  payBand: z.strictObject({ minMinor: z.int(), maxMinor: z.int(), currency: z.string().length(3) }).nullable(),
  description: z.string().nullable(),
  contract: z.enum(CONTRACTS).nullable(),
  workPattern: z.enum(WORK_PATTERNS).nullable(),
  competencies: z.array(
    z.strictObject({ name: z.string(), candidateEvidence: z.string().nullable(), levelNeeded: z.int().min(1).max(5) }),
  ),
  postedAt: z.iso.datetime(),
  applicationsOpenOn: z.iso.date().nullable(),
  applicationsCloseOn: z.iso.date().nullable(),
});
export type PublicJobJson = z.infer<typeof publicJobJson>;

/**
 * A stored listing's competencies as the candidate site may show them: name, level and the candidate-facing text, or
 * null for the page's fallback. A listing written before AIV-P1-374 holds the recruiter's `evidenceExpected`; it is
 * dropped here, never shown in its place.
 */
export const candidateCompetencies = (
  stored: readonly { name: string; levelNeeded: number; candidateEvidence?: string | null }[],
): PublicListing['competencies'] =>
  // SAFETY: only these three fields leave; nothing else on a stored competency reaches a candidate (AIV-P1-374).
  stored.map(({ name, levelNeeded, candidateEvidence }) => ({
    name,
    levelNeeded,
    candidateEvidence: candidateEvidence ?? null,
  }));

export const toPublicJobJson = ({ searchCleared: _cleared, unlisted: _unlisted, ...job }: PublicJob): PublicJobJson =>
  publicJobJson.parse({ ...job, postedAt: job.postedAt.toISOString() });
