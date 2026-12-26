import type { Metadata } from 'next';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';
import { isConsoleOperator } from '@/server/operator';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: { absolute: t('shell.titleTemplate').replace('%s', t('pageTitles.noAccess')) } };
}

// What `forbidden()` renders for the operations console (AIV-P1-495): said once, and no "ask your workspace admin",
// who cannot grant platform-operator access. Nothing of the console is in it (AIV-P1-346). No sign-out here: console
// code may not read the session (ADR-012); the desk it links to has one. An operator whose role may not open the page
// (AIV-P2-199) is told so and linked back to the console instead.
export default async function OpsForbidden() {
  const [t, operator] = await Promise.all([getTranslations(defaultLocale, defaultTimeZone), isConsoleOperator()]);
  return (
    <StatusPage code="403" title={t(operator ? 'access.opsRole' : 'access.opsOnly')}>
      <Link href={operator ? '/ops' : '/app'} className={buttonClassName('primary')}>
        {t(operator ? 'access.backToConsole' : 'access.backToDesk')}
      </Link>
    </StatusPage>
  );
}
