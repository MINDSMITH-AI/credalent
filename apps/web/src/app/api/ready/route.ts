import { isReachable } from '@credalent/db/client';
import { getProbeDb } from '../../../server/db';
import { publicEntry } from '../../../server/publicEntry';

// Readiness probe for Container Apps and the deploy smoke test. Names failing dependencies, nothing else. It runs on its
// own connection, so a saturated main pool does not take the app out of rotation (AIV-P1-421).
// shortcut: public and unthrottled, each call runs `select 1` on the probe's one connection; rate-limit it at the edge with Front Door (AIV-P5-E03, #34)
export const GET = publicEntry('readiness probe; names failing dependencies, no data', async (): Promise<Response> => {
  const failing = (await isReachable(getProbeDb(), 2000)) ? [] : ['postgres'];
  return Response.json(failing.length ? { status: 'unavailable', failing } : { status: 'ok' }, {
    status: failing.length ? 503 : 200,
  });
});
