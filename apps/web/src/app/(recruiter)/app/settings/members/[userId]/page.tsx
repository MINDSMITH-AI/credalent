import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { loadPerson } from '@/features/members/services/loadPerson.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { inActiveWorkspace, settingsLocked } from '@/server/workspace';
import { TeamPersonClient } from './TeamPersonClient.tsx';

// The tab title names the page, never the person: a title travels to history and telemetry.
export const generateMetadata = async (): Promise<Metadata> => ({
  title: (await getTranslations(defaultLocale, defaultTimeZone))('members.person.title'),
});

// One person in your team (AIV-P2-212, R-TeamPerson.dc.html). The address carries an opaque id only; anything that is
// not a person on this workspace's team is a 404. The loader authorises `member.invite`, as the layout above does.
export default async function TeamPersonPage({ params }: PageProps<'/app/settings/members/[userId]'>) {
  await requireScreen('team');
  const id = z.uuid().safeParse((await params).userId);
  if (!id.success) notFound();
  // The layout says why (AIV-P1-480); without a second factor nothing is read.
  if (await settingsLocked()) return null;
  const loaded = await inActiveWorkspace((ctx) => loadPerson(ctx, id.data));
  if (!loaded?.value) notFound();
  return <TeamPersonClient person={loaded.value} />;
}
