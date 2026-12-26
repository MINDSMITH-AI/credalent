'use client';

import {
  Notifications,
  type NotificationsProps,
} from '@/features/candidate-notifications/components/Notifications.tsx';
import { useNotificationsController } from '@/features/candidate-notifications/hooks/useNotificationsController.ts';
import { useQuestionController } from '@/features/candidate-notifications/hooks/useQuestionController.ts';

// The client boundary: the controllers hold the list's tab and undo, and the question box.
export function NotificationsView(props: Omit<NotificationsProps, 'model' | 'question'>) {
  const model = useNotificationsController();
  const question = useQuestionController();
  return <Notifications {...props} model={model} question={question} />;
}
