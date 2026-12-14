import { loadPacksList } from '@/features/decision-pack/services/loadPacksList.ts';
import { requireScreen } from '@/features/shell/services/request.ts';
import { screenMetadata } from '../Placeholder.tsx';
import { PacksClient } from './PacksClient.tsx';

export const generateMetadata = screenMetadata('packs');

// Decision packs across jobs (AIV-P1-219). Loading and error states: loading.tsx and error.tsx beside this page. A
// recruiter section: requireScreen (in layout.tsx too, so the 404 status comes before loading.tsx streams) answers 404
// to a hiring owner or interviewer, and the decisions contract authorises each job again (`pack.view`).
// `?decision=waiting` opens on the Waiting tab (the Value dashboard's "packs are waiting", AIV-P1-491).
// shortcut: no search or paging (a pilot workspace has a handful of packs); add them past a few dozen.
export default async function PacksPage({ searchParams }: { searchParams: Promise<{ decision?: string }> }) {
  await requireScreen('packs');
  const waiting = (await searchParams).decision === 'waiting';
  const rows = await loadPacksList();
  // No workspace: the recruiter layout shows the create-workspace page instead.
  if (!rows) return null;
  return <PacksClient key={String(waiting)} rows={rows} initial={waiting ? 'waiting' : 'all'} />;
}
