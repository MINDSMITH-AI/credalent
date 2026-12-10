import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PortalFrame } from '@/features/evidence-portal/components/PortalPage.tsx';
import { TaskClosed } from '@/features/live-task/components/TaskPage.tsx';
import { loadTask } from '@/features/live-task/services/loadTask.ts';
import { TaskClient } from './TaskClient.tsx';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('liveTaskPage.pageTitle') };
}

// Public (AIV-P2-055): the live task link the interviewer pastes into the call's chat. The token in the path is the only
// credential; the candidate does not sign in. Opening it writes nothing; a link that is not open (unknown, past its
// close, closed, answered) is one 404 page, the same for all (./not-found.tsx). Never cached: the page reads the request.
export default async function LiveTaskRoute({ params }: PageProps<'/t/[token]'>) {
  const { token } = await params;
  const loaded = await loadTask(token);
  if (loaded.status === 'gone') notFound();
  return loaded.status === 'open' ? (
    <TaskClient token={token} page={loaded.page} />
  ) : (
    <PortalFrame>
      <TaskClosed reason="limited" />
    </PortalFrame>
  );
}
