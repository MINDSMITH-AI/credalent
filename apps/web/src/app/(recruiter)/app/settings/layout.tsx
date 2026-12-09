import type { ReactNode } from 'react';
import { requireAdminSecondFactor } from '@/server/workspace';

// AIV-P1-396: an admin opens settings only with a second factor in the session; the admin-only actions themselves are
// refused without one in the workspace context (authorize), so this is the way in, not the control.
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  await requireAdminSecondFactor();
  return children;
}
