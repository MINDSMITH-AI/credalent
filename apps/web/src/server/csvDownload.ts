import 'server-only';
/** A CSV file as a download. The byte order mark makes Excel read it as UTF-8, so a name in Arabic is not garbled. */
export const csvDownload = (csv: string, fileName: string): Response =>
  new Response(`﻿${csv}`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${fileName}"`,
      'cache-control': 'no-store',
    },
  });
