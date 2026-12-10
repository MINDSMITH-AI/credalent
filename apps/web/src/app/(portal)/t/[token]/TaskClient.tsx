'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PortalFrame } from '@/features/evidence-portal/components/PortalPage.tsx';
import { TaskClosed, TaskPage } from '@/features/live-task/components/TaskPage.tsx';
import type { TaskPage as Page } from '@/features/live-task/domain/liveTask.ts';
import { useTaskPageController } from '@/features/live-task/hooks/useTaskPageController.ts';

export function TaskClient({ token, page }: { token: string; page: Page }) {
  const t = useTranslations('liveTaskPage');
  const model = useTaskPageController(token, page);
  // An ended task names no job either, as a closed link does when it is opened.
  return (
    <PortalFrame {...(!model.ended && { header: t('header', { jobTitle: page.jobTitle }) })}>
      {model.ended ? <TaskClosed reason={model.ended} /> : <TaskPage model={model} />}
    </PortalFrame>
  );
}
