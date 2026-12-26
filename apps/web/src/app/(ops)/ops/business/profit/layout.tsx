import type { ReactNode } from 'react';
import { notInPilot, platformOperator } from '@/server/operator';

// Checked above the loading state, so a refusal is a real 403 or 404 and not a 200 with one in its body (AIV-P2-199).
export default async function BusinessPageLayout({ children }: { children: ReactNode }) {
  await platformOperator('business.money');
  notInPilot();
  return children;
}
