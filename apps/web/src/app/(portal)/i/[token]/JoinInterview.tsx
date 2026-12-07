'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PortalFrame } from '@/features/evidence-portal/components/PortalPage.tsx';
import { ConsentSection } from '@/features/interview-join/components/ConsentSection.tsx';
import { JoinClosed, JoinPage } from '@/features/interview-join/components/JoinPage.tsx';
import type { JoinView } from '@/features/interview-join/domain/joinInterview.ts';
import { useConsentController } from '@/features/interview-join/hooks/useConsentController.ts';
import { useJoinController } from '@/features/interview-join/hooks/useJoinController.ts';

export function JoinInterview({ token, page }: { token: string; page: JoinView }) {
  const t = useTranslations('interviewJoin');
  const model = useJoinController(token, page);
  const consent = useConsentController(token, page);
  // A link found closed by the tick or by an answer names no job either, as when it is opened.
  const gone = model.result?.status === 'gone' || consent.result?.status === 'gone';
  return (
    <PortalFrame {...(!gone && { header: t('header', { jobTitle: page.jobTitle }) })}>
      {gone ? <JoinClosed reason="gone" /> : <JoinPage model={model} consent={<ConsentSection model={consent} />} />}
    </PortalFrame>
  );
}
