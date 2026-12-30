'use client';

import { useTranslations } from '@credalent/i18n/react';
import { SuccessBanner } from '@credalent/ui';
import { useState } from 'react';
import { DeletedList } from '@/features/ops/components/DeletedList.tsx';
import { RestoreDeleted } from '@/features/ops/components/RestoreDeleted.tsx';
import { companyTabHref } from '@/features/ops/domain/workspaces.ts';
import { useRestoreSubscriptionController } from '@/features/ops/hooks/useRemovalControllers.ts';
import type { DeletedSubscriptionRow } from '@/server/operator';

const REFUSALS = [
  'workspace_not_found',
  'workspace_has_subscription',
  'not_deleted',
  'reason_required',
  'reason_has_contact',
] as const;

function Restore({ row, onDone }: { row: DeletedSubscriptionRow; onDone: () => void }) {
  const t = useTranslations('ops.billing.deleted');
  const view = useRestoreSubscriptionController(row.workspaceId, row.id, onDone);
  const code = view.failure && (REFUSALS.find((known) => known === view.failure) ?? 'other');
  return (
    <RestoreDeleted
      name={row.customer}
      body={t('restoreBody', { plan: row.planName })}
      failed={code ? t(`refusals.${code}`) : null}
      view={view}
    />
  );
}

export function DeletedSubscriptionsClient({ rows }: { rows: DeletedSubscriptionRow[] }) {
  const t = useTranslations('ops.billing.deleted');
  // Held here: the restored row, and its button with it, leaves the list.
  const [restored, setRestored] = useState(false);
  return (
    <>
      <SuccessBanner>{restored && t('done')}</SuccessBanner>
      <DeletedList
        caption={t('caption')}
        whatHeader={t('plan')}
        rows={rows.map(({ id, workspaceId, customer, planName, at, by, reason }) => ({
          id,
          name: customer,
          href: companyTabHref(workspaceId, 'subscription'),
          what: planName,
          at,
          by,
          reason,
        }))}
        renderRestore={(row) => {
          const found = rows.find((one) => one.id === row.id);
          return found && <Restore row={found} onDone={() => setRestored(true)} />;
        }}
      />
    </>
  );
}
