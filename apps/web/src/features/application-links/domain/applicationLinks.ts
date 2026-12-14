// The links a recruiter shares for one job (AIV-P3-018). Pure: no React, no I/O (ADR-003).

export type ApplicationLinks = { listing: string; direct: string; linkedin: string };

/**
 * The job's public addresses on the configured origin. The slug is the stable public id (editing the title never
 * changes it); nothing else about the job or workspace is in them. Null without an origin or a slug (pilot mode closes
 * the candidate site, so there is nothing to share).
 */
export function applicationLinks(origin: string | undefined, slug: string | null): ApplicationLinks | null {
  if (!origin || !slug) return null;
  const base = `${new URL(origin).origin}/jobs/${slug}`;
  return { listing: base, direct: `${base}/apply`, linkedin: `${base}/apply?source=linkedin` };
}
