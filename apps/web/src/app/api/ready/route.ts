import { databaseDown } from '../../../server/maintenance';
import { publicEntry } from '../../../server/publicEntry';

// Readiness probe for Container Apps and the deploy smoke test. Names nothing, not even a failing dependency (AIV-P1-401).
// It runs on its own connection, so a saturated main pool does not take the app out of rotation (AIV-P1-421).
// Public: the answer is cached for 5 s (maintenance.ts), so a flood costs one query per window per replica.
export const GET = publicEntry('readiness probe; returns only a status, no data', async (): Promise<Response> => {
  const ok = !(await databaseDown());
  return Response.json({ status: ok ? 'ok' : 'unavailable' }, { status: ok ? 200 : 503 });
});
