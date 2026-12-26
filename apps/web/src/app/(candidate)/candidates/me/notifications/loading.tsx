'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Empty } from '@credalent/ui';

export default function Loading() {
  const t = useTranslations('candidate.notifications');
  return <Empty loading title={t('title')} />;
}
