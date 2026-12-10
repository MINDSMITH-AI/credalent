import { SLUG, toPublicJobJson } from '@credalent/jobs';
import { candidateSite } from '@/server/flags';
import { publicEntry } from '@/server/publicEntry';
import { getPublicJobs } from '@/server/publicJobs';

// One published job for the candidate site (AIV-P3-002), read as the aivera_public role. Only the strict public
// contract leaves, so a weight, client name, candidate, score or id cannot. Codes, not text: the pages own the words.
export const GET = publicEntry(
  'one published job for the candidate site, read as aivera_public through the strict public contract',
  async (_request: Request, { params }: RouteContext<'/api/public/jobs/[slug]'>): Promise<Response> => {
    candidateSite();
    const { slug } = await params;
    const found = slug.length <= 100 && SLUG.test(slug) ? await getPublicJobs().findPublicJob(slug) : null;
    if (!found) return Response.json({ error: 'not_found' }, { status: 404 });
    // Past its close day (AIV-P3-017): its page still says when applications closed; the API lists open jobs only.
    if (!found.open)
      return Response.json({ error: found.job ? 'applications_closed' : 'no_longer_open' }, { status: 404 });
    return Response.json(toPublicJobJson(found.job));
  },
);
