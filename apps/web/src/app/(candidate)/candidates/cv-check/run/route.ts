import { checkCvFile } from '@credalent/candidate-accounts/composition';
import { log } from '@credalent/observability';
import { CV_MAX_BYTES } from '@/features/candidate-cv-check/domain/cvCheck.ts';
import { candidateSite } from '@/server/flags';
import { publicEntry } from '@/server/publicEntry';
import { windowLimiter } from '@/server/rateLimit';

// The free CV check (AIV-P3-010). A route, not a server action: the file is the whole body, so its size is capped here
// and by the proxy's own 10 MB. Nothing is stored; the file, its name and its text reach no log (AGENTS.md 1.2).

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
      return bytes ? Response.json(await checkCvFile(bytes)) : refuse('tooLarge', 413);
    } catch (error) {
      // The type only: a message could quote the file.
      log.warn({ area: 'cv-check', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'cv check failed');
      return refuse('unreadable', 422);
    } finally {
      reading -= 1;
    }
  },
);
