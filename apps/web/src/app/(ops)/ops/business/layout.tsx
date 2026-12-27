import type { ReactNode } from 'react';
import { platformOperator } from '@/server/operator';

// The business section's roles (ADR-029 point 6), above each page's loading state; each page still checks its own.
export default async function BusinessLayout({ children }: { children: ReactNode }) {
  await platformOperator('business.view');
  return children;
}
