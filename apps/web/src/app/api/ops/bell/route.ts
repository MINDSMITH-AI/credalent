import { operatorBellCount, platformOperator } from '@/server/operator';

// AIV-P2-230: the operator bell's number, read after the page. A number and whether it is complete, nothing else.
// Outside the proxy's protected paths on purpose, as the recruiter bell's: reading it is no activity on the session.
export async function GET(): Promise<Response> {
  await platformOperator('console.open');
  return Response.json(await operatorBellCount(), { headers: { 'cache-control': 'private, no-store' } });
}
