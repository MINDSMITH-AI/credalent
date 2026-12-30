import type { ReactNode } from 'react';
import { billingConsole, platformOperator } from '@/server/operator';

// Plans and prices: for the roles that may change a subscription, and not found while the pilot runs (ADR-023). Above
// the tab's loading state, so the refusal is a real 403 or 404.
export default async function CompanySubscriptionLayout({ children }: { children: ReactNode }) {
  await platformOperator('subscription.change');
  await billingConsole('subscription.change');
  return children;
}
