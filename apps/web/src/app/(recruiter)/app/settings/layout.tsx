import type { ReactNode } from 'react';
import { settingsLocked } from '@/server/workspace';
import { SettingsLocked } from './SettingsLocked.tsx';

// AIV-P1-396: an admin opens settings only with a second factor in the session; the admin-only actions themselves are
// refused without one in the workspace context (authorize), so this is the way in, not the control. AIV-P1-480: without
// one the page says so in the app, and its sidebar link shows the lock, instead of a redirect to the sign-in page.
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  return (await settingsLocked()) ? <SettingsLocked /> : children;
}
