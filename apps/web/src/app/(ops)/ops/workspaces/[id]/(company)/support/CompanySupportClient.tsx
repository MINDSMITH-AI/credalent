'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, FormFooter, SuccessBanner } from '@credalent/ui';
import { Plus } from 'lucide-react';
import { AssignDialog, NewRequestDialog } from '@/features/ops/components/SupportDialogs.tsx';
import { SupportList } from '@/features/ops/components/SupportList.tsx';
import type { SupportQueue } from '@/features/ops/domain/support.ts';
import { useAssignController } from '@/features/ops/hooks/useAssignController.ts';
import { useNewRequestController } from '@/features/ops/hooks/useNewRequestController.ts';
import { useSupportListController } from '@/features/ops/hooks/useSupportListController.ts';

/** The support list and "New request" for one company (AIV-P2-245). */
export function CompanySupportClient({
  queue,
  workspaceId,
  base,
}: {
  queue: SupportQueue;
  workspaceId: string;
  base: string;
}) {
  const t = useTranslations('ops.support');
  const list = useSupportListController(base);
  const assign = useAssignController();
  const create = useNewRequestController(workspaceId);
  return (
    <>
      <SuccessBanner>{create.saved && t('new.done')}</SuccessBanner>
      <SupportList queue={queue} {...list} onAssign={assign.onOpen} company={base} />
      <FormFooter
        main={
          <Button variant="primary" onClick={() => create.onOpenChange(true)}>
            <Plus aria-hidden="true" className="size-4" />
            {t('new.title')}
          </Button>
        }
      />
      <AssignDialog view={assign} team={queue.team} me={queue.me} />
      <NewRequestDialog view={create} />
    </>
  );
}
