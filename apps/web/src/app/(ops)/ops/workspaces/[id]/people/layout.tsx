import type { ReactNode } from 'react';
import { platformOperator } from '@/server/operator';

// AIV-P2-204 (ADR-029 points 6 and 7): a company's people are for fewer roles than its workspace page (not Quality or
// View only), checked here, above the loading state, so anyone else gets a 403 and no name or email.
export default async function CompanyPeopleLayout({ children }: { children: ReactNode }) {
  await platformOperator('company.people_view');
  return children;
}
