import type { CvJob } from '@credalent/candidate-accounts';
import { checkCvFile } from '@credalent/candidate-accounts/composition';
import { SLUG } from '@credalent/jobs';
import { log } from '@credalent/observability';
import { CV_MAX_BYTES } from '@/features/candidate-cv-check/domain/cvCheck.ts';
import { candidateSite } from '@/server/flags';
import { publicEntry } from '@/server/publicEntry';
import { getPublicJobs } from '@/server/publicJobs';
import { windowLimiter } from '@/server/rateLimit';

// The free CV check (AIV-P3-010). A route, not a server action: the file is the whole body, so its size is capped here
// and by the proxy's own 10 MB. Nothing is stored; the file, its name its text and what the check found reach no log
// (AGENTS.md 1.2). `?job=` is a published job's slug (AIV-P3-011).

// shortcut: the last X-Forwarded-For entry, per replica, as candidate-apply/services/limit.ts; see its note.
const allow = windowLimiter(10, 60_000);
// Whoever asks, a replica reads two files at once at most: each can take much memory.
const MAX_AT_ONCE = 2;
let reading = 0;

/** The body, or null once it passes the limit: never read further than that. */
async function capped(request: Request): Promise<Uint8Array | null> {
  if (Number(request.headers.get('content-length') ?? 0) > CV_MAX_BYTES) return null;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for await (const chunk of (request.body ?? []) as AsyncIterable<Uint8Array<ArrayBuffer>>) {
    size += chunk.length;
    if (size > CV_MAX_BYTES) return null;
    chunks.push(chunk);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

const refuse = (error: string, status: number) => Response.json({ error }, { status });

const failed = (error: unknown, message: string) =>
  // The type only: a message could quote the file.
  log.warn({ area: 'cv-check', 'error.type': error instanceof Error ? error.name : 'unknown' }, message);

/** The open job's public words and nothing else of it; undefined when there is none, and readability still answers. */
async function jobFor(slug: string | null): Promise<CvJob | undefined> {
  if (!slug || slug.length > 100 || !SLUG.test(slug)) return undefined;
  try {
    const found = await getPublicJobs().findPublicJob(slug);
    if (!found?.open) return undefined;
    const { title, description, competencies } = found.job;
    return {
      title,
      description,
      competencies: competencies.map(({ name, candidateEvidence }) => ({ name, candidateEvidence })),
    };
  } catch (error) {
    failed(error, 'cv check: job not read');
    return undefined;
  }
}

export const POST = publicEntry(
  "reads a visitor's own file in memory, answers checks about it and keeps nothing; limited per address",
  async (request: Request): Promise<Response> => {
    // Closed while the recruiter pilot runs, before the body is read (AIV-P2-094).
    candidateSite();
    const address = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown';
    if (!allow(address, Date.now()) || reading >= MAX_AT_ONCE) return refuse('limited', 429);
    reading += 1;
    try {
      const bytes = await capped(request);
      if (!bytes) return refuse('tooLarge', 413);
      const job = await jobFor(new URL(request.url).searchParams.get('job'));
      return Response.json(await checkCvFile(bytes, job));
    } catch (error) {
      failed(error, 'cv check failed');
      return refuse('unreadable', 422);
    } finally {
      reading -= 1;
    }
  },
);
