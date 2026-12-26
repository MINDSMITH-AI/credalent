'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, PageHeader, SuccessBanner } from '@credalent/ui';
import { FileText, Plus } from 'lucide-react';
import { AssignDialog, NewRequestDialog, SavedAnswersDialog } from '@/features/ops/components/SupportDialogs.tsx';
import { SupportList } from '@/features/ops/components/SupportList.tsx';
import type { SavedAnswer, SupportQueue } from '@/features/ops/domain/support.ts';
import { useAssignController } from '@/features/ops/hooks/useAssignController.ts';
import { useNewRequestController } from '@/features/ops/hooks/useNewRequestController.ts';
import { useSavedAnswersController } from '@/features/ops/hooks/useSavedAnswersController.ts';
import { useSupportListController } from '@/features/ops/hooks/useSupportListController.ts';

/** The one list of requests with its dialogs (AIV-P2-187). */
export function SupportClient({ queue, answers }: { queue: SupportQueue; answers: SavedAnswer[] }) {
  const t = useTranslations('ops.support');
  const list = useSupportListController();
  const assign = useAssignController();
  const saved = useSavedAnswersController();
  const create = useNewRequestController();
  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description', { count: queue.counts.all })}
        actions={
          <>
            <Button variant="secondary" onClick={() => saved.onOpenChange(true)}>
              <FileText aria-hidden="true" className="size-4" />
              {t('answers.title')}
            </Button>
            <Button variant="primary" onClick={() => create.onOpenChange(true)}>
              <Plus aria-hidden="true" className="size-4" />
              {t('new.title')}
            </Button>
          </>
        }
      />
      <SuccessBanner>{create.saved && t('new.done')}</SuccessBanner>
      <SupportList queue={queue} {...list} onAssign={assign.onOpen} />
      <AssignDialog view={assign} team={queue.team} me={queue.me} />
      <SavedAnswersDialog view={saved} answers={answers} />
      <NewRequestDialog view={create} />
    </>
  );
}
