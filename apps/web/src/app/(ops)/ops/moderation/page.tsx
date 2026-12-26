import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import { moderationEmailsOn, moderationQueue, platformOperator } from '@/server/operator';
import { ModerationClient } from './ModerationClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('listings.moderate');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.moderation.title') };
}

// Flagged public listings wait here for a person's decision (AIV-P5-026, #530). Loading and error: loading.tsx and
// error.tsx beside this page.
export default async function ModerationPage() {
  await platformOperator('listings.moderate');
  const [t, queue, emailOn] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    moderationQueue(),
    moderationEmailsOn(),
  ]);
  return (
    <>
      <PageHeader title={t('ops.moderation.title')} description={t('ops.moderation.description')} />
      <ModerationClient
        emailOn={emailOn}
        // Only what the page shows: never the owner's id.
        items={queue.map(({ workspaceId, workspaceName, jobId, title, flags }) => ({
          workspaceId,
          workspaceName,
          jobId,
          title,
          flags,
        }))}
      />
    </>
  );
}
