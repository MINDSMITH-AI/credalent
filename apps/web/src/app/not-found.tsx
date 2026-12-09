import type { Metadata } from 'next';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';
import { getSessionUserId } from '@/server/auth';

export async function generateMetadata(): Promise<Metadata> {
  // The root layout's template does not apply to its own segment, so this page brands its title itself.
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: { absolute: t('shell.titleTemplate').replace('%s', t('pageTitles.notFound')) } };
}

// Any address no route owns, and any notFound() with no closer not-found page: no id or path echoed. A signed-in
// recruiter goes back to the desk, a signed-out visitor to sign in; the candidate site, the portal, the client link and
// the console have their own not-found pages.
export default async function NotFound() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const signedIn = !!(await getSessionUserId().catch(() => null));
  return (
    <StatusPage code="404" title={t('access.notFoundTitle')} body={t('access.notFound')}>
      <Link href={signedIn ? '/app' : '/sign-in'} className={buttonClassName('primary')}>
        {signedIn ? t('access.goToDesk') : t('access.signIn')}
      </Link>
    </StatusPage>
  );
}
