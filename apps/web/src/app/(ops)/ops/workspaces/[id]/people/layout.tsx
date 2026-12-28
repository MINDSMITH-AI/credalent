import type { ReactNode } from 'react';
import { platformOperator } from '@/server/operator';

// AIV-P2-204 (ADR-029 points 6 and 7): a company's people are for fewer roles than its workspace page (not Quality or
// View only), checked here, above the page's own loading state, so anyone else gets the forbidden page and no name or
// email. The HTTP status may still be 200: the workspace's loading state (../loading.tsx) is above this layout.
export default async function CompanyPeopleLayout({ children }: { children: ReactNode }) {
  await platformOperator('company.people_view');
  return children;
}
