import type { ReactNode } from 'react';
import { platformOperator } from '@/server/operator';

// The section's roles (ADR-029 point 6), checked above each page's loading state; each page checks again.
export default async function NotificationsLayout({ children }: { children: ReactNode }) {
  await platformOperator('news.write');
  return children;
}
