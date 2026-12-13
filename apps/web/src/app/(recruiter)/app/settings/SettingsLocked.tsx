'use client';

import { SettingsLocked as View } from '@/features/shell/components/SettingsLocked.tsx';
import { useSettingsLockController } from '@/features/shell/hooks/useSettingsLockController.ts';

// The settings layout is a server component; the page's path (for the way back) is read in the browser.
export function SettingsLocked() {
  return <View {...useSettingsLockController()} />;
}
