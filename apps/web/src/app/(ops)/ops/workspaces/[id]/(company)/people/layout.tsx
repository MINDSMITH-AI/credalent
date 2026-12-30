import type { ReactNode } from 'react';
import { platformOperator } from '@/server/operator';

// AIV-P2-204 (ADR-029 points 6 and 7): a company's people are for fewer roles than its workspace page (not Quality or
// View only), checked here, above the page's own loading state, so anyone else gets the forbidden page and no name or
// email. No loading state is above this layout (AIV-P2-245), so the status is a real 403.
export default async function CompanyPeopleLayout({ children }: { children: ReactNode }) {
  await platformOperator('company.people_view');
  return children;
}
