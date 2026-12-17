import { forbidden, notFound } from 'next/navigation';
import { cache } from 'react';
import { loadMessage } from '@/features/message-candidates/services/loadMessage.ts';
import { noAccessMetadata, orNoAccess } from '@/features/status-page/components/InAppNotFound.tsx';
import { jobPageMetadata } from '../metadata.ts';
import { MessageClient } from './MessageClient.tsx';

// "Message candidates · {job}", never the people: the title reaches the browser's history (AGENTS.md 1.2).
const messageOnce = cache((jobId: string, pack?: string | string[], selected?: string | string[]) =>
  loadMessage(jobId, { pack, selected }),
);
// A 404 or a refusal is decided here too, from the page's cached read, as in jobPageMetadata.
export const generateMetadata = (props: PageProps<'/app/jobs/[jobId]/message'>) =>
  orNoAccess(async () => {
    const [{ jobId }, { pack, selected }] = await Promise.all([props.params, props.searchParams]);
    const page = await messageOnce(jobId, pack, selected);
    if (page === 'notFound') notFound();
    return page === 'forbidden' ? noAccessMetadata() : jobPageMetadata('message')(props);
  });

// Message candidates (AIV-P2-073, AIV-P2-074), at /app/jobs/[jobId]/message?pack=[packId] from a decided pack, or
// ?selected=[application ids] from the ranking's "Message". Inside the (job) group, so the job header and stage tabs frame it
// (AIV-P1-495); the job header holds the breadcrumb and the one h1. loadMessage authorises `candidate.message` on the job (403 for hiring
// owners and interviewers, 404 for a job, pack or person the workspace's job does not have).
export default async function MessagePage({ params, searchParams }: PageProps<'/app/jobs/[jobId]/message'>) {
  const { jobId } = await params;
  const { pack, selected } = await searchParams;
  const page = await messageOnce(jobId, pack, selected);
  // No workspace: the recruiter layout shows the create-workspace page instead.
  if (!page) return null;
  if (page === 'forbidden') forbidden();
  if (page === 'notFound') notFound();
  return <MessageClient page={page} />;
}
