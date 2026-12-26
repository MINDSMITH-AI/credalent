import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { JoinPage } from '@/features/join/components/JoinPage.tsx';
import { FirstSteps } from '@/features/join/components/JoinSteps.tsx';
import { firstName, firstSteps, jobsStep } from '@/features/join/domain/join.ts';
import { mayOpen } from '@/features/shell/services/request.ts';
import { DESK } from '@/features/sign-in/domain/signIn.ts';
import { getJobs } from '@/server/jobs';
import { currentMembership, inActiveWorkspace } from '@/server/workspace';
import { joinPanel } from '../panel.ts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('join.welcome.titleNoName') };
}

// Step three of joining (AIV-P2-217, R-Join): the signed-in member in their active workspace, so the address carries
// nothing. No session is the 401 page (inActiveWorkspace); no workspace is the desk, which says how to get one.
export default async function WelcomePage() {
  const membership = await currentMembership();
  // The jobs this member can see: the jobs module narrows a hiring owner's and an interviewer's to their grants.
  const jobs = await inActiveWorkspace(async (ctx) => jobsStep(await getJobs().listJobsForDesk(ctx)));
  if (!membership || !jobs) redirect(DESK);
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const name = firstName(membership.name);
  const steps = firstSteps(await mayOpen('notifications'), jobs.value.href).map(({ id, href }) => ({
    href,
    ...{
      jobs: { title: t('join.welcome.jobs', { count: jobs.value.count }), hint: membership.workspaceName },
      score: { title: t('join.welcome.score'), hint: t('join.welcome.scoreHint') },
      notify: { title: t('join.welcome.notify'), hint: t('join.welcome.notifyHint') },
    }[id],
  }));
  return (
    <JoinPage
      wordmark={t('shell.wordmark')}
      step={3}
      stepLabel={t('join.step', { step: 3 })}
      title={name ? t('join.welcome.title', { name }) : t('join.welcome.titleNoName')}
      lead={t('join.welcome.lead', { count: steps.length })}
      panel={joinPanel(t, membership.role, membership.workspaceName)}
    >
      <FirstSteps steps={steps} />
    </JoinPage>
  );
}
