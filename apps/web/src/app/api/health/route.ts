import { env } from '../../../server/env';
import { publicEntry } from '../../../server/publicEntry';

// Liveness probe. No dependencies; the body is the status and nothing else (AIV-P1-401). The deploy smoke test asks
// "is this commit live?" with `?commit=<sha>`: the answer is 200 or 409, so the running commit and environment are
// never printed. They stay in the startup log.
export const GET = publicEntry(
  'liveness probe; returns only a status, confirms a commit it is told, no data',
  (request: Request): Response => {
    const asked = new URL(request.url).searchParams.get('commit');
    const mismatch = asked !== null && asked !== env().COMMIT_SHA;
    return Response.json({ status: mismatch ? 'unavailable' : 'ok' }, { status: mismatch ? 409 : 200 });
  },
);
