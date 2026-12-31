import type { ReactNode } from 'react';
import { platformOperator } from '@/server/operator';

// AIV-P2-199 (ADR-029 point 6): the section's roles, checked here, above the page's loading state, so a role that may
// not open it gets a 403 and not a 200 with the refusal in its body. The page still checks its own action.
export default async function AiLayout({ children }: { children: ReactNode }) {
  await platformOperator('quality.view');
  return children;
}
