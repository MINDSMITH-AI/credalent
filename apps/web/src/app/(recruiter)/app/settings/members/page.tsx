import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { requireScreen } from '@/features/shell/services/request.ts';

// AIV-P1-108: Members and roles is a section of the one Settings page; the old address lands on it.
export default async function MembersRedirect() {
  await requireScreen('settings');
  redirect('/app/settings#members' as Route);
}
