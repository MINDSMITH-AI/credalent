import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import { StatusPage } from '@/features/status-page/components/StatusPage.tsx';
import { consoleOperatorMay } from '@/server/operator';

export { generateMetadata } from '../../../../forbidden.tsx';

// The setup page's 403 (AIV-P2-237), inside the console's shell: its layout has already let an operator in. A role that
// may look inside is refused only for want of a support grant in force, so it says that, not that the role may not.
export default async function SetupForbidden() {
  const [t, may] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    consoleOperatorMay('workspace.look_inside'),
  ]);
  return (
    <StatusPage inShell code="403" title={t(may ? 'ops.supportSetup.noGrant' : 'access.opsRole')}>
      <Link href={may ? '/ops/workspaces' : '/ops'} className={buttonClassName('primary')}>
        {t(may ? 'ops.supportSetup.toWorkspaces' : 'access.backToConsole')}
      </Link>
    </StatusPage>
  );
}
