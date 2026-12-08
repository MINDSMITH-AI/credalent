import { log } from '@credalent/observability';
import { forbidden } from 'next/navigation';
import { z } from 'zod';
import { exportRanking } from '@/features/ranking/services/exportRanking.ts';
import { refusedToNoAccess } from '@/server/noAccess';
import { inActiveWorkspace } from '@/server/workspace';

const exportFor = async (id: string) => {
  try {
    return (await inActiveWorkspace((ctx) => exportRanking(ctx, id, new Date()))) ?? forbidden();
  } catch (error) {
    refusedToNoAccess(error);
    throw error;
  }
};

// "Export CSV" on the ranking (AIV-P1-209): the signed-in member's active workspace, `ranking.export` on the job (admins
// and recruiters). A refused member is sent to the 403 page, since a route handler's own 403 has no page; another
// workspace's job and a malformed id are not found.
export async function GET(
  _request: Request,
  { params }: RouteContext<'/app/jobs/[jobId]/ranking/export'>,
): Promise<Response> {
  const id = z.uuid().safeParse((await params).jobId);
  const exported = id.success ? (await exportFor(id.data)).value : null;
  if (!exported) return new Response(null, { status: 404 });
  const { jobId, csv, rows, fileName } = exported;
  log.info({ area: 'ranking', jobId, 'credalent.ranking.exported': rows }, 'ranking exported');
  // The byte order mark makes Excel read the file as UTF-8, so a name in Arabic is not garbled.
  return new Response(`﻿${csv}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${fileName}"`,
      'cache-control': 'no-store',
    },
  });
}
