'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PageHeader } from '@credalent/ui';
import { ComposeMessage } from '@/features/ops/components/ComposeMessage.tsx';
import type { ComposeFacts, ComposeForm } from '@/features/ops/domain/messages.ts';
import { useComposeController } from '@/features/ops/hooks/useComposeController.ts';

type Props = { facts: ComposeFacts; initial: ComposeForm; editing: string | null };

export function ComposeClient({ facts, initial, editing }: Props) {
  const t = useTranslations('ops.messages.compose');
  const view = useComposeController(facts, initial, editing);
  return (
    <>
      <PageHeader title={editing ? t('editTitle') : t('title')} description={t('description')} />
      <ComposeMessage facts={facts} view={view} />
    </>
  );
}
