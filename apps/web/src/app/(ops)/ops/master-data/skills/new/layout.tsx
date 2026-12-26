import type { ReactNode } from 'react';
import { platformOperator } from '@/server/operator';

// AIV-P2-199 (ADR-029 point 6): editing master data is for fewer roles than reading it. Checked here, above the
// loading state, so a role that may only read gets a 403 and not a 200 with the refusal in its body.
export default async function MasterDataEditLayout({ children }: { children: ReactNode }) {
  await platformOperator('master_data.edit');
  return children;
}
