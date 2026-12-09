import type { Metadata } from 'next';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('access.linkTitle') };
}

// A client share link that does not work (AIV-P1-346): unknown, expired and revoked read the same, with HTTP 404 and no
// token or reason on the page. The layout above sets noindex and no-referrer.
export default async function NotFound() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return <StatusPage code="404" title={t('access.linkTitle')} body={t('access.clientLinkBody')} />;
}
