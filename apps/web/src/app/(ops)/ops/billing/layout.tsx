import type { ReactNode } from 'react';
import { billingConsole, platformOperator } from '@/server/operator';

// The billing screens (AIV-P5-039 onward): operators only, and not found while the pilot runs. Here, above each page's
// loading state, so the answer is a 404 and not a 200 with a not-found body.
export default async function BillingLayout({ children }: { children: ReactNode }) {
  await platformOperator('plans.manage');
  await billingConsole('plans.manage');
  return children;
}
