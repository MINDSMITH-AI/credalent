'use client';

import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, PageHeader } from '@credalent/ui';
import Link from 'next/link';
import { NotificationRules } from '@/features/ops/components/NotificationRules.tsx';
import type { RuleRowView } from '@/features/ops/domain/messages.ts';
import { useRulesController } from '@/features/ops/hooks/useRulesController.ts';

export function RulesClient({ rules }: { rules: RuleRowView[] }) {
  const t = useTranslations('ops.messages');
  const actions = useRulesController();
  return (
    <>
      <PageHeader
        title={t('rules.title')}
        description={t('rules.description')}
        actions={
          <Link href="/ops/notifications" className={buttonClassName('secondary')}>
            {t('sentList')}
          </Link>
        }
      />
      <NotificationRules rules={rules} actions={actions} />
    </>
  );
}
