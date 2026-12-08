import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, UploadIcon } from '@credalent/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/features/shell/components/PageHeader.tsx';
import { navigation, canOpen } from '@/features/shell/domain/navigation.ts';
import { enabledFlags } from '@/server/flags';
import { requireScreen } from '@/features/shell/services/request.ts';
import { screenMetadata } from '../Placeholder.tsx';
import { InboxLead } from '@/features/inbox/components/Inbox.tsx';
import { InboxClient } from './InboxClient.tsx';
import { loadInbox } from '@/features/inbox/services/loadInbox.ts';

export const generateMetadata = screenMetadata('inbox');

// The Inbox, AIV-P1-021: admins and recruiters only (the screen's capability). Loading and error states: loading.tsx and
// error.tsx beside this page. The workspace comes from the request context, never the browser (ADR-005).
export default async function InboxPage() {
  await requireScreen('inbox');
  const data = await loadInbox({ needsLook: true });
  if (!data) notFound();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // AIV-P1-330: the pool button shows only once the pool screen's flag is on.
  const poolOpen = navigation.some((s) => s.id === 'pool' && canOpen(s, ['recruiter'], enabledFlags()));
  return (
    <>
      <PageHeader
        title={t('shell.nav.inbox')}
        description={<InboxLead lead={data.lead} people={data.rows.length} />}
        actions={
          <>
            {/* Importing is per job: Jobs, where the recruiter picks one. */}
            <Link href="/app/jobs" className={buttonClassName('primary')}>
              <UploadIcon />
              {t('inbox.import')}
            </Link>
            {poolOpen && (
              <Link href="/app/pool" className={buttonClassName('secondary')}>
                {t('inbox.pool')}
              </Link>
            )}
          </>
        }
      />
      <InboxClient data={data} />
    </>
  );
}
