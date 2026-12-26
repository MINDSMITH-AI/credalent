'use client';

import {
  NotificationsPage,
  type NotificationsPageProps,
} from '@/features/notifications/components/NotificationsPage.tsx';
import { useChoices } from '@/features/notifications/hooks/useChoices.ts';
import { useNotificationsPage } from '@/features/notifications/hooks/useNotificationsPage.ts';
import type { Choices } from '@credalent/notifications';

export function NotificationsClient({
  choices,
  ...props
}: Omit<NotificationsPageProps, 'actions' | 'choices'> & { choices: Choices }) {
  return <NotificationsPage {...props} actions={useNotificationsPage()} choices={useChoices(choices)} />;
}
