import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import { ParkedEvents } from '@/features/ops/components/ParkedEvents.tsx';
import { requeueEvent } from '@/features/ops/services/requeueEvent.ts';
import { parkedEvents, platformOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('events.requeue');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.events.title') };
}

// Events the relay parked (AIV-P1-425, #1160), each with "Send again".
export default async function ParkedEventsPage() {
  await platformOperator('events.requeue');
  const [t, rows] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), parkedEvents()]);
  return (
    <>
      <PageHeader title={t('ops.events.title')} />
      <ParkedEvents rows={rows} action={requeueEvent} />
    </>
  );
}
