'use client';

import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, PageHeader } from '@credalent/ui';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { MessagesList } from '@/features/ops/components/MessagesList.tsx';
import type { MessagesView } from '@/features/ops/domain/messages.ts';
import { useMessagesController } from '@/features/ops/hooks/useMessagesController.ts';

export function MessagesClient({ view }: { view: MessagesView }) {
  const t = useTranslations('ops.messages');
  const actions = useMessagesController();
  return (
    <>
      <PageHeader
        title={t('title')}
        description={t('description')}
        actions={
          <>
            <Link href="/ops/notifications/automatic" className={buttonClassName('secondary')}>
              {t('automatic')}
            </Link>
            <Link href="/ops/notifications/new" className={buttonClassName('primary')}>
              <Plus aria-hidden="true" className="size-4" />
              {t('write')}
            </Link>
          </>
        }
      />
      <MessagesList view={view} actions={actions} />
    </>
  );
}
