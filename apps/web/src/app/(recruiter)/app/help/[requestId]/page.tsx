import { notFound } from 'next/navigation';
import { loadSupportAccess } from '@/features/settings/services/loadSupportAccess.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { loadRequest, openRequest } from '@/features/support/services/loadHelp.ts';
import { screenMetadata } from '../../Placeholder.tsx';
import { RequestClient } from './RequestClient.tsx';

type Props = { params: Promise<{ requestId: string }> };

// The tab names the section only, never the request's title or number (ADR-028 point 6).
export async function generateMetadata({ params }: Props) {
  if (!(await loadRequest((await params).requestId))) notFound();
  return screenMetadata('help')();
}

// My request (AIV-P2-186): the asker and workspace admins; anyone else gets "not found". The address holds its id only.
export default async function HelpRequestPage({ params }: Props) {
  await requireScreen('help');
  const { requestId } = await params;
  const request = await openRequest(requestId);
  if (!request) notFound();
  // Only an admin, and only on the request support asked from (R-Ticket).
  const access = await loadSupportAccess();
  return <RequestClient request={request} access={access?.supportRequestId === requestId ? access : null} />;
}
