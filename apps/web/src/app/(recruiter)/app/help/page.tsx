import { notFound } from 'next/navigation';
import { requireScreen } from '@/features/shell/services/request.ts';
import { loadProblems, loadRequests } from '@/features/support/services/loadHelp.ts';
import { screenMetadata } from '../Placeholder.tsx';
import { HelpClient } from './HelpClient.tsx';

export const generateMetadata = screenMetadata('help');

// Help and support (AIV-P2-185): every role. The workspace and the member come from the request context (ADR-005).
export default async function HelpPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const member = await requireScreen('help');
  const page = Number((await searchParams).page);
  const list = await loadRequests(Number.isInteger(page) && page > 0 ? page : 1);
  const problems = await loadProblems();
  if (!list) notFound();
  // Their own display name; an email stands in for one that is not set, and is not used as a first name.
  const firstName = member.name.includes('@') ? null : (member.name.trim().split(/\s+/)[0] ?? null);
  return <HelpClient firstName={firstName} problems={problems} {...list} />;
}
