import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName, PageHeader, UploadIcon } from '@credalent/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { mayOpen, requireScreen } from '@/features/shell/services/request.ts';
import { screenMetadata } from '../Placeholder.tsx';
import { InboxClient } from './InboxClient.tsx';
import { notYetAssessed } from '@/features/inbox/domain/firstPass.ts';
import { loadInbox } from '@/features/inbox/services/loadInbox.ts';
import { loadFollowUpPolicy } from '@/features/evidence-requests/services/loadFollowUpPolicy.ts';
import { outboundOn } from '@/server/notifications';

export const generateMetadata = screenMetadata('inbox');

// The Inbox, AIV-P1-021: admins and recruiters only (the screen's capability). Loading and error states: loading.tsx and
// error.tsx beside this page. The workspace comes from the request context, never the browser (ADR-005).
export default async function InboxPage() {
  await requireScreen('inbox');
  const data = await loadInbox({ needsLook: true });
  if (!data) notFound();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // AIV-P1-330: the pool button shows only once the pool screen's flag is on.
  const poolOpen = await mayOpen('pool');
  // AIV-P1-333: while anyone waits for a first pass, "Run first pass on N" is the one primary action.
  const firstPassWaits = notYetAssessed(data.rows).length > 0;
  return (
    <>
      <PageHeader
        title={t('shell.nav.inbox')}
        actions={
          <>
            {/* Importing is per job: Jobs, where the recruiter picks one. */}
            <Link href="/app/jobs" className={buttonClassName(firstPassWaits ? 'secondary' : 'primary')}>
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
      <InboxClient data={data} canSendEvidence={outboundOn()} followUpPolicy={await loadFollowUpPolicy()} />
    </>
  );
}
