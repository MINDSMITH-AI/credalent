'use client';

import type { StatusChange as Change } from '@credalent/workspaces';
import { StatusChange } from '@/features/ops/components/StatusChange.tsx';
import { useStatusChangeController } from '@/features/ops/hooks/useStatusChangeController.ts';

/** One status change on one workspace: the detail page's suspend or reactivate, the approvals page's approve or reject. */
export function StatusChangeClient({
  workspace,
  change,
  asks = false,
}: {
  workspace: { id: string; name: string };
  change: Change;
  /** The operator's role needs a second person for this change (suspending): the dialog's button says it asks. */
  asks?: boolean;
}) {
  return <StatusChange {...useStatusChangeController(workspace, change, asks)} />;
}
