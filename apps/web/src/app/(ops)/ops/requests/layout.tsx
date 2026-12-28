import type { ReactNode } from 'react';
import { platformOperator } from '@/server/operator';

// AIV-P2-199 (ADR-029 point 6): the section's roles, checked here, above each page's loading state, so a role that may
// not open it gets a 403 and not a 200 with the refusal in its body. Each page still checks its own action.
export default async function RoleRequestsLayout({ children }: { children: ReactNode }) {
  await platformOperator('role_requests.answer');
  return children;
}
