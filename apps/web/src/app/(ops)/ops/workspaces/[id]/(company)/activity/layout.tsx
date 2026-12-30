import type { ReactNode } from 'react';
import { platformOperator } from '@/server/operator';

// This tab is for the roles that read the audit log (ADR-029 point 6), checked above its loading state, so anyone else gets a
// real 403 and nothing of the company's. The page checks again.
export default async function CompanyActivityLayout({ children }: { children: ReactNode }) {
  await platformOperator('audit.read');
  return children;
}
