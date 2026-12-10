import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import type { EmailListView } from '../domain/message.ts';
import * as actions from '../services/cancelEmail.ts';

/**
 * Cancels one scheduled email, then reloads the profile so its row shows "Not sent". The outcome is announced, and focus
 * moves to the "Emails" heading, since the button it was on goes away.
 */
export function useEmailListController(services = actions): EmailListView {
  const router = useRouter();
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<EmailListView['outcome']>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  return {
    cancelling,
    outcome,
    heading,
    async onCancel(messageId: string) {
      setCancelling(messageId);
      setOutcome(null);
      const result = await services.cancelEmail({ messageId }).catch(() => 'failed' as const);
      setCancelling(null);
      setOutcome(result);
      heading.current?.focus();
      router.refresh();
    },
  };
}
