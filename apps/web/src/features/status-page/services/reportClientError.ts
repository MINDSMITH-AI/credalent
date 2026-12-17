import type { ClientErrorReport } from '../domain/clientErrorReport.ts';

/** Fire and forget: reporting a crash must never raise a second one. */
export function reportClientError(report: ClientErrorReport): void {
  void fetch('/api/client-error', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(report),
    keepalive: true,
  }).catch(() => undefined);
}
