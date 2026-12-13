'use client';

import { useTranslations } from '@credalent/i18n/react';
import { useAskAssistant } from '@/features/assistant';
import { MessageCandidates } from '@/features/message-candidates/components/MessageCandidates.tsx';
import type { MessagePage } from '@/features/message-candidates/domain/message.ts';
import { useMessageController } from '@/features/message-candidates/hooks/useMessageController.ts';

/** The page's one controller, with the personal fields as this language writes them ("[First name]"). */
export function MessageClient({ page }: { page: MessagePage }) {
  const t = useTranslations('messageCandidates.tokens');
  const view = useMessageController(page, { firstName: t('firstName'), job: t('job'), round: t('round') });
  const ask = useAskAssistant();
  return <MessageCandidates page={page} view={view.kinds.length > 0 ? view : null} onAsk={ask ?? undefined} />;
}
