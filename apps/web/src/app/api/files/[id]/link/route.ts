import { forbidden } from 'next/navigation';
import { fileIdSchema } from '@/features/files/domain/files';
import { getFiles } from '@/server/files';
import { hasSession, unauthorizedJson } from '@/server/unauthorizedJson';
import { inActiveWorkspace } from '@/server/workspace';

// Opens a candidate's uploaded evidence file from a source chip (AIV-P1-045): the signed-in member's active workspace,
// `file.download` (admins and recruiters; a hiring owner or interviewer gets the 403 page, AGENTS.md 1.9), a `clean`
// file only, and every link issued is audited by the files module. The answer is a redirect to a link that reads that
// one blob for 5 minutes (a CV saves as cv.pdf or cv.docx, AIV-P1-707). The path holds the opaque file id only; nothing about the file is logged.
// A script (fetch) reads a JSON 403; a page navigation keeps the 403 page (AIV-P1-707).
const wantsJson = (request: Request) =>
  request.headers.get('accept')?.includes('application/json') ||
  (request.headers.has('sec-fetch-mode') && request.headers.get('sec-fetch-mode') !== 'navigate');

export async function GET(request: Request, { params }: RouteContext<'/api/files/[id]/link'>): Promise<Response> {
  if (!(await hasSession())) return unauthorizedJson();
  const id = fileIdSchema.safeParse((await params).id);
  const files = getFiles()?.files;
  if (!id.success || !files) return new Response(null, { status: 404 });
  const result = await inActiveWorkspace((ctx) => files.issueReadLink(ctx, id.data));
  if (!result) return wantsJson(request) ? Response.json({ error: 'forbidden' }, { status: 403 }) : forbidden();
  // Another workspace's file, a missing one and one not clean all read the same: not found.
  if (!result.value) return new Response(null, { status: 404 });
  return new Response(null, {
    status: 302,
    headers: {
      location: result.value.url,
      // The signed link is never kept by the browser or a proxy, nor sent on as a referrer.
      'cache-control': 'private, no-store',
      'referrer-policy': 'no-referrer',
    },
  });
}
