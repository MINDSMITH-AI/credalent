'use client';

import type { StatusChange as Change } from '@credalent/workspaces';
import { PageHeader, type PageHeaderProps } from '@credalent/ui';
import type { ReactNode } from 'react';
import { StatusChange } from '@/features/ops/components/StatusChange.tsx';
import { useStatusChangeController } from '@/features/ops/hooks/useStatusChangeController.ts';

/** One status change on one workspace: the detail page's suspend or reactivate, the approvals page's approve or reject. */
export function StatusChangeClient({
  workspace,
  change,
  asks = false,
  waiting = false,
  header,
}: {
  workspace: { id: string; name: string };
  change: Change;
  /** The operator's role needs a second person for this change (suspending): the dialog's button says it asks. */
  asks?: boolean;
  /** This change already waits for a second person: it says so and is not offered again. */
  waiting?: boolean;
  /** A page header to render with the control as its action; the notice then sits under the header. */
  header?: Omit<PageHeaderProps, 'actions'>;
}) {
  const view = useStatusChangeController(workspace, change, asks);
  return (
    <StatusChange
      {...view}
      waiting={waiting}
      {...(header && { renderControl: (control: ReactNode) => <PageHeader {...header} actions={control} /> })}
    />
  );
}
