import { isReachable } from '@credalent/db/client';
import { getProbeDb } from '../../../server/db';
import { publicEntry } from '../../../server/publicEntry';

// Readiness probe for Container Apps and the deploy smoke test. Names nothing, not even a failing dependency (AIV-P1-401).
// It runs on its own connection, so a saturated main pool does not take the app out of rotation (AIV-P1-421).
// shortcut: public and unthrottled, each call runs `select 1` on the probe's one connection; rate-limit it at the edge with Front Door (AIV-P5-E03, #34)
export const GET = publicEntry('readiness probe; returns only a status, no data', async (): Promise<Response> => {
  const ok = await isReachable(getProbeDb(), 2000);
  return Response.json({ status: ok ? 'ok' : 'unavailable' }, { status: ok ? 200 : 503 });
});
