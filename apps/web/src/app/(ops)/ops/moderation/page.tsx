import { defaultLocale, defaultTimeZone, formatDate, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import { moderationAppeals, moderationEmailsOn, moderationQueue, platformOperator } from '@/server/operator';
import { ModerationClient } from './ModerationClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  await platformOperator('listings.moderate');
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('ops.moderation.title') };
}

// Flagged public listings (AIV-P5-026, #530) and their owners' appeals (AIV-P5-062) wait here for a person's decision. Loading and error: loading.tsx and
// error.tsx beside this page.
export default async function ModerationPage() {
  await platformOperator('listings.moderate');
  const [t, queue, appeals, emailOn] = await Promise.all([
    getTranslations(defaultLocale, defaultTimeZone),
    moderationQueue(),
    moderationAppeals(),
    moderationEmailsOn(),
  ]);
  return (
    <>
      <PageHeader title={t('ops.moderation.title')} />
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
        // Nor who appealed or who decided first: only whether this operator must leave it to another.
        appeals={appeals.map((a) => ({
          workspaceId: a.workspaceId,
          workspaceName: a.workspaceName,
          jobId: a.jobId,
          title: a.title,
          flags: a.flags,
          decisionId: a.decisionId,
          decision: a.decision,
          reason: a.reason,
          explanation: a.explanation,
          decidedOn: formatDate(a.decidedAt, defaultLocale, defaultTimeZone),
          appealedOn: formatDate(a.appealedAt, defaultLocale, defaultTimeZone),
          leaveToAnother: a.leaveToAnother,
        }))}
      />
    </>
  );
}
