import { log } from '@credalent/observability';
import { forbidden } from 'next/navigation';
import { z } from 'zod';
import { exportAuditTrail } from '@/features/audit-trail/services/exportAuditTrail.ts';
import { refusedToNoAccess } from '@/server/noAccess';
import { inActiveWorkspace } from '@/server/workspace';

const exportFor = async (id: string) => {
  try {
    return (await inActiveWorkspace((ctx) => exportAuditTrail(ctx, id, new Date()))) ?? forbidden();
  } catch (error) {
    refusedToNoAccess(error);
    throw error;
  }
};

// "Export audit trail (CSV)" in the job header (AIV-P2-133): the signed-in member's active workspace, `audit.export` on
// the job (admins and recruiters). A refused member is sent to the 403 page, since a route handler's own 403 has no
// page; another workspace's job and a malformed id are not found.
export async function GET(
  _request: Request,
  { params }: RouteContext<'/app/jobs/[jobId]/audit/export'>,
): Promise<Response> {
  const id = z.uuid().safeParse((await params).jobId);
  const exported = id.success ? (await exportFor(id.data)).value : null;
  if (!exported) return new Response(null, { status: 404 });
  const { jobId, csv, rows, fileName } = exported;
  log.info({ area: 'audit', jobId, 'credalent.audit.exported': rows }, 'audit trail exported');
  // The byte order mark makes Excel read the file as UTF-8, so a name in Arabic is not garbled.
  return new Response(`﻿${csv}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${fileName}"`,
      'cache-control': 'no-store',
    },
  });
}
