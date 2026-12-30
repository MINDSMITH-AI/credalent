'use client';

import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, FormFooter } from '@credalent/ui';
import { Plus } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { MessagesList } from '@/features/ops/components/MessagesList.tsx';
import type { MessagesView } from '@/features/ops/domain/messages.ts';
import { useMessagesController } from '@/features/ops/hooks/useMessagesController.ts';

/** The messages list and "Write a message" for one company (AIV-P2-245). */
export function CompanyMessagesClient({
  view,
  workspaceId,
  base,
}: {
  view: MessagesView;
  workspaceId: string;
  base: string;
}) {
  const t = useTranslations('ops.messages');
  const actions = useMessagesController(base);
  return (
    <>
      <MessagesList view={view} actions={actions} company={base} />
      <FormFooter
        main={
          <Link
            href={`/ops/notifications/new?workspace=${workspaceId}` as Route}
            className={buttonClassName('primary')}
          >
            <Plus aria-hidden="true" className="size-4" />
            {t('write')}
          </Link>
        }
      />
    </>
  );
}
