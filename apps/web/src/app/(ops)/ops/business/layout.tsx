import { operatorMay } from '@credalent/ops';
import type { ReactNode } from 'react';
import { BusinessFrame } from '@/features/ops-business/components/BusinessFrame.tsx';
import { tabsFor } from '@/features/ops-business/domain/shown.ts';
import { billingScreens, platformOperator } from '@/server/operator';

// The business section's roles (ADR-029 point 6), above each page's loading state; each page still checks its own.
export default async function BusinessLayout({ children }: { children: ReactNode }) {
  const { role } = await platformOperator('business.view');
  const tabs = tabsFor({ pilot: !billingScreens(), money: operatorMay(role, 'business.money') });
  return <BusinessFrame tabs={tabs}>{children}</BusinessFrame>;
}
