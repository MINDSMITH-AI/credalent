import type { Metadata } from 'next';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { SignInLink } from '@/features/status-page/components/SignInLink.tsx';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('access.unauthorizedTitle') };
}

// What `unauthorized()` renders, with HTTP 401: a page or action that needs a session and has none (AIV-P1-346).
export default async function Unauthorized() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <StatusPage code="401" title={t('access.unauthorizedTitle')} body={t('access.unauthorizedBody')}>
      <SignInLink label={t('access.signIn')} />
    </StatusPage>
  );
}
