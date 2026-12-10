import type { Metadata } from 'next';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  // A not-found page's title does not take the root template, so it is branded here.
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: { absolute: t('shell.titleTemplate').replace('%s', t('liveTaskPage.pageTitle')) } };
}

// A live task link that is not open (AIV-P2-055): unknown, past its close, closed by the interviewer or answered all
// read the same, with HTTP 404 and no token, job, task or reason on the page. The portal layout sets noindex and
// no-referrer.
export default async function TaskNotFound() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return <StatusPage code="404" title={t('liveTaskPage.pageTitle')} body={t('liveTaskPage.gone')} />;
}
