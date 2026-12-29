import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';
import { consoleOperatorMay } from '@/server/operator';
import OpsForbidden from '../../../../forbidden.tsx';

export { generateMetadata } from '../../../../forbidden.tsx';

// The setup page's 403 (AIV-P2-237). A role that may look inside is refused only for want of a support grant in force,
// so it says that; anyone else gets the console's own 403.
export default async function SetupForbidden() {
  if (!(await consoleOperatorMay('workspace.look_inside'))) return <OpsForbidden />;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <StatusPage code="403" title={t('ops.supportSetup.noGrant')}>
      <Link href="/ops/workspaces" className={buttonClassName('primary')}>
        {t('ops.supportSetup.toWorkspaces')}
      </Link>
    </StatusPage>
  );
}
