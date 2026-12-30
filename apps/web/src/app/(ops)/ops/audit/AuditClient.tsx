'use client';

import { AuditLog } from '@/features/ops/components/AuditLog.tsx';
import { auditQuery, type AuditLogView } from '@/features/ops/domain/audit.ts';
import { useAuditDatesController } from '@/features/ops/hooks/useAuditDatesController.ts';

export function AuditClient({ filters, table }: AuditLogView) {
  const dates = useAuditDatesController(auditQuery(filters?.params ?? {}), filters?.invalid);
  return <AuditLog {...(filters && { filters })} table={table} dates={dates} />;
}
