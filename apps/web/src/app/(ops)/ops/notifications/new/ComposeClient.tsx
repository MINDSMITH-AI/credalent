'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Breadcrumb, PageHeader } from '@credalent/ui';
import Link from 'next/link';
import { ComposeMessage } from '@/features/ops/components/ComposeMessage.tsx';
import type { ComposeFacts, ComposeForm } from '@/features/ops/domain/messages.ts';
import { useComposeController } from '@/features/ops/hooks/useComposeController.ts';

type Props = { facts: ComposeFacts; initial: ComposeForm; editing: string | null };

export function ComposeClient({ facts, initial, editing }: Props) {
  const t = useTranslations('ops.messages.compose');
  const tm = useTranslations('ops.messages');
  const tb = useTranslations('breadcrumb');
  const view = useComposeController(facts, initial, editing);
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={tb('label')}
            items={[
              <Link key="1" href="/ops/notifications">
                {tm('title')}
              </Link>,
              editing ? t('editTitle') : t('title'),
            ]}
          />
        }
        title={editing ? t('editTitle') : t('title')}
      />
      <ComposeMessage facts={facts} view={view} />
    </>
  );
}
