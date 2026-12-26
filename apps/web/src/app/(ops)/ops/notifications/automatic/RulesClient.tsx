'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PageHeader } from '@credalent/ui';
import { MessageTabs } from '@/features/ops/components/MessageTabs.tsx';
import { NotificationRules } from '@/features/ops/components/NotificationRules.tsx';
import type { RuleRowView } from '@/features/ops/domain/messages.ts';
import { useRulesController } from '@/features/ops/hooks/useRulesController.ts';

export function RulesClient({ rules, mayChange }: { rules: RuleRowView[]; mayChange: boolean }) {
  const t = useTranslations('ops.messages');
  const actions = useRulesController();
  return (
    <>
      <PageHeader title={t('title')} description={t('rules.description')} />
      <MessageTabs current="automatic" />
      <NotificationRules rules={rules} mayChange={mayChange} actions={actions} />
    </>
  );
}
