import type { ReactNode } from 'react';
import { platformOperator } from '@/server/operator';

// AIV-P2-201 (ADR-029 point 6): the team and its roles are for the roles that add and remove people, checked here,
// above each page's loading state, so anyone else gets a 403 and no name or email. Each page still checks its own action.
export default async function TeamLayout({ children }: { children: ReactNode }) {
  await platformOperator('team.manage');
  return children;
}
