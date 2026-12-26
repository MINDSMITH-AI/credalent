import { FILE_SCOPES } from '@credalent/jobs';
import { z } from 'zod';
import { exportCatalogue, platformOperator } from '@/server/operator';

// "Export" on Import and export (AIV-P1-567): the published catalogue, or one family of its definitions, as a JSON file
// that states its version. Operators only: anyone else is sent to the 403 page, since a route handler's own 403 has no
// page. An unknown scope is not found. Definitions only, so nothing of a workspace or a candidate is in it.
export async function GET(request: Request): Promise<Response> {
  await platformOperator('master_data.view');
  const scope = z.enum(FILE_SCOPES).safeParse(new URL(request.url).searchParams.get('scope') ?? 'all');
  if (!scope.success) return new Response(null, { status: 404 });
  const file = await exportCatalogue(scope.data);
  return new Response(JSON.stringify(file, null, 2), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="credalent-catalogue-v${file.version}-${file.scope}.json"`,
      'cache-control': 'no-store',
    },
  });
}
