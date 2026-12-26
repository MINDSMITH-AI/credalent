// AIV-P0-931: SEED_ADMIN_EMAILS, the pilot team's sign-ins made admins of the demo workspace. The addresses come from
// the environment at run time only and never reach output: errors name an entry's position, never its value.
import { createHash } from 'node:crypto';
import { z } from 'zod';

export class SeedAdminEmailInvalid extends Error {
  constructor(position: number) {
    super(`SEED_ADMIN_EMAILS entry ${position} is not an email address`);
    this.name = 'SeedAdminEmailInvalid';
  }
}

const email = z.email();

/** Comma-separated, trimmed, empty entries ignored, lower-cased, deduplicated; throws on the first invalid entry (1-based). */
export function parseAdminEmails(raw: string | undefined): string[] {
  const entries = (raw ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  const valid = entries.map((e, i) => {
    if (!email.safeParse(e).success) throw new SeedAdminEmailInvalid(i + 1);
    return e.toLowerCase();
  });
  return [...new Set(valid)];
}

export class SeedReviewerEmailInvalid extends Error {
  constructor() {
    super('SEED_REVIEWER_EMAIL is not one @example.com address');
    this.name = 'SeedReviewerEmailInvalid';
  }
}

/**
 * AIV-P1-241: the directory reviewer's sign-in address, or null when unset. Only example.com, as every person in the demo
 * workspace (personas.md); never echoed. The password is set in the sign-in tenant and never reaches the seed.
 */
export function parseReviewerEmail(raw: string | undefined): string | null {
  const value = raw?.trim().toLowerCase();
  if (!value) return null;
  if (!email.safeParse(value).success || !value.endsWith('@example.com')) throw new SeedReviewerEmailInvalid();
  return value;
}

/** A stable seed-issuer subject for a normalised email that does not carry the email itself. */
export const adminSubject = (normalisedEmail: string) =>
  `admin:${createHash('sha256').update(normalisedEmail).digest('hex')}`;
