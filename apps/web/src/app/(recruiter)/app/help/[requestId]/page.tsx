import { notFound } from 'next/navigation';
import { cache } from 'react';
import { requireScreen } from '@/features/shell/services/request.ts';
import { loadRequest } from '@/features/support/services/loadHelp.ts';
import { screenMetadata } from '../../Placeholder.tsx';
import { RequestClient } from './RequestClient.tsx';

type Props = { params: Promise<{ requestId: string }> };

const load = cache(loadRequest);

// The tab names the section only, never the request's title or number (ADR-028 point 6).
export async function generateMetadata({ params }: Props) {
  if (!(await load((await params).requestId))) notFound();
  return screenMetadata('help')();
}

// My request (AIV-P2-186): the asker and workspace admins; anyone else gets "not found". The address holds its id only.
export default async function HelpRequestPage({ params }: Props) {
  await requireScreen('help');
  const request = await load((await params).requestId);
  if (!request) notFound();
  return <RequestClient request={request} />;
}
