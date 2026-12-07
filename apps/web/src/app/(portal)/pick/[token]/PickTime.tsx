'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PortalFrame } from '@/features/evidence-portal/components/PortalPage.tsx';
import { PickTimePage } from '@/features/pick-time/components/PickTimePage.tsx';
import type { PickView } from '@/features/pick-time/domain/pickTime.ts';
import { usePickTimeController } from '@/features/pick-time/hooks/usePickTimeController.ts';

export function PickTime({ token, page }: { token: string; page: PickView }) {
  const t = useTranslations('pickTime');
  const model = usePickTimeController(token, page);
  return (
    // A link found closed by the press names no job either, as when it is opened.
    <PortalFrame {...(model.result?.status !== 'gone' && { header: t('header', { jobTitle: page.jobTitle }) })}>
      <PickTimePage model={model} />
    </PortalFrame>
  );
}
