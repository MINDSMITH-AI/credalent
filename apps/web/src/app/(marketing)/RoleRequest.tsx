'use client';

import { RoleRequestDialog, type RoleRequestLabels } from '@/features/marketing-home/components/RoleRequestDialog.tsx';
import { useRoleRequestController } from '@/features/marketing-home/hooks/useRoleRequestController.ts';

/** "Tell us the role you need" (AIV-P5-014): the dialog and its controller. */
export function RoleRequest({ labels }: { labels: RoleRequestLabels }) {
  return <RoleRequestDialog labels={labels} {...useRoleRequestController()} />;
}
