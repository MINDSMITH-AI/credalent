'use client';

import {
  NotificationsPage,
  type NotificationsPageProps,
} from '@/features/notifications/components/NotificationsPage.tsx';
import { useNotificationsPage } from '@/features/notifications/hooks/useNotificationsPage.ts';

export function NotificationsClient(props: Omit<NotificationsPageProps, 'actions'>) {
  return <NotificationsPage {...props} actions={useNotificationsPage()} />;
}
