import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, Empty, Tile } from '@credalent/ui';
import { Lock } from 'lucide-react';
import Link from 'next/link';
import { workspaceGate } from '@/features/shell/services/request.ts';

// What `forbidden()` renders for Plan and usage, with HTTP 403 (S-PlanUsageNoAccess): anyone but the workspace's owner
// (`workspace.plan`), or a workspace that takes no new work.
export default async function Forbidden() {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const gate = (await workspaceGate()) ?? {
    title: t('planUsage.forbidden.title'),
    body: t('planUsage.forbidden.body'),
  };
  return (
    <Empty
      level={1}
      tile={
        <Tile>
          <Lock aria-hidden="true" className="size-5" />
        </Tile>
      }
      title={gate.title}
      action={
        <Link href="/app" className={buttonClassName('secondary')}>
          {t('access.backToDesk')}
        </Link>
      }
    >
      {gate.body}
    </Empty>
  );
}
